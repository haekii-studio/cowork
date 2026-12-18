export {
  IDENTITY_FACADE_TOKEN,
  type AuthPrincipal,
  type IdentityFacade,
  type OnboardedProjectResult,
  type PatScope,
  type ProjectAccessContext,
  type ProjectSummary,
  type ProjectVisibility,
  type UserRole,
  type UserSummary,
} from "./identity.facade";
export { CurrentPrincipal, RequireRoles, RequireScope } from "./application/auth.decorators";
export { AuthGuard } from "./application/session.guard";
export { IdentityModule } from "./identity.module";
