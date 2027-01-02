import { type CanActivate, type ExecutionContext, Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { BusinessException } from "../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../shared/error/error-code";
import type { PermissionKey } from "../domain/role/permission-key";
import {
  IDENTITY_FACADE_TOKEN,
  type AuthPrincipal,
  type IdentityFacade,
  type PatScope,
  type UserRole,
} from "../identity.facade";
import { HmacSessionSigner } from "../infrastructure/hmac-session-signer";
import {
  type AuthenticatedFastifyRequest,
  REQUIRED_PERMISSIONS_KEY,
  REQUIRED_ROLES_KEY,
  REQUIRED_SCOPE_KEY,
} from "./auth.decorators";
import { IdentityErrorCode } from "./identity.error-code";

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(IDENTITY_FACADE_TOKEN) private readonly identity: IdentityFacade,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedFastifyRequest>();
    const principal = await this.resolvePrincipal(req);
    if (!principal) {
      throw new BusinessException(CommonErrorCode.UNAUTHORIZED);
    }

    const requiredRoles = this.reflector.getAllAndOverride<UserRole[] | undefined>(
      REQUIRED_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (requiredRoles && requiredRoles.length > 0 && !requiredRoles.includes(principal.role)) {
      throw new BusinessException(CommonErrorCode.FORBIDDEN);
    }

    const requiredPermissions = this.reflector.getAllAndOverride<PermissionKey[] | undefined>(
      REQUIRED_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (requiredPermissions && requiredPermissions.length > 0 && principal.role !== "owner") {
      const held = new Set<string>(principal.permissions ?? []);
      const allowed = requiredPermissions.every((key) => held.has(key));
      if (!allowed) {
        throw new BusinessException(CommonErrorCode.FORBIDDEN);
      }
    }

    const requiredScope = this.reflector.getAllAndOverride<PatScope | undefined>(
      REQUIRED_SCOPE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (
      requiredScope &&
      (principal.authType === "pat" || principal.authType === "oauth") &&
      !principal.scopes.includes(requiredScope)
    ) {
      throw new BusinessException(IdentityErrorCode.INSUFFICIENT_SCOPE);
    }

    req.principal = principal;
    return true;
  }

  private async resolvePrincipal(req: AuthenticatedFastifyRequest): Promise<AuthPrincipal | null> {
    const rawAuth = req.headers.authorization;
    const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
    if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
      const token = authHeader.slice(7).trim();
      if (!token) return null;
      return this.identity.authenticateBearerToken(token, req.ip ?? null);
    }

    const sessionCookie = HmacSessionSigner.readSessionCookie(req.cookies);
    if (sessionCookie) {
      return this.identity.authenticateSessionToken(sessionCookie, req.ip ?? null);
    }

    return null;
  }
}
