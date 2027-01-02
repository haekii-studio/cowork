import { createParamDecorator, type ExecutionContext, SetMetadata } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { BusinessException } from "../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../shared/error/error-code";
import type { PermissionKey } from "../domain/role/permission-key";
import type {
  AuthPrincipal,
  OAuthAccessContext,
  OAuthScope,
  PatScope,
  UserRole,
} from "../identity.facade";

export const REQUIRED_ROLES_KEY = "fellow:required_roles";
export const REQUIRED_PERMISSIONS_KEY = "fellow:required_permissions";
export const REQUIRED_SCOPE_KEY = "fellow:required_scope";
export const REQUIRED_OAUTH_SCOPES_KEY = "fellow:required_oauth_scopes";

export interface AuthenticatedFastifyRequest extends FastifyRequest {
  principal?: AuthPrincipal;
  oauthContext?: OAuthAccessContext;
}

export const RequireRoles = (...roles: UserRole[]) => SetMetadata(REQUIRED_ROLES_KEY, roles);
export const RequirePermissions = (...permissions: PermissionKey[]) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);
export const RequireScope = (scope: PatScope) => SetMetadata(REQUIRED_SCOPE_KEY, scope);
export const RequireOAuthScopes = (...scopes: OAuthScope[]) =>
  SetMetadata(REQUIRED_OAUTH_SCOPES_KEY, scopes);

export const CurrentPrincipal = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthPrincipal => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedFastifyRequest>();
    if (!req.principal) {
      throw new BusinessException(CommonErrorCode.UNAUTHORIZED);
    }
    return req.principal;
  },
);

export const CurrentOAuthContext = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): OAuthAccessContext => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedFastifyRequest>();
    if (!req.oauthContext) {
      throw new BusinessException(CommonErrorCode.UNAUTHORIZED);
    }
    return req.oauthContext;
  },
);
