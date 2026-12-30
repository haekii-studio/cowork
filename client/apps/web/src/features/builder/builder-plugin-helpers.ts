import type {
  PluginDiagnosticSeverity,
  PluginSourceDiagnostic,
  PluginSummaryView,
} from "@/shared/api/types";

export interface BuilderPluginStatusMeta {
  readonly label: "연결됨" | "사용 중" | "승인 대기" | "재승인 필요" | "초안";
  readonly dotVar: string;
  readonly textClass: string;
}

/**
 * 빌더 홈·목록에서 사용하는 플러그인 상태 도트/문구 매핑입니다.
 */
export function getBuilderPluginStatus(
  plugin: Pick<
    PluginSummaryView,
    "installStatus" | "installed" | "authMode" | "mcpUrl" | "sourceDisconnected"
  >,
): BuilderPluginStatusMeta {
  if (plugin.installStatus === "pending_reapproval") {
    return {
      label: "재승인 필요",
      dotVar: "var(--hkui-sys-color-danger-fill-loud)",
      textClass: "text-danger-on-quiet",
    };
  }
  if (plugin.installStatus === "pending_install") {
    return {
      label: "승인 대기",
      dotVar: "var(--hkui-sys-color-warning-fill-loud)",
      textClass: "text-warning-on-quiet",
    };
  }
  if (!plugin.installed) {
    return {
      label: "초안",
      dotVar: "var(--hkui-sys-color-warning-fill-loud)",
      textClass: "text-warning-on-quiet",
    };
  }
  if (plugin.sourceDisconnected) {
    return {
      label: "승인 대기",
      dotVar: "var(--hkui-sys-color-warning-fill-loud)",
      textClass: "text-warning-on-quiet",
    };
  }
  if (plugin.authMode === "oauth" || plugin.mcpUrl) {
    return {
      label: "연결됨",
      dotVar: "var(--hkui-sys-color-success-fill-loud)",
      textClass: "text-success-on-quiet",
    };
  }
  return {
    label: "사용 중",
    dotVar: "var(--hkui-sys-color-success-fill-loud)",
    textClass: "text-success-on-quiet",
  };
}

/**
 * 빌더 목록 행의 기능 요약 문자열(`인증 · 화면 · 도구 · 스킬 · 블록`)을 생성합니다.
 */
export function getBuilderCapabilitySummary(
  plugin: Pick<PluginSummaryView, "authMode" | "hasUi" | "capabilities" | "itemType">,
): string {
  const parts: string[] = [];
  if (plugin.authMode === "oauth") parts.push("인증");
  if (plugin.hasUi || plugin.capabilities.includes("ui")) parts.push("화면");
  if (plugin.capabilities.includes("mcp") || plugin.itemType === "mcp") parts.push("도구");
  if (plugin.capabilities.includes("skill") || plugin.itemType === "skill") {
    parts.push("스킬");
  }
  if (plugin.capabilities.includes("a2ui")) parts.push("블록");
  return parts.length > 0 ? parts.join(" · ") : "기본";
}

/**
 * URL에서 호스트명만 안전하게 추출합니다.
 */
export function extractHostname(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return null;
  }
}

/**
 * 빌더 목록 행의 모노스페이스 부제(`sourcePath` 또는 MCP 호스트명 또는 `slug`)를 반환합니다.
 */
export function getBuilderSourceSubtitle(
  plugin: Pick<PluginSummaryView, "slug" | "mcpUrl" | "launchUrl"> & { sourcePath?: string | null },
): string {
  if (plugin.sourcePath) return plugin.sourcePath;
  const mcpHost = extractHostname(plugin.mcpUrl);
  if (mcpHost) return mcpHost;
  const launchHost = extractHostname(plugin.launchUrl);
  if (launchHost) return launchHost;
  return plugin.slug;
}

/**
 * MCP 카탈로그 spec 객체에서 endpoint URL을 안전하게 읽습니다.
 */
export function extractMcpUrlFromSpec(spec: Record<string, unknown> | null | undefined): string {
  if (!spec) return "";
  for (const key of ["url", "endpoint", "endpointUrl", "mcpUrl"]) {
    const val = spec[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

/**
 * MCP 카탈로그 spec 객체에서 transport 방식을 안전하게 읽습니다.
 */
export function extractMcpTransportFromSpec(
  spec: Record<string, unknown> | null | undefined,
): "http" | "sse" {
  const raw = typeof spec?.transport === "string" ? spec.transport.toLowerCase() : "";
  if (raw === "sse") return "sse";
  return "http";
}

/**
 * MCP 카탈로그 spec 객체에서 환경 변수 키 목록을 추출합니다.
 */
export function extractMcpEnvKeysFromSpec(
  spec: Record<string, unknown> | null | undefined,
): string[] {
  if (!spec) return [];
  const env = spec.env;
  if (Array.isArray(env)) {
    return env.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  }
  if (env && typeof env === "object") {
    return Object.keys(env as Record<string, unknown>);
  }
  return [];
}

/**
 * 마크다운 본문 길이 기반 간이 토큰 추정치입니다(실제 모델 토크나이저와 근사치).
 */
export function estimateMarkdownTokens(body: string | null | undefined): number {
  if (!body) return 0;
  const trimmed = body.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.round(trimmed.length / 2.8));
}

/**
 * 바이트 크기를 읽기 쉬운 문자열로 변환합니다.
 */
export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * 스킬 참고 파일 상대 경로를 정규화합니다.
 */
export function normalizeSkillRelPath(input: string): string {
  return input
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/^\.\//, "")
    .replace(/\/+/g, "/");
}

/**
 * 참고 파일 상대 경로의 안전성을 검증합니다.
 */
export function isValidSkillRefPath(relPath: string): boolean {
  const normalized = normalizeSkillRelPath(relPath);
  if (!normalized) return false;
  if (normalized.toLowerCase() === "skill.md") return false;
  const segments = normalized.split("/");
  return segments.every((seg) => seg.length > 0 && seg !== "." && seg !== "..");
}

const TEXT_EXTENSIONS = new Set([
  "md",
  "mdx",
  "txt",
  "json",
  "yaml",
  "yml",
  "toml",
  "csv",
  "tsv",
  "xml",
  "html",
  "css",
  "js",
  "mjs",
  "cjs",
  "ts",
  "tsx",
  "jsx",
  "py",
  "sh",
  "sql",
  "svg",
]);

/**
 * 업로드할 파일이 텍스트 파일인지 판별합니다.
 */
export function isTextSkillFile(fileName: string, mimeType: string): boolean {
  if (mimeType.startsWith("text/")) return true;
  if (
    mimeType === "application/json" ||
    mimeType === "application/xml" ||
    mimeType === "application/javascript" ||
    mimeType === "application/x-yaml" ||
    mimeType === "image/svg+xml"
  ) {
    return true;
  }
  const ext = fileName.includes(".") ? fileName.split(".").pop()?.toLowerCase() ?? "" : "";
  return TEXT_EXTENSIONS.has(ext);
}

/**
 * 브라우저 File 객체를 Base64 본문으로 변환합니다.
 */
export async function readFileAsBase64(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Git 커밋 SHA를 짧은 표시 형식(7자)으로 줄입니다.
 */
export function formatShortSha(sha: string | null | undefined): string | null {
  if (!sha) return null;
  const trimmed = sha.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, 7);
}

/**
 * 진단 목록에서 심각도별 건수를 계산합니다.
 */
export function countDiagnosticsBySeverity(
  diagnostics: readonly PluginSourceDiagnostic[] | null | undefined,
): { error: number; warning: number; info: number; total: number } {
  const counts = { error: 0, warning: 0, info: 0, total: 0 };
  if (!diagnostics?.length) return counts;
  for (const item of diagnostics) {
    if (item.severity === "error") counts.error += 1;
    else if (item.severity === "warning") counts.warning += 1;
    else counts.info += 1;
    counts.total += 1;
  }
  return counts;
}

/**
 * 진단 심각도별 배지/라벨 메타를 반환합니다.
 */
export function getDiagnosticSeverityMeta(severity: PluginDiagnosticSeverity): {
  label: string;
  color: "danger" | "warning" | "info";
} {
  if (severity === "error") return { label: "오류 · 차단", color: "danger" };
  if (severity === "warning") return { label: "경고", color: "warning" };
  return { label: "안내", color: "info" };
}

/**
 * URL-safe 슬러그 정규화 도우미입니다.
 */
export function normalizePluginSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
