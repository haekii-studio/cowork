export {
  ALL_OAUTH_SCOPES,
  IDENTITY_FACADE_TOKEN,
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
  type UserRole,
  type UserSummary,
} from "./identity.facade";
export {
  CurrentOAuthContext,
  CurrentPrincipal,
  RequireOAuthScopes,
  RequireRoles,
  RequireScope,
} from "./application/auth.decorators";
export { OAuthScopeGuard } from "./application/oauth-scope.guard";
export { AuthGuard } from "./application/session.guard";
export { IdentityModule } from "./identity.module";
