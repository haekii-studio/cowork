import type { PluginSummaryView } from "@/shared/api/types";

export interface BuilderPluginStatusMeta {
  readonly label: "연결됨" | "사용 중" | "승인 대기" | "재승인 필요" | "초안";
  readonly dotVar: string;
  readonly textClass: string;
}

/**
 * 빌더 홈·목록에서 사용하는 플러그인 상태 도트/문구 매핑입니다.
 */
export function getBuilderPluginStatus(
  plugin: Pick<PluginSummaryView, "installStatus" | "installed" | "authMode" | "mcpUrl" | "sourceDisconnected">,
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
 * 빌더 목록 행의 기능 요약 문자열(`인증 · 화면 · 도구 · 스킬`)을 생성합니다.
 */
export function getBuilderCapabilitySummary(
  plugin: Pick<PluginSummaryView, "authMode" | "hasUi" | "capabilities" | "itemType">,
): string {
  const parts: string[] = [];
  if (plugin.authMode === "oauth") parts.push("인증");
  if (plugin.hasUi || plugin.capabilities.includes("ui")) parts.push("화면");
  if (plugin.capabilities.includes("mcp") || plugin.itemType === "mcp") parts.push("도구");
  if (
    plugin.capabilities.includes("skill") ||
    plugin.itemType === "skill" ||
    plugin.itemType === "guide"
  ) {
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
 * URL-safe 슬러그 정규화 도우미입니다.
 */
export function normalizePluginSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
