import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { GROUP_REPOSITORY_TOKEN, type GroupRepository } from "../../domain/group/group.repository";
import { OAuthClient } from "../../domain/oauth/oauth-client";
import { OAuthGrant } from "../../domain/oauth/oauth-grant";
import { OAuthToken } from "../../domain/oauth/oauth-token";
import { OAUTH_REPOSITORY_TOKEN, type OAuthRepository } from "../../domain/oauth/oauth.repository";
import {
  generateOpaqueToken,
  sha256Hex,
  timingSafeEqualHex,
  verifyPkceS256,
} from "../../domain/oauth/pkce.policy";
import { USER_REPOSITORY_TOKEN, type UserRepository } from "../../domain/user/user.repository";
import type {
  AuthPrincipal,
  OAuthAccessContext,
  OAuthScope,
  ProvisionedOAuthClient,
} from "../../identity.facade";
import { IdentityErrorCode } from "../identity.error-code";
import type {
  OAuthAuthorizeDecideView,
  OAuthGrantView,
  OAuthTokenView,
  OAuthUserInfoView,
} from "../identity.views";
import type { OAuthAuthorizeDecideRequest, OAuthTokenRequest } from "./oauth.requests";

@Injectable()
export class OAuthService {
  constructor(
    @Inject(OAUTH_REPOSITORY_TOKEN) private readonly oauthRepo: OAuthRepository,
    @Inject(USER_REPOSITORY_TOKEN) private readonly userRepo: UserRepository,
    @Inject(GROUP_REPOSITORY_TOKEN) private readonly groupRepo: GroupRepository,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  async provisionClient(params: {
    appSlug: string;
    name: string;
    redirectUris: ReadonlyArray<string>;
    allowedOrigins: ReadonlyArray<string>;
    allowedScopes: ReadonlyArray<OAuthScope>;
  }): Promise<ProvisionedOAuthClient> {
    const now = this.clock.now();
    const clientId = generateOpaqueToken("den_app_", 16);
    const clientSecret = generateOpaqueToken("den_sec_", 24);
    const client = OAuthClient.create({
      id: crypto.randomUUID(),
      clientId,
      clientSecretHash: sha256Hex(clientSecret),
      appSlug: params.appSlug,
      name: params.name,
      redirectUris: params.redirectUris,
      allowedOrigins: params.allowedOrigins,
      allowedScopes: params.allowedScopes,
      now,
    });
    await this.tx.inWriteTx(() => this.oauthRepo.saveClient(client));
    return {
      clientId: client.clientId,
      clientSecret,
      appSlug: client.appSlug,
      allowedOrigins: [...client.allowedOrigins],
      allowedScopes: [...client.allowedScopes],
    };
  }

  async syncClient(params: {
    clientId: string;
    name: string;
    redirectUris: ReadonlyArray<string>;
    allowedOrigins: ReadonlyArray<string>;
    allowedScopes: ReadonlyArray<OAuthScope>;
    isActive: boolean;
  }): Promise<void> {
    await this.tx.inWriteTx(async () => {
      const client = await this.oauthRepo.findClientByClientId(params.clientId);
      if (!client) return;
      client.sync(params, this.clock.now());
      await this.oauthRepo.saveClient(client);
    });
  }

  async authorizeDecide(
    principal: AuthPrincipal,
    input: OAuthAuthorizeDecideRequest,
  ): Promise<OAuthAuthorizeDecideView> {
    const now = this.clock.now();
    const requestedScopes = Array.from(new Set(input.scopes));

    return this.tx.inWriteTx(async () => {
      const client = await this.oauthRepo.findClientByClientId(input.clientId);
      if (!client || !client.isActive) {
        throw new BusinessException(IdentityErrorCode.OAUTH_CLIENT_NOT_FOUND);
      }
      if (!client.allowsAllScopes(requestedScopes)) {
        throw new BusinessException(
          IdentityErrorCode.OAUTH_INVALID_REQUEST,
          "이 인앱에 허용되지 않은 스코프가 포함되어 있습니다.",
        );
      }
      if (
        input.redirectUri &&
        client.redirectUris.length > 0 &&
        !client.redirectUris.includes(input.redirectUri)
      ) {
        throw new BusinessException(
          IdentityErrorCode.OAUTH_INVALID_REQUEST,
          "등록되지 않은 redirectUri입니다.",
        );
      }

      let grant = await this.oauthRepo.findActiveGrant(principal.userId, client.clientId);
      const alreadyCovered = grant?.coversScopes(requestedScopes) ?? false;

      if (!alreadyCovered && !input.approve) {
        return {
          status: "consent_required",
          clientId: client.clientId,
          appSlug: client.appSlug,
          appName: client.name,
          requestedScopes,
          approvedScopes: grant ? [...grant.approvedScopes] : [],
        };
      }

      if (!grant) {
        grant = OAuthGrant.create({
          id: crypto.randomUUID(),
          userId: principal.userId,
          clientId: client.clientId,
          approvedScopes: requestedScopes,
          now,
        });
        await this.oauthRepo.saveGrant(grant);
      } else if (!alreadyCovered) {
        grant.mergeScopes(requestedScopes, now);
        await this.oauthRepo.saveGrant(grant);
      }

      const rawCode = generateOpaqueToken("den_code_", 24);
      const codeToken = OAuthToken.create({
        id: crypto.randomUUID(),
        grantId: grant.id,
        tokenType: "code",
        tokenHash: sha256Hex(rawCode),
        scopes: requestedScopes,
        pkceChallenge: input.codeChallenge,
        pkceMethod: input.codeChallengeMethod,
        redirectUri: input.redirectUri ?? null,
        expiresAt: new Date(now.getTime() + OAuthToken.CODE_TTL_MS),
        now,
      });
      await this.oauthRepo.saveToken(codeToken);

      return {
        status: "authorized",
        code: rawCode,
        clientId: client.clientId,
        appSlug: client.appSlug,
        appName: client.name,
        requestedScopes,
        approvedScopes: [...grant.approvedScopes],
      };
    });
  }

  async exchangeToken(input: OAuthTokenRequest): Promise<OAuthTokenView> {
    const now = this.clock.now();
    const issuer = getEnv().DEN_PUBLIC_URL.replace(/\/+$/, "");

    return this.tx.inWriteTx(async () => {
      const client = await this.oauthRepo.findClientByClientId(input.client_id);
      if (!client || !client.isActive) {
        throw new BusinessException(IdentityErrorCode.OAUTH_INVALID_GRANT);
      }

      // 클라이언트 시크릿이 전달되면 해시를 엄격 검증합니다(공개 PKCE 클라이언트와 서버 기밀 클라이언트 모두 수용).
      if (input.client_secret && client.clientSecretHash) {
        if (!timingSafeEqualHex(client.clientSecretHash, sha256Hex(input.client_secret))) {
          throw new BusinessException(IdentityErrorCode.OAUTH_INVALID_GRANT);
        }
      }

      if (input.grant_type === "authorization_code") {
        if (!input.code || !input.code_verifier) {
          throw new BusinessException(
            IdentityErrorCode.OAUTH_INVALID_REQUEST,
            "code와 code_verifier(PKCE)는 필수입니다.",
          );
        }
        const codeToken = await this.oauthRepo.findTokenByHash(sha256Hex(input.code));
        if (!codeToken || codeToken.tokenType !== "code" || !codeToken.isValid(now)) {
          throw new BusinessException(IdentityErrorCode.OAUTH_INVALID_GRANT);
        }
        if (!codeToken.pkceChallenge || !verifyPkceS256(input.code_verifier, codeToken.pkceChallenge)) {
          throw new BusinessException(IdentityErrorCode.OAUTH_INVALID_GRANT);
        }
        if (codeToken.redirectUri && input.redirect_uri && codeToken.redirectUri !== input.redirect_uri) {
          throw new BusinessException(IdentityErrorCode.OAUTH_INVALID_GRANT);
        }

        const grant = await this.oauthRepo.findGrantById(codeToken.grantId);
        if (!grant || !grant.isActive() || grant.clientId !== client.clientId) {
          throw new BusinessException(IdentityErrorCode.OAUTH_INVALID_GRANT);
        }
        const user = await this.userRepo.findById(grant.userId);
        if (!user || !user.isActive) {
          throw new BusinessException(IdentityErrorCode.OAUTH_INVALID_GRANT);
        }

        codeToken.markUsed(now);
        await this.oauthRepo.saveToken(codeToken);

        return this.issueTokenPair(grant.id, codeToken.scopes, issuer, now);
      }

      // refresh_token 회전 발급
      if (!input.refresh_token) {
        throw new BusinessException(
          IdentityErrorCode.OAUTH_INVALID_REQUEST,
          "refresh_token은 필수입니다.",
        );
      }
      const refreshToken = await this.oauthRepo.findTokenByHash(sha256Hex(input.refresh_token));
      if (!refreshToken || refreshToken.tokenType !== "refresh" || !refreshToken.isValid(now)) {
        throw new BusinessException(IdentityErrorCode.OAUTH_INVALID_GRANT);
      }
      const grant = await this.oauthRepo.findGrantById(refreshToken.grantId);
      if (!grant || !grant.isActive() || grant.clientId !== client.clientId) {
        throw new BusinessException(IdentityErrorCode.OAUTH_INVALID_GRANT);
      }
      const user = await this.userRepo.findById(grant.userId);
      if (!user || !user.isActive) {
        throw new BusinessException(IdentityErrorCode.OAUTH_INVALID_GRANT);
      }

      refreshToken.revoke(now);
      await this.oauthRepo.saveToken(refreshToken);

      return this.issueTokenPair(grant.id, refreshToken.scopes, issuer, now);
    });
  }

  async verifyAccessToken(rawToken: string): Promise<OAuthAccessContext | null> {
    const now = this.clock.now();
    return this.tx.inReadTx(async () => {
      const token = await this.oauthRepo.findTokenByHash(sha256Hex(rawToken));
      if (!token || token.tokenType !== "access" || !token.isValid(now)) {
        return null;
      }
      const grant = await this.oauthRepo.findGrantById(token.grantId);
      if (!grant || !grant.isActive()) return null;

      const client = await this.oauthRepo.findClientByClientId(grant.clientId);
      if (!client || !client.isActive) return null;

      const user = await this.userRepo.findById(grant.userId);
      if (!user || !user.isActive) return null;

      const groups = await this.groupRepo.listGroupSlugsByUserId(user.id);
      return {
        tokenId: token.id,
        grantId: grant.id,
        clientId: client.clientId,
        appSlug: client.appSlug,
        userId: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        groups,
        scopes: [...token.scopes],
      };
    });
  }

  getUserInfo(oauth: OAuthAccessContext): OAuthUserInfoView {
    return {
      sub: oauth.userId,
      iss: getEnv().DEN_PUBLIC_URL.replace(/\/+$/, ""),
      email: oauth.email,
      displayName: oauth.displayName,
      role: oauth.role,
      groups: [...oauth.groups],
    };
  }

  async listMyGrants(principal: AuthPrincipal): Promise<OAuthGrantView[]> {
    return this.tx.inReadTx(async () => {
      const grants = await this.oauthRepo.listActiveGrantsByUserId(principal.userId);
      const views: OAuthGrantView[] = [];
      for (const grant of grants) {
        const client = await this.oauthRepo.findClientByClientId(grant.clientId);
        if (!client) continue;
        views.push({
          id: grant.id,
          clientId: grant.clientId,
          appSlug: client.appSlug,
          appName: client.name,
          approvedScopes: [...grant.approvedScopes],
          createdAt: grant.createdAt.toISOString(),
          updatedAt: grant.updatedAt.toISOString(),
        });
      }
      return views;
    });
  }

  async revokeMyGrant(principal: AuthPrincipal, clientId: string): Promise<void> {
    const now = this.clock.now();
    await this.tx.inWriteTx(async () => {
      const grant = await this.oauthRepo.findActiveGrant(principal.userId, clientId);
      if (!grant) return;
      grant.revoke(now);
      await this.oauthRepo.saveGrant(grant);
      await this.oauthRepo.revokeTokensByGrantId(grant.id, now);
    });
  }

  async revokeRawToken(rawToken: string): Promise<void> {
    const now = this.clock.now();
    await this.tx.inWriteTx(async () => {
      const token = await this.oauthRepo.findTokenByHash(sha256Hex(rawToken));
      if (!token) return;
      token.revoke(now);
      await this.oauthRepo.saveToken(token);
    });
  }

  private async issueTokenPair(
    grantId: string,
    scopes: ReadonlyArray<OAuthScope>,
    issuer: string,
    now: Date,
  ): Promise<OAuthTokenView> {
    const rawAccess = generateOpaqueToken("den_oa_", 32);
    const rawRefresh = generateOpaqueToken("den_or_", 32);

    const accessToken = OAuthToken.create({
      id: crypto.randomUUID(),
      grantId,
      tokenType: "access",
      tokenHash: sha256Hex(rawAccess),
      scopes,
      expiresAt: new Date(now.getTime() + OAuthToken.ACCESS_TTL_MS),
      now,
    });
    const refreshToken = OAuthToken.create({
      id: crypto.randomUUID(),
      grantId,
      tokenType: "refresh",
      tokenHash: sha256Hex(rawRefresh),
      scopes,
      expiresAt: new Date(now.getTime() + OAuthToken.REFRESH_TTL_MS),
      now,
    });
    await this.oauthRepo.saveToken(accessToken);
    await this.oauthRepo.saveToken(refreshToken);

    return {
      token_type: "Bearer",
      access_token: rawAccess,
      refresh_token: rawRefresh,
      expires_in: Math.floor(OAuthToken.ACCESS_TTL_MS / 1000),
      scope: scopes.join(" "),
      iss: issuer,
    };
  }
}
