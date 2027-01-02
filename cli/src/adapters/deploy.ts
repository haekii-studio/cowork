import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { FellowCliError } from "../core/errors.js";
import type { AdapterTarget, FellowLockEntry, FellowLockFileEntry } from "../core/lockfile.js";
import { computeMcpServerEntryHash } from "../core/package-reader.js";
import { assertSafeRelativePath, getCacheBlob, putCacheBlob } from "../infra/cas-cache.js";
import type {
  CatalogItemDetailDto,
  FellowHttpClient,
  PulledContextItemDto,
} from "../infra/http-client.js";

const MANAGED_START = "<!-- managed:context:start -->";
const MANAGED_END = "<!-- managed:context:end -->";

const SKILL_LINK_DIRS: Readonly<Partial<Record<AdapterTarget, string>>> = {
  claude: ".claude/skills",
  cursor: ".cursor/skills",
  codex: ".codex/skills",
};

export interface DeployedLinkResult {
  target: AdapterTarget;
  linkPath: string;
  linkMode: "junction" | "symlink" | "copy";
}

export interface DeployedSkillResult {
  canonicalKey: string;
  slug: string;
  itemType: "guide" | "skill";
  targetPath: string;
  version: string;
  baseHash: string;
  fileCount: number;
  cachedBlobs: number;
  links: DeployedLinkResult[];
  cursorRulePath?: string;
}

export interface DeployedMcpResult {
  canonicalKey: string;
  slug: string;
  version: string;
  baseHash: string;
  filesUpdated: string[];
}

function stripLeadingFrontmatter(markdown: string): string {
  const normalized = markdown.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return normalized;
  }
  const endIdx = normalized.indexOf("\n---\n", 4);
  if (endIdx === -1) {
    return normalized;
  }
  return normalized.slice(endIdx + 5).replace(/^\n+/, "");
}

function removeExistingPath(targetPath: string): void {
  try {
    const stat = lstatSync(targetPath);
    if (stat.isSymbolicLink() || stat.isFile()) {
      unlinkSync(targetPath);
    } else {
      rmSync(targetPath, { recursive: true, force: true });
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") {
      throw err;
    }
  }
}

function linkOrCopySkillDir(
  sourceAbs: string,
  linkAbs: string,
): "junction" | "symlink" | "copy" {
  mkdirSync(path.dirname(linkAbs), { recursive: true });
  removeExistingPath(linkAbs);

  try {
    if (process.platform === "win32") {
      symlinkSync(sourceAbs, linkAbs, "junction");
      return "junction";
    }
    const relTarget = path.relative(path.dirname(linkAbs), sourceAbs);
    symlinkSync(relTarget, linkAbs, "dir");
    return "symlink";
  } catch {
    // 심링크 권한이 제한된 환경에서는 복사로 안전 폴백합니다.
    cpSync(sourceAbs, linkAbs, { recursive: true });
    return "copy";
  }
}

/**
 * 단일 원본(`.agents/skills/<slug>/`)에 CAS 캐시를 거쳐 배치하고,
 * 선택된 도구 어댑터(Claude/Cursor/Codex 심링크·정션, Cursor .mdc 규칙)를 생성합니다.
 */
export async function deployPulledSkillItem(params: {
  projectRoot: string;
  item: PulledContextItemDto;
  targets: readonly AdapterTarget[];
  client: FellowHttpClient;
  previousEntry?: FellowLockEntry;
}): Promise<{ lockEntry: FellowLockEntry; result: DeployedSkillResult }> {
  const { projectRoot, item, targets, client, previousEntry } = params;
  const safeTargetPath = assertSafeRelativePath(item.targetPath);
  const newPaths = new Set<string>();
  const lockFiles: FellowLockFileEntry[] = [];
  let cachedBlobs = 0;
  let skillMdBody = "";

  for (const file of item.files) {
    const safeFilePath = assertSafeRelativePath(file.path);
    newPaths.add(safeFilePath);

    let buffer: Buffer;
    if (file.isBinary) {
      if (typeof file.contentBase64 === "string") {
        buffer = Buffer.from(file.contentBase64, "base64");
      } else if (file.downloadUrl) {
        buffer = await client.downloadSkillFileRaw(file.downloadUrl);
      } else {
        throw new FellowCliError(
          "E_VALIDATION_FAILED",
          `바이너리 파일 데이터가 누락되었습니다: '${safeFilePath}'`,
        );
      }
    } else {
      const normalizedText = (file.content ?? "").replace(/\r\n/g, "\n");
      buffer = Buffer.from(normalizedText, "utf8");
      if (safeFilePath.toLowerCase() === `${safeTargetPath}/skill.md`.toLowerCase()) {
        skillMdBody = normalizedText;
      }
    }

    const stored = putCacheBlob(buffer);
    cachedBlobs += 1;
    const fromCache = getCacheBlob(stored.sha256) ?? buffer;

    const destAbs = path.join(projectRoot, safeFilePath);
    mkdirSync(path.dirname(destAbs), { recursive: true });
    writeFileSync(destAbs, fromCache);
    if (file.executable && process.platform !== "win32") {
      try {
        chmodSync(destAbs, 0o755);
      } catch {
        // 실행 권한 설정 불가 환경은 무시
      }
    }

    lockFiles.push({
      path: safeFilePath,
      sha256: `sha256:${stored.sha256}`,
      ...(file.executable ? { executable: true } : {}),
      ...(file.isBinary ? { isBinary: true } : {}),
    });
  }

  // 이전 버전에 존재했으나 새 버전에서 제거된 하위 파일 정리
  if (previousEntry) {
    for (const prevFile of previousEntry.files) {
      const normalizedPrev = assertSafeRelativePath(prevFile.path);
      if (!newPaths.has(normalizedPrev)) {
        const obsoleteAbs = path.join(projectRoot, normalizedPrev);
        if (existsSync(obsoleteAbs)) {
          removeExistingPath(obsoleteAbs);
        }
      }
    }
  }

  const canonicalAbs = path.join(projectRoot, safeTargetPath);
  const links: DeployedLinkResult[] = [];
  for (const target of targets) {
    const linkBase = SKILL_LINK_DIRS[target];
    if (!linkBase) continue;
    const linkRel = `${linkBase}/${item.slug}`;
    const linkAbs = path.join(projectRoot, linkRel);
    const linkMode = linkOrCopySkillDir(canonicalAbs, linkAbs);
    links.push({ target, linkPath: linkRel, linkMode });
  }

  let cursorRulePath: string | undefined;
  if (
    targets.includes("cursor") &&
    (item.itemType === "guide" || item.deliveryHint === "agents_routed")
  ) {
    const relRulePath = `.cursor/rules/fellow-${item.slug}.mdc`;
    const ruleAbs = path.join(projectRoot, relRulePath);
    mkdirSync(path.dirname(ruleAbs), { recursive: true });
    const ruleContent = [
      "---",
      `description: ${JSON.stringify(item.description || item.title)}`,
      "alwaysApply: true",
      "---",
      "",
      stripLeadingFrontmatter(skillMdBody).trimEnd(),
      "",
    ].join("\n");
    writeFileSync(ruleAbs, ruleContent, "utf8");
    cursorRulePath = relRulePath;
  }

  const syncedAt = new Date().toISOString();
  const lockEntry: FellowLockEntry = {
    canonicalKey: item.canonicalKey,
    itemType: item.itemType,
    ...(item.deliveryHint ? { deliveryHint: item.deliveryHint } : {}),
    slug: item.slug,
    title: item.title,
    description: item.description,
    version: item.version,
    targetPath: safeTargetPath,
    baseHash: item.baseHash,
    mode: "tracked",
    syncedAt,
    files: lockFiles.sort((a, b) => a.path.localeCompare(b.path)),
  };

  return {
    lockEntry,
    result: {
      canonicalKey: item.canonicalKey,
      slug: item.slug,
      itemType: item.itemType,
      targetPath: safeTargetPath,
      version: item.version,
      baseHash: item.baseHash,
      fileCount: lockFiles.length,
      cachedBlobs,
      links,
      cursorRulePath,
    },
  };
}

/**
 * 전체 락파일 엔트리 기준으로 `AGENTS.md`의 초압축 관리 섹션만 비파괴 갱신합니다.
 */
export function upsertAgentsManagedSection(
  projectRoot: string,
  entries: ReadonlyArray<FellowLockEntry>,
  fallbackBlock?: string,
): "created" | "updated" | "unchanged" | "skipped" {
  const routed = entries
    .filter(
      (e) =>
        e.itemType === "guide" ||
        e.deliveryHint === "agents_routed",
    )
    .sort((a, b) => a.slug.localeCompare(b.slug));

  let block = "";
  if (routed.length > 0) {
    const lines = [
      MANAGED_START,
      "## 조직 표준 규칙 (`.fellow/lock.json` 관리 · 작업 전 필수 읽기)",
      "",
      "| 규칙 | 경로 | 버전 | 요약 |",
      "| --- | --- | --- | --- |",
    ];
    for (const r of routed) {
      const docPath = r.targetPath.endsWith(".md") ? r.targetPath : `${r.targetPath}/SKILL.md`;
      lines.push(`| ${r.title} | \`${docPath}\` | \`v${r.version}\` | ${r.description} |`);
    }
    lines.push("", MANAGED_END);
    block = lines.join("\n");
  } else if (fallbackBlock?.trim()) {
    block = fallbackBlock.trim();
  }

  if (!block) {
    return "skipped";
  }

  const agentsPath = path.join(projectRoot, "AGENTS.md");
  if (!existsSync(agentsPath)) {
    writeFileSync(agentsPath, `${block}\n`, "utf8");
    return "created";
  }

  const existing = readFileSync(agentsPath, "utf8");
  const startIdx = existing.indexOf(MANAGED_START);
  const endIdx = existing.indexOf(MANAGED_END);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const next = `${existing.slice(0, startIdx)}${block}${existing.slice(endIdx + MANAGED_END.length)}`;
    if (next === existing) return "unchanged";
    writeFileSync(agentsPath, next, "utf8");
    return "updated";
  }

  const sep = existing.endsWith("\n\n") ? "" : existing.endsWith("\n") ? "\n" : "\n\n";
  writeFileSync(agentsPath, `${existing}${sep}${block}\n`, "utf8");
  return "updated";
}

function buildStandardMcpServerEntry(item: CatalogItemDetailDto): Record<string, unknown> {
  const spec = item.spec ?? {};
  if (typeof spec.url === "string" && spec.url.trim()) {
    const transport =
      typeof spec.transport === "string" && spec.transport.trim().toLowerCase() === "sse"
        ? "sse"
        : "http";
    const entry: Record<string, unknown> = {
      type: transport,
      url: spec.url.trim(),
    };
    if (
      spec.headers &&
      typeof spec.headers === "object" &&
      !Array.isArray(spec.headers)
    ) {
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(spec.headers as Record<string, unknown>)) {
        if (typeof v === "string" && k.trim()) {
          headers[k] = v;
        }
      }
      if (Object.keys(headers).length > 0) {
        entry.headers = headers;
      }
    }
    return entry;
  }

  if (typeof spec.command === "string" && spec.command.trim()) {
    const entry: Record<string, unknown> = {
      command: spec.command.trim(),
    };
    if (Array.isArray(spec.args)) {
      entry.args = spec.args.map((arg) => String(arg));
    }
    if (spec.env && typeof spec.env === "object" && !Array.isArray(spec.env)) {
      const env: Record<string, string> = {};
      for (const [k, v] of Object.entries(spec.env as Record<string, unknown>)) {
        if (typeof v === "string" && k.trim()) {
          env[k] = v;
        }
      }
      if (Object.keys(env).length > 0) {
        entry.env = env;
      }
    }
    return entry;
  }

  throw new FellowCliError(
    "E_VALIDATION_FAILED",
    `MCP 항목 '${item.canonicalKey}' 에 유효한 url 또는 command 명세가 없습니다.`,
  );
}

function mergeMcpJsonFile(
  filePath: string,
  serverSlug: string,
  serverEntry: Record<string, unknown>,
): void {
  let root: Record<string, unknown> = {};
  if (existsSync(filePath)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        root = parsed as Record<string, unknown>;
      }
    } catch (err) {
      throw new FellowCliError(
        "E_VALIDATION_FAILED",
        `기존 MCP 설정 파일 JSON 파싱에 실패했습니다: ${filePath}`,
        { cause: err },
      );
    }
  }

  const existingServers =
    typeof root.mcpServers === "object" &&
    root.mcpServers !== null &&
    !Array.isArray(root.mcpServers)
      ? (root.mcpServers as Record<string, unknown>)
      : {};

  root.mcpServers = {
    ...existingServers,
    [serverSlug]: serverEntry,
  };

  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(root, null, 2)}\n`, "utf8");
}

/**
 * 표준 `.mcp.json`(Claude/공통) 및 `.cursor/mcp.json`(Cursor)에 기존 수동 설정을 보존하며 병합합니다.
 */
export function deployMcpServerItem(params: {
  projectRoot: string;
  item: CatalogItemDetailDto;
  targets: readonly AdapterTarget[];
}): { lockEntry: FellowLockEntry; result: DeployedMcpResult } {
  const { projectRoot, item, targets } = params;
  const serverEntry = buildStandardMcpServerEntry(item);
  const baseHash = computeMcpServerEntryHash(serverEntry);
  const filesUpdated: string[] = [];

  if (targets.includes("mcp") || targets.includes("claude")) {
    const rel = ".mcp.json";
    mergeMcpJsonFile(path.join(projectRoot, rel), item.slug, serverEntry);
    filesUpdated.push(rel);
  }
  if (targets.includes("cursor")) {
    const rel = ".cursor/mcp.json";
    mergeMcpJsonFile(path.join(projectRoot, rel), item.slug, serverEntry);
    filesUpdated.push(rel);
  }

  const syncedAt = new Date().toISOString();
  const lockEntry: FellowLockEntry = {
    canonicalKey: item.canonicalKey,
    itemType: "mcp",
    slug: item.slug,
    title: item.title,
    description: item.description,
    version: item.version,
    targetPath: filesUpdated[0] ?? ".mcp.json",
    baseHash,
    mode: "tracked",
    syncedAt,
    files: [],
  };

  return {
    lockEntry,
    result: {
      canonicalKey: item.canonicalKey,
      slug: item.slug,
      version: item.version,
      baseHash,
      filesUpdated,
    },
  };
}
