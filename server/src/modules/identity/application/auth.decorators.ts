import { createParamDecorator, type ExecutionContext, SetMetadata } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { BusinessException } from "../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../shared/error/error-code";
import type { AuthPrincipal, PatScope, UserRole } from "../identity.facade";

export const REQUIRED_ROLES_KEY = "den:required_roles";
export const REQUIRED_SCOPE_KEY = "den:required_scope";

export interface AuthenticatedFastifyRequest extends FastifyRequest {
  principal?: AuthPrincipal;
}

export const RequireRoles = (...roles: UserRole[]) => SetMetadata(REQUIRED_ROLES_KEY, roles);
export const RequireScope = (scope: PatScope) => SetMetadata(REQUIRED_SCOPE_KEY, scope);

export const CurrentPrincipal = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthPrincipal => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedFastifyRequest>();
    if (!req.principal) {
      throw new BusinessException(CommonErrorCode.UNAUTHORIZED);
    }
    return req.principal;
  },
);
