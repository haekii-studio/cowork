import { z } from "zod";

export const DesktopCapabilitiesSchema = z.object({
  multiHost: z.boolean(),
  localProviders: z.boolean(),
  customWindowChrome: z.boolean(),
  secureStorage: z.boolean(),
  autoUpdate: z.boolean().default(false),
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

export const WindowTitleBarOverlayRequestSchema = z.object({
  scheme: z.enum(["light", "dark"]),
});

export type WindowTitleBarOverlayRequest = z.infer<typeof WindowTitleBarOverlayRequestSchema>;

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
    message: "Fellow 호스트 URL은 http 또는 https여야 합니다.",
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
  "NOT_FELLOW_SERVER",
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
  "NOT_FELLOW_SERVER",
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

export const DesktopShowNotificationRequestSchema = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().max(1000).default(""),
  deepLinkPath: z.string().trim().max(500).nullable().optional(),
  tag: z.string().trim().max(160).optional(),
  silent: z.boolean().optional(),
  renotify: z.boolean().optional(),
  bounce: z.boolean().optional(),
});

export type DesktopShowNotificationRequest = z.infer<typeof DesktopShowNotificationRequestSchema>;

export const DesktopSetBadgeCountRequestSchema = z.object({
  count: z.number().int().min(0).max(99999),
});

export type DesktopSetBadgeCountRequest = z.infer<typeof DesktopSetBadgeCountRequestSchema>;

export const DesktopClearRoomNotificationsRequestSchema = z.object({
  roomId: z.string().trim().min(1).max(160),
});

export type DesktopClearRoomNotificationsRequest = z.infer<
  typeof DesktopClearRoomNotificationsRequestSchema
>;

export const DesktopNotificationActivatedSchema = z.object({
  deepLinkPath: z.string().nullable(),
});

export type DesktopNotificationActivated = z.infer<typeof DesktopNotificationActivatedSchema>;

export const MIN_COMPATIBLE_SERVER_VERSION = "0.3.0";

function isLoopbackHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1" || lower === "[::1]" || lower === "::1";
}

/**
 * 사용자가 붙여넣은 전체 URL 또는 호스트 문자열을 Fellow 서버 루트 오리진(`scheme://host[:port]`)으로 정규화합니다.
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

// --- 로컬 프로바이더 3종 계약 (Phase 3) ---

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

export const LocalProviderThinkingLevelSchema = z.enum([
  "off",
  "low",
  "medium",
  "high",
  "xhigh",
]);

export type LocalProviderThinkingLevel = z.infer<typeof LocalProviderThinkingLevelSchema>;

export const LocalProviderAuthMethodSchema = z.enum([
  "claudeai",
  "console",
  "sso",
  "chatgpt",
  "apiKey",
  "oauth-personal",
  "oauth-business",
  "gemini-api-key",
]);

export type LocalProviderAuthMethod = z.infer<typeof LocalProviderAuthMethodSchema>;

export const LocalProviderModelOptionSchema = z.object({
  id: z.string().min(1).max(160),
  name: z.string().min(1).max(160),
  isDefault: z.boolean().default(false),
  isCustom: z.boolean().default(false),
  hidden: z.boolean().default(false),
  favorite: z.boolean().default(false),
  thinkingLevels: z.array(LocalProviderThinkingLevelSchema).default([]),
  defaultThinking: LocalProviderThinkingLevelSchema.nullable().default(null),
});

export type LocalProviderModelOption = z.infer<typeof LocalProviderModelOptionSchema>;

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
  minVersion: z.string().nullable().default(null),
  authLabel: z.string().nullable().default(null),
  cliLoginHint: z.string().nullable().default(null),
  binaryPath: z.string().default(""),
  homePath: z.string().default(""),
  shadowHomePath: z.string().default(""),
  launchArgs: z.string().default(""),
  authMethod: LocalProviderAuthMethodSchema.nullable().default(null),
  envKeys: z.array(z.string()).default([]),
  models: z.array(LocalProviderModelOptionSchema).default([]),
  customModels: z.array(z.string()).default([]),
  favoriteModelIds: z.array(z.string()).default([]),
  hiddenModelIds: z.array(z.string()).default([]),
  isBuiltIn: z.boolean().default(false),
});

export type LocalProviderSummary = z.infer<typeof LocalProviderSummarySchema>;

export const LocalProviderSummaryListSchema = z.array(LocalProviderSummarySchema);

const INSTANCE_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export const LocalProviderCreateRequestSchema = z.object({
  instanceId: z
    .string()
    .regex(INSTANCE_ID_PATTERN, "인스턴스 ID는 영문 소문자·숫자·밑줄·하이픈만 허용됩니다.")
    .optional(),
  kind: LocalProviderKindSchema,
  label: z.string().trim().min(1).max(80),
  accentColor: z.string().trim().min(1).max(32).nullable().optional(),
  binaryPath: z.string().max(1024).optional(),
  homePath: z.string().max(1024).optional(),
  shadowHomePath: z.string().max(1024).optional(),
  launchArgs: z.string().max(2048).optional(),
  authMethod: LocalProviderAuthMethodSchema.nullable().optional(),
  env: z.record(z.string().min(1).max(128), z.string().max(8192)).optional(),
  enabled: z.boolean().optional(),
});

export type LocalProviderCreateRequest = z.infer<typeof LocalProviderCreateRequestSchema>;

export const LocalProviderUpdateRequestSchema = z.object({
  instanceId: z.string().min(1).max(64),
  label: z.string().trim().min(1).max(80).optional(),
  accentColor: z.string().trim().min(1).max(32).nullable().optional(),
  enabled: z.boolean().optional(),
  binaryPath: z.string().max(1024).optional(),
  homePath: z.string().max(1024).optional(),
  shadowHomePath: z.string().max(1024).optional(),
  launchArgs: z.string().max(2048).optional(),
  authMethod: LocalProviderAuthMethodSchema.nullable().optional(),
  envSet: z.record(z.string().min(1).max(128), z.string().max(8192)).optional(),
  envRemoveKeys: z.array(z.string().min(1).max(128)).optional(),
  customModels: z.array(z.string().trim().min(1).max(160)).max(50).optional(),
  favoriteModelIds: z.array(z.string().trim().min(1).max(160)).max(100).optional(),
  hiddenModelIds: z.array(z.string().trim().min(1).max(160)).max(200).optional(),
});

export type LocalProviderUpdateRequest = z.infer<typeof LocalProviderUpdateRequestSchema>;

export const LocalProviderRemoveRequestSchema = z.object({
  instanceId: z.string().min(1).max(64),
});

export type LocalProviderRemoveRequest = z.infer<typeof LocalProviderRemoveRequestSchema>;

export const LocalProviderLoginRequestSchema = z.object({
  instanceId: z.string().min(1).max(64),
  method: LocalProviderAuthMethodSchema.optional(),
  apiKey: z.string().trim().min(1).max(4096).optional(),
});

export type LocalProviderLoginRequest = z.infer<typeof LocalProviderLoginRequestSchema>;

export const LocalProviderLoginInputRequestSchema = z.object({
  instanceId: z.string().min(1).max(64),
  flowId: z.string().min(1).max(128),
  value: z.string().trim().min(1).max(4096),
});

export type LocalProviderLoginInputRequest = z.infer<typeof LocalProviderLoginInputRequestSchema>;

export const LocalProviderLoginCancelRequestSchema = z.object({
  instanceId: z.string().min(1).max(64),
  flowId: z.string().min(1).max(128).optional(),
});

export type LocalProviderLoginCancelRequest = z.infer<typeof LocalProviderLoginCancelRequestSchema>;

export const LocalProviderLoginPhaseSchema = z.enum([
  "idle",
  "starting",
  "waiting_browser",
  "waiting_code",
  "verifying",
  "completed",
  "failed",
  "cancelled",
]);

export type LocalProviderLoginPhase = z.infer<typeof LocalProviderLoginPhaseSchema>;

export const LocalProviderLoginStateSchema = z.object({
  instanceId: z.string().min(1),
  flowId: z.string().nullable(),
  phase: LocalProviderLoginPhaseSchema,
  authorizationUrl: z.string().nullable(),
  userCode: z.string().nullable(),
  promptLabel: z.string().nullable(),
  message: z.string().nullable(),
});

export type LocalProviderLoginState = z.infer<typeof LocalProviderLoginStateSchema>;

export const LocalProviderHistoryEntrySchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(16_000),
});

export type LocalProviderHistoryEntry = z.infer<typeof LocalProviderHistoryEntrySchema>;

export const LocalProviderRunTurnRequestSchema = z.object({
  runId: z.string().min(1).max(120),
  instanceId: z.string().min(1).max(64),
  modelId: z.string().min(1).max(160),
  thinkingLevel: LocalProviderThinkingLevelSchema.optional(),
  prompt: z.string().min(1).max(32_000),
  systemPrompt: z.string().max(8_000).optional(),
  cwd: z.string().max(1024).optional(),
  history: z.array(LocalProviderHistoryEntrySchema).max(30).default([]),
  roomId: z.string().max(120).optional(),
});

export type LocalProviderRunTurnRequest = z.infer<typeof LocalProviderRunTurnRequestSchema>;

export const LocalProviderCancelTurnRequestSchema = z.object({
  runId: z.string().min(1).max(120),
});

export type LocalProviderCancelTurnRequest = z.infer<typeof LocalProviderCancelTurnRequestSchema>;

export const LocalProviderApprovalResponseSchema = z.object({
  runId: z.string().min(1).max(120),
  requestId: z.string().min(1).max(160),
  decision: z.enum(["approve", "approve_session", "reject"]),
});

export type LocalProviderApprovalResponse = z.infer<typeof LocalProviderApprovalResponseSchema>;

export const LocalProviderToolCallSummarySchema = z.object({
  callId: z.string().min(1),
  toolName: z.string().min(1),
  status: z.enum(["running", "completed", "failed"]),
  summary: z.string().optional(),
  inputPreview: z.string().optional(),
  outputPreview: z.string().optional(),
});

export type LocalProviderToolCallSummary = z.infer<typeof LocalProviderToolCallSummarySchema>;

export const LocalProviderTurnEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("started"),
    runId: z.string().min(1),
    instanceId: z.string().min(1),
    modelId: z.string().min(1),
    roomId: z.string().nullable().default(null),
  }),
  z.object({
    type: z.literal("delta"),
    runId: z.string().min(1),
    text: z.string(),
  }),
  z.object({
    type: z.literal("reasoning"),
    runId: z.string().min(1),
    text: z.string(),
  }),
  z.object({
    type: z.literal("tool_call"),
    runId: z.string().min(1),
    toolCall: LocalProviderToolCallSummarySchema,
  }),
  z.object({
    type: z.literal("approval_request"),
    runId: z.string().min(1),
    requestId: z.string().min(1),
    toolName: z.string().min(1),
    title: z.string().min(1),
    summary: z.string(),
    inputPreview: z.string().nullable().default(null),
    allowSession: z.boolean().default(false),
  }),
  z.object({
    type: z.literal("completed"),
    runId: z.string().min(1),
    instanceId: z.string().min(1),
    modelId: z.string().min(1),
    text: z.string(),
    toolCalls: z.array(LocalProviderToolCallSummarySchema).default([]),
  }),
  z.object({
    type: z.literal("error"),
    runId: z.string().min(1),
    message: z.string().min(1),
  }),
  z.object({
    type: z.literal("cancelled"),
    runId: z.string().min(1),
  }),
]);

export type LocalProviderTurnEvent = z.infer<typeof LocalProviderTurnEventSchema>;

// --- 로컬 MCP 자동 탐색 및 저장 계약 (Phase 3) ---

export const LocalMcpKeyValueSchema = z.object({
  name: z.string().min(1).max(200),
  value: z.string().max(4096),
  sensitive: z.boolean().default(false),
  requiresInput: z.boolean().default(false),
});

export type LocalMcpKeyValue = z.infer<typeof LocalMcpKeyValueSchema>;

export const LocalMcpTransportSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("stdio"),
    command: z.string().trim().min(1).max(1024),
    args: z.array(z.string().max(2048)).max(64).default([]),
    env: z.array(LocalMcpKeyValueSchema).max(64).default([]),
  }),
  z.object({
    type: z.literal("http"),
    url: z.string().url().refine(isHttpOrHttpsUrl, {
      message: "MCP HTTP URL은 http 또는 https여야 합니다.",
    }),
    headers: z.array(LocalMcpKeyValueSchema).max(64).default([]),
  }),
]);

export type LocalMcpTransport = z.infer<typeof LocalMcpTransportSchema>;

export const LocalMcpSourceSchema = z.object({
  agent: z.enum(["Claude", "Codex", "Antigravity"]),
  kind: LocalProviderKindSchema,
  filePath: z.string().min(1),
  projectPath: z.string().nullable().default(null),
  disabled: z.boolean().default(false),
});

export type LocalMcpSource = z.infer<typeof LocalMcpSourceSchema>;

export const DiscoveredLocalMcpServerSchema = z.object({
  discoveryKey: z.string().min(1),
  name: z.string().min(1).max(160),
  transport: LocalMcpTransportSchema.nullable(),
  unsupported: z.enum(["sse"]).nullable().default(null),
  sources: z.array(LocalMcpSourceSchema),
  valuesToEnter: z.array(z.string()).default([]),
  droppedKeys: z.array(z.string()).default([]),
  alreadySaved: z.boolean().default(false),
});

export type DiscoveredLocalMcpServer = z.infer<typeof DiscoveredLocalMcpServerSchema>;

export const SavedLocalMcpServerSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(160),
  enabled: z.boolean().default(true),
  transport: LocalMcpTransportSchema,
  sourceAgent: z.string().nullable().default(null),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type SavedLocalMcpServer = z.infer<typeof SavedLocalMcpServerSchema>;

export const SaveLocalMcpServerRequestSchema = z.object({
  id: z.string().min(1).max(128).optional(),
  name: z.string().trim().min(1).max(160),
  enabled: z.boolean().optional(),
  transport: LocalMcpTransportSchema,
  sourceAgent: z.string().max(64).nullable().optional(),
});

export type SaveLocalMcpServerRequest = z.infer<typeof SaveLocalMcpServerRequestSchema>;

export const RemoveLocalMcpServerRequestSchema = z.object({
  id: z.string().min(1).max(128),
});

export type RemoveLocalMcpServerRequest = z.infer<typeof RemoveLocalMcpServerRequestSchema>;

// --- 데스크톱 앱 & 로컬 프로바이더 자동 업데이트 계약 ---

export const UpdateChannelSchema = z.enum(["stable", "prerelease"]);

export type UpdateChannel = z.infer<typeof UpdateChannelSchema>;

export const DesktopUpdaterSettingsSchema = z.object({
  autoCheck: z.boolean(),
  autoDownload: z.boolean(),
  channel: UpdateChannelSchema,
  autoUpdateProviders: z.boolean(),
});

export type DesktopUpdaterSettings = z.infer<typeof DesktopUpdaterSettingsSchema>;

export const UpdaterUpdateSettingsRequestSchema = DesktopUpdaterSettingsSchema.partial();

export type UpdaterUpdateSettingsRequest = z.infer<typeof UpdaterUpdateSettingsRequestSchema>;

export const AppUpdateStatusSchema = z.enum([
  "idle",
  "unsupported",
  "checking",
  "up_to_date",
  "available",
  "downloading",
  "downloaded",
  "error",
]);

export type AppUpdateStatus = z.infer<typeof AppUpdateStatusSchema>;

export const AppUpdateStateSchema = z.object({
  status: AppUpdateStatusSchema,
  currentVersion: z.string(),
  availableVersion: z.string().nullable(),
  releaseNotes: z.string().nullable(),
  releaseUrl: z.string().nullable(),
  publishedAt: z.string().nullable(),
  downloadPercent: z.number().min(0).max(100).nullable(),
  transferredBytes: z.number().nonnegative().nullable(),
  totalBytes: z.number().nonnegative().nullable(),
  bytesPerSecond: z.number().nonnegative().nullable(),
  canAutoInstall: z.boolean(),
  unsupportedReason: z.string().nullable(),
  checkedAt: z.string().datetime().nullable(),
  errorMessage: z.string().nullable(),
});

export type AppUpdateState = z.infer<typeof AppUpdateStateSchema>;

export const ProviderInstallMethodSchema = z.enum([
  "native",
  "npm",
  "pnpm",
  "bun",
  "brew",
  "unknown",
]);

export type ProviderInstallMethod = z.infer<typeof ProviderInstallMethodSchema>;

export const ProviderUpdateStatusSchema = z.enum([
  "idle",
  "checking",
  "up_to_date",
  "update_available",
  "updating",
  "updated",
  "self_managed",
  "not_installed",
  "error",
]);

export type ProviderUpdateStatus = z.infer<typeof ProviderUpdateStatusSchema>;

export const ProviderUpdateItemSchema = z.object({
  kind: LocalProviderKindSchema,
  label: z.string().min(1),
  installed: z.boolean(),
  currentVersion: z.string().nullable(),
  latestVersion: z.string().nullable(),
  minVersion: z.string().nullable(),
  status: ProviderUpdateStatusSchema,
  installMethod: ProviderInstallMethodSchema,
  updateCommand: z.string().nullable(),
  canAutoUpdate: z.boolean(),
  lastOutput: z.string().nullable(),
  errorMessage: z.string().nullable(),
  checkedAt: z.string().datetime().nullable(),
});

export type ProviderUpdateItem = z.infer<typeof ProviderUpdateItemSchema>;

export const DesktopUpdaterSnapshotSchema = z.object({
  settings: DesktopUpdaterSettingsSchema,
  app: AppUpdateStateSchema,
  providers: z.record(LocalProviderKindSchema, ProviderUpdateItemSchema),
  updatingAll: z.boolean(),
});

export type DesktopUpdaterSnapshot = z.infer<typeof DesktopUpdaterSnapshotSchema>;

export const UpdaterCheckRequestSchema = z
  .object({
    force: z.boolean().optional(),
  })
  .optional();

export type UpdaterCheckRequest = z.infer<typeof UpdaterCheckRequestSchema>;

export const UpdaterUpdateProviderRequestSchema = z.object({
  kind: LocalProviderKindSchema,
});

export type UpdaterUpdateProviderRequest = z.infer<typeof UpdaterUpdateProviderRequestSchema>;
