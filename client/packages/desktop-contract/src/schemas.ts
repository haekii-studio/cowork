import { z } from "zod";

export const DesktopCapabilitiesSchema = z.object({
  multiHost: z.boolean(),
  localProviders: z.boolean(),
  customWindowChrome: z.boolean(),
  secureStorage: z.boolean(),
});

export type DesktopCapabilities = z.infer<typeof DesktopCapabilitiesSchema>;

export const DesktopPlatformInfoSchema = z.object({
  platform: z.enum(["win32", "darwin", "linux"]),
  appVersion: z.string(),
  electronVersion: z.string(),
  isPackaged: z.boolean(),
  capabilities: DesktopCapabilitiesSchema,
});

export type DesktopPlatformInfo = z.infer<typeof DesktopPlatformInfoSchema>;

export const WindowStateSchema = z.object({
  isMaximized: z.boolean(),
  isFullScreen: z.boolean(),
  zoomFactor: z.number().positive(),
});

export type WindowState = z.infer<typeof WindowStateSchema>;

function isHttpOrHttpsUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim());
}

export const OpenExternalRequestSchema = z.object({
  url: z.string().url().refine(isHttpOrHttpsUrl, {
    message: "외부 링크는 http 또는 https URL만 허용됩니다.",
  }),
});

export type OpenExternalRequest = z.infer<typeof OpenExternalRequestSchema>;

export const HostBrandingCacheSchema = z.object({
  name: z.string().min(1).max(120),
  tagline: z.string().max(240),
  themeColor: z.string().min(1).max(32),
  hasCustomLogo: z.boolean(),
  logoVersion: z.number().int().min(0),
  logoUrl: z.string().min(1),
  serverVersion: z.string().min(1).max(64),
});

export type HostBrandingCache = z.infer<typeof HostBrandingCacheSchema>;

export const HostProfileSchema = z.object({
  connectionId: z.string().min(1),
  hostId: z.string().min(1).nullable(),
  label: z.string().min(1).max(120),
  serverUrl: z.string().url().refine(isHttpOrHttpsUrl, {
    message: "Co-op 호스트 URL은 http 또는 https여야 합니다.",
  }),
  accentColor: z.string().min(1).max(32).nullable(),
  lastConnectedAt: z.string().datetime().nullable(),
  branding: HostBrandingCacheSchema.nullable().optional(),
});

export type HostProfile = z.infer<typeof HostProfileSchema>;

export const HostCredentialSchema = z.object({
  connectionId: z.string().min(1),
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1).nullable(),
  expiresAt: z.string().datetime().nullable(),
});

export type HostCredential = z.infer<typeof HostCredentialSchema>;

export const ConnectionCatalogDocumentSchema = z.object({
  schemaVersion: z.literal(1),
  deviceId: z.string().min(1).max(128).optional(),
  activeConnectionId: z.string().min(1).nullable(),
  profiles: z.record(z.string(), HostProfileSchema),
  credentials: z.record(z.string(), HostCredentialSchema),
});

export type ConnectionCatalogDocument = z.infer<typeof ConnectionCatalogDocumentSchema>;

export function createEmptyConnectionCatalog(): ConnectionCatalogDocument {
  return {
    schemaVersion: 1,
    activeConnectionId: null,
    profiles: {},
    credentials: {},
  };
}

export const HostProbeRequestSchema = z.object({
  serverUrl: z.string().min(1).max(512),
});

export type HostProbeRequest = z.infer<typeof HostProbeRequestSchema>;

export const HostProbeErrorCodeSchema = z.enum([
  "INVALID_URL",
  "UNREACHABLE",
  "NOT_COOP_SERVER",
  "INCOMPATIBLE_VERSION",
]);

export type HostProbeErrorCode = z.infer<typeof HostProbeErrorCodeSchema>;

export const HostProbeBrandingSchema = z.object({
  hostId: z.string().min(1),
  serverVersion: z.string().min(1).max(64),
  name: z.string().min(1).max(120),
  tagline: z.string().max(240),
  themeColor: z.string().min(1).max(32),
  hasCustomLogo: z.boolean(),
  logoVersion: z.number().int().min(0),
  logoUrl: z.string().min(1),
});

export type HostProbeBranding = z.infer<typeof HostProbeBrandingSchema>;

export const HostProbeResultSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    serverUrl: z.string().url(),
    branding: HostProbeBrandingSchema,
  }),
  z.object({
    ok: z.literal(false),
    errorCode: HostProbeErrorCodeSchema,
    errorMessage: z.string().min(1),
    serverUrl: z.string().nullable().optional(),
    serverVersion: z.string().nullable().optional(),
  }),
]);

export type HostProbeResult = z.infer<typeof HostProbeResultSchema>;

export const HostVerifyRequestSchema = z.object({
  connectionId: z.string().min(1),
});

export type HostVerifyRequest = z.infer<typeof HostVerifyRequestSchema>;

export const HostVerifyFailureReasonSchema = z.enum([
  "NOT_FOUND",
  "UNREACHABLE",
  "NOT_COOP_SERVER",
  "INCOMPATIBLE_VERSION",
  "HOST_MISMATCH",
]);

export type HostVerifyFailureReason = z.infer<typeof HostVerifyFailureReasonSchema>;

export const HostVerifyResultSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    connectionId: z.string().min(1),
    serverUrl: z.string().url(),
    branding: HostProbeBrandingSchema,
  }),
  z.object({
    ok: z.literal(false),
    connectionId: z.string().min(1),
    reason: HostVerifyFailureReasonSchema,
    expectedHostId: z.string().nullable(),
    actualHostId: z.string().nullable(),
    errorMessage: z.string().min(1),
  }),
]);

export type HostVerifyResult = z.infer<typeof HostVerifyResultSchema>;

export const HostBackgroundStatusSchema = z.object({
  connectionId: z.string().min(1),
  state: z.enum(["active", "connected", "connecting", "disconnected", "unauthorized", "host_mismatch"]),
  unreadNotifications: z.number().int().min(0),
  lastNotificationTitle: z.string().nullable(),
  lastError: z.string().nullable(),
  updatedAt: z.string().datetime(),
});

export type HostBackgroundStatus = z.infer<typeof HostBackgroundStatusSchema>;

export const HostBackgroundStateMapSchema = z.record(z.string(), HostBackgroundStatusSchema);

export type HostBackgroundStateMap = z.infer<typeof HostBackgroundStateMapSchema>;

export const HostNotificationActivatedSchema = z.object({
  connectionId: z.string().min(1),
  deepLinkPath: z.string().nullable(),
});

export type HostNotificationActivated = z.infer<typeof HostNotificationActivatedSchema>;

export const MIN_COMPATIBLE_SERVER_VERSION = "0.3.0";

function isLoopbackHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1" || lower === "[::1]" || lower === "::1";
}

/**
 * 사용자가 붙여넣은 전체 URL 또는 호스트 문자열을 Co-op 서버 루트 오리진(`scheme://host[:port]`)으로 정규화합니다.
 */
export function normalizeServerUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const candidate = trimmed;
  let scheme: "http" | "https";
  let remainder: string;
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/(.*)$/.exec(candidate);
  if (schemeMatch) {
    const rawScheme = (schemeMatch[1] ?? "").toLowerCase();
    if (rawScheme !== "http" && rawScheme !== "https") {
      return null;
    }
    scheme = rawScheme;
    remainder = schemeMatch[2] ?? "";
  } else {
    // 스킴이 비어 있으면 로컬 루프백만 http로 보정하고 원격 호스트는 https를 기본으로 적용합니다.
    const hostPart = candidate.split(/[/?#]/)[0]?.split(":")[0] ?? "";
    scheme = isLoopbackHostname(hostPart) ? "http" : "https";
    remainder = candidate;
  }

  const authority = (remainder.split(/[/?#]/)[0] ?? "").trim();
  if (!authority || authority.includes("@") || /\s/.test(authority)) {
    return null;
  }

  // IPv6 리터럴([::1]:3000)과 일반 호스트명/IPv4(:포트 선택)를 모두 허용하고 기본 포트는 정규화합니다.
  const ipv6Match = /^(\[[0-9a-fA-F:]+\])(?::(\d{1,5}))?$/.exec(authority);
  const hostMatch = ipv6Match ?? /^([a-zA-Z0-9.-]+)(?::(\d{1,5}))?$/.exec(authority);
  if (!hostMatch) {
    return null;
  }

  const hostname = (hostMatch[1] ?? "").toLowerCase();
  const portRaw = hostMatch[2];
  if (!hostname || hostname.startsWith(".") || hostname.endsWith(".")) {
    return null;
  }
  if (portRaw !== undefined) {
    const portNum = Number(portRaw);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return null;
    }
    const isDefaultPort =
      (scheme === "http" && portNum === 80) || (scheme === "https" && portNum === 443);
    return isDefaultPort ? `${scheme}://${hostname}` : `${scheme}://${hostname}:${portNum}`;
  }
  return `${scheme}://${hostname}`;
}

function parseSemverCore(version: string): [number, number, number] | null {
  const normalized = version.trim().replace(/^v/i, "").split(/[-+]/)[0] ?? "";
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(normalized);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * 프리릴리즈 접미사(`-rc.1` 등)를 제외한 major.minor.patch 기준으로 최소 서버 호환 버전을 비교합니다.
 */
export function isServerVersionCompatible(
  serverVersion: string,
  minVersion: string = MIN_COMPATIBLE_SERVER_VERSION,
): boolean {
  const actual = parseSemverCore(serverVersion);
  const minimum = parseSemverCore(minVersion);
  if (!actual || !minimum) return false;
  for (let i = 0; i < 3; i += 1) {
    if (actual[i]! > minimum[i]!) return true;
    if (actual[i]! < minimum[i]!) return false;
  }
  return true;
}

export const LocalProviderKindSchema = z.enum(["claude", "codex", "antigravity"]);

export type LocalProviderKind = z.infer<typeof LocalProviderKindSchema>;

export const LocalProviderStatusSchema = z.enum([
  "ready",
  "unauthenticated",
  "not_installed",
  "outdated",
  "error",
  "checking",
]);

export type LocalProviderStatus = z.infer<typeof LocalProviderStatusSchema>;

export const LocalProviderSummarySchema = z.object({
  instanceId: z.string().min(1),
  kind: LocalProviderKindSchema,
  label: z.string().min(1).max(80),
  accentColor: z.string().min(1).max(32).nullable(),
  enabled: z.boolean(),
  status: LocalProviderStatusSchema,
  version: z.string().nullable(),
  statusMessage: z.string().nullable(),
  checkedAt: z.string().datetime().nullable(),
});

export type LocalProviderSummary = z.infer<typeof LocalProviderSummarySchema>;

export const LocalProviderSummaryListSchema = z.array(LocalProviderSummarySchema);
