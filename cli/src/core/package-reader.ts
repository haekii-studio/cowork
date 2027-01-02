import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import {
  assertSafeRelativePath,
  computeAggregateContentHash,
  inferMimeType,
  isLikelyBinaryFile,
  sha256Hex,
} from "../infra/cas-cache.js";
import { FellowCliError } from "./errors.js";
import type { FellowLockEntry } from "./lockfile.js";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IGNORED_DIRS = new Set([".git", "node_modules"]);

export type LocalAssetItemType = "guide" | "skill" | "mcp";

export interface LocalAssetFilePayload {
  relPath: string;
  content?: string;
  contentBase64?: string;
  mimeType: string;
  isBinary: boolean;
  executable: boolean;
}

export interface LocalAssetPackage {
  itemType: LocalAssetItemType;
  slug: string;
  canonicalKey: string;
  title: string;
  description: string;
  version: string;
  visibility?: "public" | "org_private";
  audience?: "dev" | "ops" | "docs" | "all";
  runtime?: "workspace" | "assistant" | "universal";
  tags: string[];
  contentBody: string;
  files: LocalAssetFilePayload[];
}

export interface ReadLocalPackageOverrides {
  itemType?: string;
  slug?: string;
  title?: string;
  description?: string;
  version?: string;
  visibility?: "public" | "org_private";
  audience?: "dev" | "ops" | "docs" | "all";
  runtime?: "workspace" | "assistant" | "universal";
  tags?: string[];
}

function parseFrontmatter(raw: string): { meta: Record<string, unknown>; body: string } {
  const normalized = raw.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return { meta: {}, body: normalized };
  }
  const endIdx = normalized.indexOf("\n---\n", 4);
  if (endIdx === -1) {
    if (normalized.endsWith("\n---")) {
      const yamlPart = normalized.slice(4, -4);
      return { meta: parseYamlRecord(yamlPart), body: "" };
    }
    return { meta: {}, body: normalized };
  }
  const yamlPart = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 5).replace(/^\n+/, "");
  return { meta: parseYamlRecord(yamlPart), body };
}

function parseYamlRecord(yamlText: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = parseYaml(yamlText);
  } catch (err) {
    throw new FellowCliError("E_VALIDATION_FAILED", "YAML frontmatter 파싱에 실패했습니다.", {
      cause: err,
    });
  }
  if (parsed === null || parsed === undefined) {
    return {};
  }
  if (typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new FellowCliError("E_VALIDATION_FAILED", "frontmatter는 YAML 객체 형식이어야 합니다.");
  }
  return parsed as Record<string, unknown>;
}

function collectFilesRecursively(baseDir: string, currentDir: string, acc: string[]): void {
  const entries = readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectFilesRecursively(baseDir, full, acc);
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).replace(/\\/g, "/");
      if (rel.toLowerCase() === "skill.md") continue;
      acc.push(rel);
    }
  }
}

function normalizeItemType(raw: string | undefined, fallback: LocalAssetItemType): LocalAssetItemType {
  const value = raw?.trim().toLowerCase();
  if (!value) return fallback;
  if (value === "rule" || value === "guide") return "guide";
  if (value === "skill" || value === "mcp") return value;
  throw new FellowCliError(
    "E_VALIDATION_FAILED",
    `지원하지 않는 자산 유형입니다: '${raw}'.`,
    { hint: "허용 값: skill, rule, guide, mcp" },
  );
}

function firstString(values: ReadonlyArray<unknown>): string | undefined {
  for (const val of values) {
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return undefined;
}

function extractTags(meta: Record<string, unknown>, overrideTags?: string[]): string[] {
  if (overrideTags && overrideTags.length > 0) {
    return [...new Set(overrideTags.map((t) => t.trim().toLowerCase()).filter(Boolean))];
  }
  const raw = meta.tags;
  if (Array.isArray(raw)) {
    return [
      ...new Set(
        raw
          .filter((item): item is string => typeof item === "string")
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean),
      ),
    ];
  }
  if (typeof raw === "string") {
    return [
      ...new Set(
        raw
          .split(",")
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean),
      ),
    ];
  }
  return [];
}

function extractMarkdownHeading(body: string): string | undefined {
  const match = /^#\s+(.+)$/m.exec(body);
  return match?.[1]?.trim();
}

/**
 * 로컬 디렉터리(`SKILL.md` 패키지) 또는 단일 마크다운(`.md`) 파일을 발행·역기여용 페이로드로 읽습니다.
 */
export function readLocalAssetPackage(
  targetPath: string,
  overrides: ReadLocalPackageOverrides = {},
): LocalAssetPackage {
  const resolved = path.resolve(targetPath);
  if (!existsSync(resolved)) {
    throw new FellowCliError("E_NOT_FOUND", `경로를 찾을 수 없습니다: ${resolved}`);
  }

  const stat = statSync(resolved);
  let rawMarkdown: string;
  let defaultItemType: LocalAssetItemType;
  let defaultSlug: string;
  const files: LocalAssetFilePayload[] = [];

  if (stat.isDirectory()) {
    const skillMdPath = path.join(resolved, "SKILL.md");
    if (!existsSync(skillMdPath)) {
      throw new FellowCliError(
        "E_VALIDATION_FAILED",
        `디렉터리에 SKILL.md 파일이 없습니다: ${resolved}`,
        { hint: "표준 SKILL.md 파일을 생성하거나 단일 .md 파일 경로를 지정하세요." },
      );
    }
    rawMarkdown = readFileSync(skillMdPath, "utf8");
    defaultItemType = "skill";
    defaultSlug = path.basename(resolved).toLowerCase();

    const relPaths: string[] = [];
    collectFilesRecursively(resolved, resolved, relPaths);
    relPaths.sort();
    for (const rel of relPaths) {
      const safeRel = assertSafeRelativePath(rel);
      const full = path.join(resolved, safeRel);
      const fileStat = statSync(full);
      const buffer = readFileSync(full);
      const isBinary = isLikelyBinaryFile(safeRel, buffer);
      const executable = process.platform !== "win32" && (fileStat.mode & 0o111) !== 0;
      const mimeType = inferMimeType(safeRel);
      if (isBinary) {
        files.push({
          relPath: safeRel,
          contentBase64: buffer.toString("base64"),
          mimeType,
          isBinary: true,
          executable,
        });
      } else {
        files.push({
          relPath: safeRel,
          content: buffer.toString("utf8").replace(/\r\n/g, "\n"),
          mimeType,
          isBinary: false,
          executable,
        });
      }
    }
  } else if (stat.isFile()) {
    rawMarkdown = readFileSync(resolved, "utf8");
    defaultItemType = "guide";
    defaultSlug = path.basename(resolved, path.extname(resolved)).toLowerCase();
  } else {
    throw new FellowCliError("E_VALIDATION_FAILED", `지원하지 않는 파일 형식입니다: ${resolved}`);
  }

  const { meta, body } = parseFrontmatter(rawMarkdown);
  const itemType = normalizeItemType(
    overrides.itemType ?? (typeof meta.itemType === "string" ? meta.itemType : typeof meta.type === "string" ? meta.type : undefined),
    defaultItemType,
  );
  const slug = (firstString([overrides.slug, meta.slug, meta.name, defaultSlug]) ?? "")
    .toLowerCase();
  if (!SLUG_RE.test(slug) || slug.length < 2 || slug.length > 64) {
    throw new FellowCliError(
      "E_VALIDATION_FAILED",
      `자산 slug 형식이 올바르지 않습니다: '${slug}'.`,
      { hint: "2~64자의 소문자 영숫자와 하이픈(-)만 사용하거나 --slug 옵션으로 지정하세요." },
    );
  }

  const title =
    firstString([overrides.title, meta.title, extractMarkdownHeading(body), slug]) ?? slug;
  const description =
    firstString([overrides.description, meta.description, title]) ?? title;
  const version = firstString([overrides.version, meta.version, "0.1.0"]) ?? "0.1.0";

  const rawVis = overrides.visibility ?? meta.visibility;
  const visibility =
    rawVis === "public" || rawVis === "org_private" ? rawVis : undefined;
  const rawAud = overrides.audience ?? meta.audience;
  const audience =
    rawAud === "dev" || rawAud === "ops" || rawAud === "docs" || rawAud === "all"
      ? rawAud
      : undefined;
  const rawRuntime = overrides.runtime ?? meta.runtime;
  const runtime =
    rawRuntime === "workspace" || rawRuntime === "assistant" || rawRuntime === "universal"
      ? rawRuntime
      : undefined;

  return {
    itemType,
    slug,
    canonicalKey: `${itemType}.${slug}`,
    title,
    description,
    version,
    visibility,
    audience,
    runtime,
    tags: extractTags(meta, overrides.tags),
    contentBody: rawMarkdown.replace(/\r\n/g, "\n"),
    files,
  };
}

export interface LocalEntryHashReport {
  observedHash: string | null;
  matchesBase: boolean;
  missingFiles: string[];
  modifiedFiles: string[];
  extraFiles: string[];
}

function stableJsonStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableJsonStringify(v)).join(",")}]`;
  }
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJsonStringify(record[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function computeMcpServerEntryHash(entry: Record<string, unknown>): string {
  return `sha256:${sha256Hex(stableJsonStringify(entry))}`;
}

/**
 * 락파일 엔트리 기준으로 로컬에 배치된 실제 파일(또는 `.mcp.json` 항목)의 해시와 드리프트 내역을 계산합니다.
 */
export function computeLocalEntryHash(
  projectRoot: string,
  entry: FellowLockEntry,
): LocalEntryHashReport {
  if (entry.itemType === "mcp") {
    const mcpPath = path.join(projectRoot, ".mcp.json");
    if (!existsSync(mcpPath)) {
      return {
        observedHash: null,
        matchesBase: false,
        missingFiles: [".mcp.json"],
        modifiedFiles: [],
        extraFiles: [],
      };
    }
    try {
      const parsed = JSON.parse(readFileSync(mcpPath, "utf8")) as Record<string, unknown>;
      const servers =
        typeof parsed.mcpServers === "object" &&
        parsed.mcpServers !== null &&
        !Array.isArray(parsed.mcpServers)
          ? (parsed.mcpServers as Record<string, unknown>)
          : {};
      const serverEntry = servers[entry.slug];
      if (typeof serverEntry !== "object" || serverEntry === null || Array.isArray(serverEntry)) {
        return {
          observedHash: null,
          matchesBase: false,
          missingFiles: [`.mcp.json#mcpServers.${entry.slug}`],
          modifiedFiles: [],
          extraFiles: [],
        };
      }
      const observedHash = computeMcpServerEntryHash(serverEntry as Record<string, unknown>);
      return {
        observedHash,
        matchesBase: observedHash === entry.baseHash,
        missingFiles: [],
        modifiedFiles: observedHash === entry.baseHash ? [] : [`.mcp.json#mcpServers.${entry.slug}`],
        extraFiles: [],
      };
    } catch {
      return {
        observedHash: null,
        matchesBase: false,
        missingFiles: [],
        modifiedFiles: [".mcp.json"],
        extraFiles: [],
      };
    }
  }

  const targetDir = path.join(projectRoot, assertSafeRelativePath(entry.targetPath));
  const skillMdPath = path.join(targetDir, "SKILL.md");
  const missingFiles: string[] = [];
  const modifiedFiles: string[] = [];
  const extraFiles: string[] = [];

  if (!existsSync(skillMdPath)) {
    missingFiles.push(`${entry.targetPath}/SKILL.md`);
    return {
      observedHash: null,
      matchesBase: false,
      missingFiles,
      modifiedFiles,
      extraFiles,
    };
  }

  const bodyRaw = readFileSync(skillMdPath, "utf8").replace(/\r\n/g, "\n");
  const bodyHash = sha256Hex(bodyRaw);
  const expectedBodyEntry = entry.files.find(
    (f) => f.path.replace(/\\/g, "/").toLowerCase() === `${entry.targetPath}/skill.md`.toLowerCase(),
  );
  if (expectedBodyEntry && `sha256:${bodyHash}` !== expectedBodyEntry.sha256) {
    modifiedFiles.push(`${entry.targetPath}/SKILL.md`);
  }

  const expectedSubfiles = entry.files.filter(
    (f) => f.path.replace(/\\/g, "/").toLowerCase() !== `${entry.targetPath}/skill.md`.toLowerCase(),
  );
  const expectedRelSet = new Set<string>();
  const hashedFiles: Array<{ relPath: string; contentHash: string; executable?: boolean }> = [];

  for (const ef of expectedSubfiles) {
    const normalizedPath = ef.path.replace(/\\/g, "/");
    const relPath = normalizedPath.startsWith(`${entry.targetPath}/`)
      ? normalizedPath.slice(entry.targetPath.length + 1)
      : normalizedPath;
    expectedRelSet.add(relPath);
    const absPath = path.join(targetDir, assertSafeRelativePath(relPath));
    if (!existsSync(absPath)) {
      missingFiles.push(normalizedPath);
      continue;
    }
    const buf = readFileSync(absPath);
    const fileSha = ef.isBinary ? sha256Hex(buf) : sha256Hex(buf.toString("utf8"));
    if (`sha256:${fileSha}` !== ef.sha256) {
      modifiedFiles.push(normalizedPath);
    }
    hashedFiles.push({
      relPath,
      contentHash: fileSha,
      executable: Boolean(ef.executable),
    });
  }

  const actualSubRelPaths: string[] = [];
  collectFilesRecursively(targetDir, targetDir, actualSubRelPaths);
  for (const actualRel of actualSubRelPaths) {
    if (!expectedRelSet.has(actualRel)) {
      extraFiles.push(`${entry.targetPath}/${actualRel}`);
    }
  }

  const observedHash = computeAggregateContentHash(bodyRaw, hashedFiles);
  const matchesBase =
    observedHash === entry.baseHash &&
    missingFiles.length === 0 &&
    modifiedFiles.length === 0 &&
    extraFiles.length === 0;

  return {
    observedHash,
    matchesBase,
    missingFiles,
    modifiedFiles,
    extraFiles,
  };
}
