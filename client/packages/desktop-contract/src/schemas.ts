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

export const HostProfileSchema = z.object({
  connectionId: z.string().min(1),
  hostId: z.string().min(1).nullable(),
  label: z.string().min(1).max(120),
  serverUrl: z.string().url().refine(isHttpOrHttpsUrl, {
    message: "Co-op 호스트 URL은 http 또는 https여야 합니다.",
  }),
  accentColor: z.string().min(1).max(32).nullable(),
  lastConnectedAt: z.string().datetime().nullable(),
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
