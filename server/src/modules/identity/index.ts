export {
  ALL_PERMISSION_KEYS,
  DEFAULT_MEMBER_PERMISSIONS,
  PERMISSION_DEFINITIONS,
  PERMISSION_GROUPS,
  SYSTEM_ROLE_IDS,
  type BillingSource,
  type PermissionDefinition,
  type PermissionGroupId,
  type PermissionGroupMeta,
  type PermissionKey,
} from "./domain/role/permission-key";
export type { AiQuotaStatus } from "./domain/user/ai-quota.policy";
export {
  ALL_OAUTH_SCOPES,
  IDENTITY_FACADE_TOKEN,
  type AiQuotaCheckResult,
  type AuthPrincipal,
  type GroupSummary,
  type IdentityFacade,
  type OAuthAccessContext,
  type OAuthScope,
  type OnboardedProjectResult,
  type PatScope,
  type ProjectAccessContext,
  type ProjectSummary,
  type ProjectVisibility,
  type ProvisionedOAuthClient,
  type RoleSummary,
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
export { IdentityModule } from "./identity.module";
