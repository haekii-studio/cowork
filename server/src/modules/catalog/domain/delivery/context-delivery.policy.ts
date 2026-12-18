import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { CatalogItemType, CatalogRuntime } from "../../catalog.facade";
import { sha256Hex } from "../item/skill-governance.policy";

export type ContextBindingMode = "tracked" | "frozen";
export type ContextDriftStatus = "up_to_date" | "outdated" | "drifted" | "frozen";

export interface ContextRevisionFile {
  relPath: string;
  contentHash: string;
  blobSha256?: string;
  mimeType?: string;
  sizeBytes?: number;
  isBinary?: boolean;
  executable?: boolean;
  content?: string;
}

export const MAX_SKILL_ATTACHED_FILES = 200;
export const MAX_SKILL_BINARY_BYTES = 10 * 1024 * 1024;
export const MAX_MCP_INLINE_BINARY_BYTES = 1024 * 1024;

const MIME_BY_EXT: Record<string, string> = {
  md: "text/markdown; charset=utf-8",
  mdx: "text/markdown; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  json: "application/json; charset=utf-8",
  yaml: "application/yaml; charset=utf-8",
  yml: "application/yaml; charset=utf-8",
  toml: "text/plain; charset=utf-8",
  ts: "text/typescript; charset=utf-8",
  tsx: "text/typescript; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  cjs: "text/javascript; charset=utf-8",
  py: "text/x-python; charset=utf-8",
  sh: "text/x-shellscript; charset=utf-8",
  bash: "text/x-shellscript; charset=utf-8",
  ps1: "text/plain; charset=utf-8",
  sql: "application/sql; charset=utf-8",
  css: "text/css; charset=utf-8",
  html: "text/html; charset=utf-8",
  xml: "application/xml; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  ico: "image/x-icon",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  hwpx: "application/hwp+zip",
  hwp: "application/x-hwp",
  zip: "application/zip",
  woff2: "font/woff2",
  ttf: "font/ttf",
};

const TEXT_EXTENSIONS = new Set([
  "md",
  "mdx",
  "txt",
  "json",
  "yaml",
  "yml",
  "toml",
  "ini",
  "env",
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "py",
  "rb",
  "go",
  "rs",
  "java",
  "kt",
  "sh",
  "bash",
  "zsh",
  "ps1",
  "sql",
  "css",
  "scss",
  "html",
  "xml",
  "svg",
  "csv",
  "tsv",
  "graphql",
  "prisma",
  "dockerfile",
  "gitignore",
]);

/**
 * 카탈로그 유형에 따라 기본 실행 환경(runtime)을 결정한다.
 */
export function inferDefaultRuntime(itemType: CatalogItemType): CatalogRuntime {
  if (itemType === "guide" || itemType === "bundle") {
    return "workspace";
  }
  return "universal";
}

/**
 * 카탈로그 항목의 실행 환경이 대상 소비처(코딩 에이전트 워크스페이스 또는 웹 AI 비서)와 호환되는지 판정한다.
 */
export function isRuntimeCompatibleWith(
  runtime: CatalogRuntime,
  target: "workspace" | "assistant",
): boolean {
  return runtime === "universal" || runtime === target;
}

/**
 * 첨부 파일 상대 경로를 POSIX 형식으로 정규화하고 상위 경로 탈출·예약 경로를 차단한다.
 */
export function normalizeAndValidateRelPath(rawPath: string): string {
  const normalized = rawPath.trim().replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized || normalized.length > 240) {
    throw new DomainRuleViolation("첨부 파일 경로는 1자 이상 240자 이하이어야 합니다.", [
      { field: "files.relPath", message: `잘못된 파일 경로: '${rawPath}'` },
    ]);
  }
  if (normalized.includes("\0")) {
    throw new DomainRuleViolation("첨부 파일 경로에 null 문자를 포함할 수 없습니다.", [
      { field: "files.relPath", message: `잘못된 파일 경로: '${rawPath}'` },
    ]);
  }

  const segments = normalized.split("/");
  for (const seg of segments) {
    if (!seg || seg === "." || seg === "..") {
      throw new DomainRuleViolation("첨부 파일 경로에 상위 경로(..)나 빈 세그먼트를 사용할 수 없습니다.", [
        { field: "files.relPath", message: `허용되지 않는 경로: '${rawPath}'` },
      ]);
    }
  }

  if (segments[0]?.toLowerCase() === ".git") {
    throw new DomainRuleViolation(".git 내부 파일은 스킬 첨부 파일로 저장할 수 없습니다.", [
      { field: "files.relPath", message: `허용되지 않는 경로: '${rawPath}'` },
    ]);
  }
  if (normalized.toLowerCase() === "skill.md") {
    throw new DomainRuleViolation("SKILL.md는 하위 첨부 파일이 아닌 스킬 본문(contentBody)으로 저장해야 합니다.", [
      { field: "files.relPath", message: "SKILL.md는 첨부 파일 목록에서 제외하세요." },
    ]);
  }

  return normalized;
}

/**
 * 파일 확장자 또는 클라이언트 선언값으로 MIME 타입을 결정한다.
 */
export function inferMimeType(relPath: string, provided?: string): string {
  const trimmed = provided?.trim();
  if (trimmed && trimmed.length <= 120) {
    return trimmed;
  }
  const dotIdx = relPath.lastIndexOf(".");
  const ext = dotIdx >= 0 ? relPath.slice(dotIdx + 1).toLowerCase() : "";
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

/**
 * 확장자·MIME·바이트 패턴을 기반으로 바이너리 파일 여부를 판정한다.
 */
export function isLikelyBinary(relPath: string, mimeType: string, buffer?: Buffer): boolean {
  const lowerMime = mimeType.toLowerCase();
  if (
    lowerMime.startsWith("text/") ||
    lowerMime.includes("json") ||
    lowerMime.includes("yaml") ||
    lowerMime.includes("xml") ||
    lowerMime.includes("svg") ||
    lowerMime.includes("sql")
  ) {
    return false;
  }

  const dotIdx = relPath.lastIndexOf(".");
  const ext = dotIdx >= 0 ? relPath.slice(dotIdx + 1).toLowerCase() : "";
  if (ext && TEXT_EXTENSIONS.has(ext)) {
    return false;
  }

  if (buffer) {
    const sampleLen = Math.min(buffer.length, 4096);
    for (let i = 0; i < sampleLen; i++) {
      if (buffer[i] === 0) return true;
    }
  }

  return lowerMime !== "application/octet-stream" ? true : Boolean(ext);
}

/**
 * 카탈로그 유형에 따라 프로젝트 Git 내부의 표준 배치 경로를 결정한다.
 * 제품명 점폴더를 두지 않고 docs/guides/ 와 .agents/skills/ 표준 경로를 사용한다.
 */
export function resolveDefaultTargetPath(itemType: CatalogItemType, slug: string): string {
  if (itemType === "guide") {
    return `docs/guides/${slug}.md`;
  }
  return `.agents/skills/${slug}`;
}

/**
 * 단일 가이드 본문 또는 다중 파일(텍스트·바이너리·실행권한 포함) 스킬 전체에 대해 결정론적 SHA-256 해시를 계산한다.
 */
export function computeAggregateContentHash(
  contentBody: string | null,
  files: ReadonlyArray<{
    relPath: string;
    contentHash?: string;
    content?: string;
    executable?: boolean;
  }>,
): string {
  const normalizedBody = (contentBody ?? "").replace(/\r\n/g, "\n");
  const bodyHash = sha256Hex(normalizedBody);
  const sortedFiles = [...files]
    .map((f) => {
      const relPath = f.relPath.replace(/\\/g, "/").replace(/^\/+/, "");
      const fileSha =
        f.contentHash && f.contentHash.length > 0
          ? f.contentHash
          : sha256Hex((f.content ?? "").replace(/\r\n/g, "\n"));
      return {
        relPath,
        sha256: fileSha,
        executable: Boolean(f.executable),
      };
    })
    .sort((a, b) => a.relPath.localeCompare(b.relPath));

  const payload = JSON.stringify({
    bodyHash,
    files: sortedFiles,
  });
  return `sha256:${sha256Hex(payload)}`;
}

/**
 * 락파일 원본 해시, 로컬 현재 해시, 서버 최신 버전을 비교해 4상태(up_to_date/outdated/drifted/frozen)를 판정한다.
 */
export function evaluateDriftStatus(params: {
  mode: ContextBindingMode;
  lockedVersion: string;
  latestVersion: string;
  baseHash: string;
  observedHash: string | null;
}): ContextDriftStatus {
  if (params.mode === "frozen") {
    return "frozen";
  }
  if (params.observedHash && params.observedHash !== params.baseHash) {
    return "drifted";
  }
  if (params.lockedVersion !== params.latestVersion) {
    return "outdated";
  }
  return "up_to_date";
}

/**
 * 프로젝트 루트 AGENTS.md의 관리 블록(<!-- managed:context:start --> ... <!-- managed:context:end -->) 본문을 생성한다.
 * 프로젝트 고유 설명은 블록 밖에 유지되므로 덮어쓰기 충돌을 방지한다.
 */
export function renderAgentsManagedBlock(
  items: ReadonlyArray<{
    itemType: CatalogItemType;
    canonicalKey: string;
    title: string;
    description: string;
    targetPath: string;
    version: string;
  }>,
): string {
  const guides = items.filter((item) => item.itemType === "guide");
  const skills = items.filter((item) => item.itemType === "skill");

  const lines: string[] = [
    "<!-- managed:context:start -->",
    "## 조직 표준 규칙 · 스킬 (`.agents/context.lock.json` 관리)",
    "",
  ];

  if (guides.length > 0) {
    lines.push("### 작업 전 필수 읽기 (가이드)", "");
    lines.push("| 규칙 | 경로 | 버전 | 요약 |");
    lines.push("| --- | --- | --- | --- |");
    for (const g of guides) {
      lines.push(`| ${g.title} | \`${g.targetPath}\` | \`v${g.version}\` | ${g.description} |`);
    }
    lines.push("");
  }

  if (skills.length > 0) {
    lines.push("### 채택 스킬 (`.agents/skills/`)", "");
    for (const s of skills) {
      lines.push(`- **${s.title}** (\`${s.targetPath}/SKILL.md\`, \`v${s.version}\`): ${s.description}`);
    }
    lines.push("");
  }

  lines.push("<!-- managed:context:end -->");
  return lines.join("\n");
}
