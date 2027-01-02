import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse as parseToml } from "smol-toml";
import {
  LocalMcpTransportSchema,
  type DiscoveredLocalMcpServer,
  type LocalMcpKeyValue,
  type LocalMcpSource,
  type LocalMcpTransport,
  type LocalProviderKind,
  type SavedLocalMcpServer,
} from "@fellow/desktop-contract";

/**
 * 평문 리터럴 시크릿 및 폴백 표현(`${TOKEN:-sk-...}`)은 복사하지 않고,
 * 순수 환경변수 참조(`${NAME}` 또는 `${env:NAME}`, 선택적 Bearer/Basic/Token 접두)만 허용합니다.
 */
const SAFE_ENV_REFERENCE_PATTERN = /^(?:(?:Bearer|Basic|Token) )?\$\{(?:env:)?[A-Za-z_][A-Za-z0-9_]*\}$/;

const JSON_ALLOWED_KEYS = new Set([
  "type",
  "command",
  "args",
  "env",
  "url",
  "serverUrl",
  "httpUrl",
  "headers",
  "disabled",
  "enabled",
]);

const CODEX_ALLOWED_KEYS = new Set([
  "command",
  "args",
  "env",
  "env_vars",
  "url",
  "bearer_token_env_var",
  "http_headers",
  "env_http_headers",
  "enabled",
]);

interface ParsedCandidate {
  name: string;
  transport: LocalMcpTransport | null;
  unsupported: "sse" | null;
  valuesToEnter: string[];
  droppedKeys: string[];
  disabled: boolean;
  projectPath: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/**
 * JSONC(단일행/블록 주석 및 후행 쉼표)를 안전하게 표준 JSON 문자열로 정리합니다.
 */
export function stripJsoncCommentsAndTrailingCommas(input: string): string {
  let out = "";
  let inString = false;
  let escape = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    const next = input[i + 1];

    if (inString) {
      out += ch;
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }

    if (ch === "/" && next === "/") {
      i += 1;
      while (i + 1 < input.length && input[i + 1] !== "\n") {
        i += 1;
      }
      continue;
    }

    if (ch === "/" && next === "*") {
      i += 1;
      while (i + 1 < input.length && !(input[i] === "*" && input[i + 1] === "/")) {
        i += 1;
      }
      i += 1;
      continue;
    }

    out += ch;
  }

  // 문자열 리터럴 바깥의 후행 쉼표(,] 또는 ,})를 제거합니다.
  let cleaned = "";
  inString = false;
  escape = false;
  for (let i = 0; i < out.length; i += 1) {
    const ch = out[i]!;
    if (inString) {
      cleaned += ch;
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      cleaned += ch;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < out.length && /\s/.test(out[j]!)) {
        j += 1;
      }
      if (out[j] === "]" || out[j] === "}") {
        continue;
      }
    }
    cleaned += ch;
  }

  return cleaned;
}

function sanitizeKeyValues(
  record: unknown,
  valuesToEnter: string[],
  label: (key: string) => string = (k) => k,
): LocalMcpKeyValue[] {
  if (!isRecord(record)) return [];
  const items: LocalMcpKeyValue[] = [];
  for (const [name, rawVal] of Object.entries(record)) {
    if (typeof rawVal !== "string") continue;
    if (SAFE_ENV_REFERENCE_PATTERN.test(rawVal)) {
      items.push({ name, value: rawVal, sensitive: false, requiresInput: false });
    } else {
      valuesToEnter.push(label(name));
      items.push({ name, value: "", sensitive: true, requiresInput: true });
    }
  }
  return items;
}

function dedupeByKey(
  items: ReadonlyArray<LocalMcpKeyValue>,
  normalize: (key: string) => string = (k) => k,
): LocalMcpKeyValue[] {
  const seen = new Set<string>();
  const out: LocalMcpKeyValue[] = [];
  for (const item of items) {
    const key = normalize(item.name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function parseJsonEntry(
  name: string,
  entry: unknown,
  projectPath: string | null,
): ParsedCandidate | null {
  if (!isRecord(entry)) return null;
  const valuesToEnter: string[] = [];
  const droppedKeys = Object.keys(entry).filter((key) => !JSON_ALLOWED_KEYS.has(key));
  const disabled = entry.disabled === true || entry.enabled === false;

  const command = asString(entry.command);
  if (command) {
    const args = Array.isArray(entry.args)
      ? entry.args.filter((arg): arg is string => typeof arg === "string")
      : [];
    const env = sanitizeKeyValues(entry.env, valuesToEnter);
    const parsed = LocalMcpTransportSchema.safeParse({ type: "stdio", command, args, env });
    if (!parsed.success) return null;
    return {
      name,
      transport: parsed.data,
      unsupported: null,
      valuesToEnter,
      droppedKeys,
      disabled,
      projectPath,
    };
  }

  const url = asString(entry.url) ?? asString(entry.serverUrl) ?? asString(entry.httpUrl);
  if (!url) return null;
  if (entry.type === "sse") {
    return {
      name,
      transport: null,
      unsupported: "sse",
      valuesToEnter,
      droppedKeys,
      disabled,
      projectPath,
    };
  }

  const headers = sanitizeKeyValues(entry.headers, valuesToEnter, (k) => `${k} header`);
  const parsed = LocalMcpTransportSchema.safeParse({ type: "http", url, headers });
  if (!parsed.success) return null;
  return {
    name,
    transport: parsed.data,
    unsupported: null,
    valuesToEnter,
    droppedKeys,
    disabled,
    projectPath,
  };
}

function parseJsonServerMap(servers: unknown, projectPath: string | null): ParsedCandidate[] {
  if (!isRecord(servers)) return [];
  const results: ParsedCandidate[] = [];
  for (const [name, entry] of Object.entries(servers)) {
    const candidate = parseJsonEntry(name, entry, projectPath);
    if (candidate) results.push(candidate);
  }
  return results;
}

export function parseClaudeMcpConfig(text: string): ParsedCandidate[] {
  const parsed = JSON.parse(stripJsoncCommentsAndTrailingCommas(text)) as unknown;
  if (!isRecord(parsed)) return [];
  const list: ParsedCandidate[] = [...parseJsonServerMap(parsed.mcpServers, null)];
  if (isRecord(parsed.projects)) {
    for (const [projectDir, projVal] of Object.entries(parsed.projects)) {
      if (isRecord(projVal)) {
        list.push(...parseJsonServerMap(projVal.mcpServers, projectDir));
      }
    }
  }
  return list;
}

export function parseAntigravityMcpConfig(text: string): ParsedCandidate[] {
  const parsed = JSON.parse(stripJsoncCommentsAndTrailingCommas(text)) as unknown;
  if (!isRecord(parsed)) return [];
  return parseJsonServerMap(parsed.mcpServers, null);
}

export function parseCodexMcpConfig(text: string): ParsedCandidate[] {
  const parsed = parseToml(text) as unknown;
  if (!isRecord(parsed) || !isRecord(parsed.mcp_servers)) return [];

  const results: ParsedCandidate[] = [];
  for (const [name, entry] of Object.entries(parsed.mcp_servers)) {
    if (!isRecord(entry)) continue;
    const valuesToEnter: string[] = [];
    const droppedKeys = Object.keys(entry).filter((key) => !CODEX_ALLOWED_KEYS.has(key));
    const disabled = entry.enabled === false;

    const passThroughEnv: LocalMcpKeyValue[] = (
      Array.isArray(entry.env_vars) ? entry.env_vars : []
    )
      .filter((v): v is string => typeof v === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(v))
      .map((v) => ({ name: v, value: `\${${v}}`, sensitive: false, requiresInput: false }));

    const command = asString(entry.command);
    if (command) {
      const args = Array.isArray(entry.args)
        ? entry.args.filter((arg): arg is string => typeof arg === "string")
        : [];
      const env = dedupeByKey([...sanitizeKeyValues(entry.env, valuesToEnter), ...passThroughEnv]);
      const validated = LocalMcpTransportSchema.safeParse({ type: "stdio", command, args, env });
      if (!validated.success) continue;
      results.push({
        name,
        transport: validated.data,
        unsupported: null,
        valuesToEnter,
        droppedKeys,
        disabled,
        projectPath: null,
      });
      continue;
    }

    const url = asString(entry.url);
    if (!url) continue;
    const bearerVar = asString(entry.bearer_token_env_var);
    const envHttpHeaders: LocalMcpKeyValue[] = isRecord(entry.env_http_headers)
      ? Object.entries(entry.env_http_headers)
          .filter(
            (pair): pair is [string, string] =>
              typeof pair[1] === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(pair[1]),
          )
          .map(([headerName, varName]) => ({
            name: headerName,
            value: `\${${varName}}`,
            sensitive: false,
            requiresInput: false,
          }))
      : [];

    const headers = dedupeByKey(
      [
        ...sanitizeKeyValues(entry.http_headers, valuesToEnter, (k) => `${k} header`),
        ...(bearerVar && /^[A-Za-z_][A-Za-z0-9_]*$/.test(bearerVar)
          ? [
              {
                name: "Authorization",
                value: `Bearer \${${bearerVar}}`,
                sensitive: false,
                requiresInput: false,
              },
            ]
          : []),
        ...envHttpHeaders,
      ],
      (k) => k.toLowerCase(),
    );

    const validated = LocalMcpTransportSchema.safeParse({ type: "http", url, headers });
    if (!validated.success) continue;
    results.push({
      name,
      transport: validated.data,
      unsupported: null,
      valuesToEnter,
      droppedKeys,
      disabled,
      projectPath: null,
    });
  }

  return results;
}

function serverFingerprint(
  name: string,
  transport: LocalMcpTransport | null,
  unsupported: "sse" | null,
): string {
  const parts: string[] = [name];
  if (!transport) {
    parts.push("unsupported", unsupported ?? "none");
  } else if (transport.type === "stdio") {
    parts.push("stdio", transport.command, ...transport.args);
    for (const entry of transport.env) {
      parts.push(entry.name, entry.value);
    }
  } else {
    parts.push("http", transport.url);
    for (const entry of transport.headers) {
      parts.push(entry.name.toLowerCase(), entry.value);
    }
  }
  return parts.map((p) => `${p.length}:${p}`).join("|");
}

function savedMatchKey(name: string, transport: LocalMcpTransport): string {
  if (transport.type === "stdio") {
    return `stdio\0${name}\0${transport.command}\0${transport.args.join("\0")}`;
  }
  return `http\0${name}\0${transport.url}`;
}

export interface LocalMcpDiscoveryOptions {
  homeDir?: string;
  env?: Readonly<Record<string, string | undefined>>;
  savedServers?: ReadonlyArray<SavedLocalMcpServer>;
}

/**
 * PC의 Claude(`.claude.json`), Codex(`config.toml`), Antigravity(`mcp_config.json`) 설정을
 * 읽기 전용으로 스캔해 중복 병합·시크릿 제거된 MCP 서버 후보 목록을 반환합니다.
 */
export function discoverLocalMcpServers(
  options: LocalMcpDiscoveryOptions = {},
): DiscoveredLocalMcpServer[] {
  const homeDir = options.homeDir ?? os.homedir();
  const env = options.env ?? process.env;
  const savedKeys = new Set(
    (options.savedServers ?? []).map((srv) => savedMatchKey(srv.name, srv.transport)),
  );

  const claudeDir = env.CLAUDE_CONFIG_DIR?.trim() || homeDir;
  const codexDir = env.CODEX_HOME?.trim() || path.join(homeDir, ".codex");

  const configSpecs: ReadonlyArray<{
    agent: LocalMcpSource["agent"];
    kind: LocalProviderKind;
    filePath: string;
    parse: (text: string) => ParsedCandidate[];
  }> = [
    {
      agent: "Claude",
      kind: "claude",
      filePath: path.join(claudeDir, ".claude.json"),
      parse: parseClaudeMcpConfig,
    },
    {
      agent: "Codex",
      kind: "codex",
      filePath: path.join(codexDir, "config.toml"),
      parse: parseCodexMcpConfig,
    },
    {
      agent: "Antigravity",
      kind: "antigravity",
      filePath: path.join(homeDir, ".gemini", "antigravity", "mcp_config.json"),
      parse: parseAntigravityMcpConfig,
    },
  ];

  const displayPath = (filePath: string): string => {
    const normalized = filePath.replace(/\\/g, "/");
    const normHome = homeDir.replace(/\\/g, "/");
    if (normalized === normHome || normalized.startsWith(`${normHome}/`)) {
      return `~${normalized.slice(normHome.length)}`;
    }
    return filePath;
  };

  const merged = new Map<string, DiscoveredLocalMcpServer>();

  for (const spec of configSpecs) {
    let rawText: string;
    try {
      rawText = fs.readFileSync(spec.filePath, "utf8");
    } catch {
      continue;
    }

    let candidates: ParsedCandidate[];
    try {
      candidates = spec.parse(rawText);
    } catch {
      // 손상된 개별 설정 파일은 건너뛰고 나머지 유효 에이전트 설정을 계속 탐색합니다.
      continue;
    }

    for (const candidate of candidates) {
      const fingerprint = serverFingerprint(
        candidate.name,
        candidate.transport,
        candidate.unsupported,
      );
      const discoveryKey = crypto
        .createHash("sha256")
        .update(fingerprint)
        .digest("hex")
        .slice(0, 16);

      const source: LocalMcpSource = {
        agent: spec.agent,
        kind: spec.kind,
        filePath: displayPath(spec.filePath),
        projectPath: candidate.projectPath ? displayPath(candidate.projectPath) : null,
        disabled: candidate.disabled,
      };

      const existing = merged.get(discoveryKey);
      if (!existing) {
        merged.set(discoveryKey, {
          discoveryKey,
          name: candidate.name,
          transport: candidate.transport,
          unsupported: candidate.unsupported,
          sources: [source],
          valuesToEnter: [...new Set(candidate.valuesToEnter)],
          droppedKeys: [...new Set(candidate.droppedKeys)],
          alreadySaved: candidate.transport
            ? savedKeys.has(savedMatchKey(candidate.name, candidate.transport))
            : false,
        });
      } else {
        existing.sources.push(source);
        for (const key of candidate.valuesToEnter) {
          if (!existing.valuesToEnter.includes(key)) existing.valuesToEnter.push(key);
        }
        for (const key of candidate.droppedKeys) {
          if (!existing.droppedKeys.includes(key)) existing.droppedKeys.push(key);
        }
      }
    }
  }

  return [...merged.values()];
}
