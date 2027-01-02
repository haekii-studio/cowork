import { type CanActivate, type ExecutionContext, Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { BusinessException } from "../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../shared/error/error-code";
import {
  IDENTITY_FACADE_TOKEN,
  type IdentityFacade,
  type OAuthScope,
} from "../identity.facade";
import {
  type AuthenticatedFastifyRequest,
  REQUIRED_OAUTH_SCOPES_KEY,
} from "./auth.decorators";
import { IdentityErrorCode } from "./identity.error-code";

/**
 * 외부 인앱 서버가 Bearer OAuth Access Token으로 Fellow 파운데이션 API에 접근할 때 스코프를 검증합니다.
 */
@Injectable()
export class OAuthScopeGuard implements CanActivate {
  constructor(
    @Inject(IDENTITY_FACADE_TOKEN) private readonly identity: IdentityFacade,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedFastifyRequest>();
    const rawAuth = req.headers.authorization;
    const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
    if (!authHeader || !authHeader.toLowerCase().startsWith("bearer ")) {
      throw new BusinessException(CommonErrorCode.UNAUTHORIZED);
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new BusinessException(CommonErrorCode.UNAUTHORIZED);
    }

    const oauthCtx = await this.identity.verifyOAuthAccessToken(token);
    if (!oauthCtx) {
      throw new BusinessException(IdentityErrorCode.INVALID_TOKEN);
    }

    const requiredScopes = this.reflector.getAllAndOverride<OAuthScope[] | undefined>(
      REQUIRED_OAUTH_SCOPES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (requiredScopes && requiredScopes.length > 0) {
      const missing = requiredScopes.some((scope) => !oauthCtx.scopes.includes(scope));
      if (missing) {
        throw new BusinessException(IdentityErrorCode.INSUFFICIENT_SCOPE);
      }
    }

    req.oauthContext = oauthCtx;
    return true;
  }
}
