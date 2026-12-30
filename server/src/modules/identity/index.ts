export {
  ADMIN_ACCESS_PERMISSIONS,
  ALL_PERMISSION_KEYS,
  DEFAULT_MEMBER_PERMISSIONS,
  LEGACY_PERMISSION_MAP,
  PERMISSION_DEFINITIONS,
  PERMISSION_DOMAINS,
  PERMISSION_GROUPS,
  PERMISSION_IMPLIES,
  SYSTEM_ROLE_IDS,
  type BillingSource,
  type PermissionDefinition,
  type PermissionDomainId,
  type PermissionDomainMeta,
  type PermissionGroupId,
  type PermissionGroupMeta,
  type PermissionKey,
  type PermissionLevelMeta,
} from "./domain/role/permission-key";
export type { AiQuotaStatus } from "./domain/user/ai-quota.policy";
export {
  ALL_OAUTH_SCOPES,
  MCP_OAUTH_SCOPES,
  IDENTITY_FACADE_TOKEN,
  USER_ONBOARDING_REGISTRY_TOKEN,
  type AiQuotaCheckResult,
  type AuthPrincipal,
  type GlobalNotifyLevel,
  type GroupSummary,
  type IdentityFacade,
  type NotificationPrefs,
  type OAuthAccessContext,
  type OAuthScope,
  type OnboardedProjectResult,
  type PatScope,
  type ProjectAccessContext,
  type ProjectSummary,
  type ProjectVisibility,
  type ProvisionedOAuthClient,
  type RoleSummary,
  type TeamSummary,
  type UserNotificationPrefsSnapshot,
  type UserRole,
  type UserSummary,
} from "./identity.facade";
export {
  CurrentOAuthContext,
  CurrentPrincipal,
  RequireOAuthScopes,
  RequirePermissions,
  RequireRoles,
  RequireScope,
} from "./application/auth.decorators";
export { OAuthScopeGuard } from "./application/oauth-scope.guard";
export { AuthGuard } from "./application/session.guard";
export { HmacSessionSigner } from "./infrastructure/hmac-session-signer";
export {
  UserOnboardingRegistry,
  type UserOnboardingEvent,
  type UserOnboardingHook,
} from "./user-onboarding.registry";
export { IdentityModule } from "./identity.module";
