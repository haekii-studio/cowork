import crypto from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { OAuthClient } from "../../domain/oauth/oauth-client";
import { OAuthGrant } from "../../domain/oauth/oauth-grant";
import { OAuthRedirectUriPolicy } from "../../domain/oauth/oauth-redirect-uri.policy";
import { OAuthToken } from "../../domain/oauth/oauth-token";
import { OAUTH_REPOSITORY_TOKEN, type OAuthRepository } from "../../domain/oauth/oauth.repository";
import {
  generateOpaqueToken,
  sha256Hex,
  timingSafeEqualHex,
  verifyPkceS256,
} from "../../domain/oauth/pkce.policy";
import {
  ALL_PERMISSION_KEYS,
  derivePrimarySystemRole,
  type PermissionKey,
} from "../../domain/role/permission-key";
import {
  PROJECT_REPOSITORY_TOKEN,
  type ProjectRepository,
} from "../../domain/project/project.repository";
import { ROLE_REPOSITORY_TOKEN, type RoleRepository } from "../../domain/role/role.repository";
import { TEAM_REPOSITORY_TOKEN, type TeamRepository } from "../../domain/team/team.repository";
import { USER_REPOSITORY_TOKEN, type UserRepository } from "../../domain/user/user.repository";
import {
  ALL_OAUTH_SCOPES,
  MCP_OAUTH_SCOPES,
  type AuthPrincipal,
  type OAuthAccessContext,
  type OAuthScope,
  type ProvisionedOAuthClient,
} from "../../identity.facade";
import { IdentityErrorCode } from "../identity.error-code";
import type {
  OAuthAuthorizationServerMetadataView,
  OAuthAuthorizeDecideView,
  OAuthClientPreviewView,
  OAuthDynamicClientView,
  OAuthGrantView,
  OAuthProtectedResourceMetadataView,
  OAuthTokenView,
  OAuthUserInfoView,
} from "../identity.views";
import type {
  OAuthAuthorizeDecideRequest,
  OAuthDynamicClientRegisterRequest,
  OAuthTokenRequest,
} from "./oauth.requests";

@Injectable()
export class OAuthService {
  constructor(
    @Inject(OAUTH_REPOSITORY_TOKEN) private readonly oauthRepo: OAuthRepository,
    @Inject(USER_REPOSITORY_TOKEN) private readonly userRepo: UserRepository,
    @Inject(ROLE_REPOSITORY_TOKEN) private readonly roleRepo: RoleRepository,
    @Inject(TEAM_REPOSITORY_TOKEN) private readonly teamRepo: TeamRepository,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Optional() @Inject(PROJECT_REPOSITORY_TOKEN) private readonly projectRepo?: ProjectRepository,
  ) {}

  async provisionClient(params: {
    appSlug: string;
    name: string;
    redirectUris: ReadonlyArray<string>;
    allowedOrigins: ReadonlyArray<string>;
    allowedScopes: ReadonlyArray<OAuthScope>;
  }): Promise<ProvisionedOAuthClient> {
    const now = this.clock.now();
    const clientId = generateOpaqueToken("fellow_app_", 16);
    const clientSecret = generateOpaqueToken("fellow_sec_", 24);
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

  async registerDynamicClient(
    input: OAuthDynamicClientRegisterRequest,
  ): Promise<OAuthDynamicClientView> {
    const now = this.clock.now();
    const requestedScopes = OAuthRedirectUriPolicy.parseRequestedScopes(
      input.scope,
      MCP_OAUTH_SCOPES,
      ALL_OAUTH_SCOPES,
    );

    const clientId = generateOpaqueToken("fellow_mcp_", 16);
    const authMethod = input.token_endpoint_auth_method;
    const rawSecret = authMethod === "none" ? null : generateOpaqueToken("fellow_sec_", 24);

    const client = OAuthClient.createDynamic({
      id: crypto.randomUUID(),
      clientId,
      clientSecretHash: rawSecret ? sha256Hex(rawSecret) : null,
      name: input.client_name,
      redirectUris: input.redirect_uris,
      allowedScopes: requestedScopes,
      tokenEndpointAuthMethod: authMethod,
      now,
    });

    await this.tx.inWriteTx(() => this.oauthRepo.saveClient(client));

    return {
      client_id: client.clientId,
      ...(rawSecret ? { client_secret: rawSecret } : {}),
      client_id_issued_at: Math.floor(now.getTime() / 1000),
      client_name: client.name,
      redirect_uris: [...client.redirectUris],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: client.tokenEndpointAuthMethod,
      scope: client.allowedScopes.join(" "),
    };
  }

  async getClientPreview(clientId: string): Promise<OAuthClientPreviewView> {
    const client = await this.tx.inReadTx(() => this.oauthRepo.findClientByClientId(clientId));
    if (!client || !client.isActive) {
      throw new BusinessException(IdentityErrorCode.OAUTH_CLIENT_NOT_FOUND);
    }
    return {
      clientId: client.clientId,
      name: client.name,
      appSlug: client.appSlug,
      redirectUris: [...client.redirectUris],
      allowedScopes: [...client.allowedScopes],
      isDynamic: client.isDynamic,
    };
  }

  getAuthorizationServerMetadata(baseUrl?: string): OAuthAuthorizationServerMetadataView {
    const issuer = (baseUrl ?? getEnv().FELLOW_PUBLIC_URL).replace(/\/+$/, "");
    return {
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      revocation_endpoint: `${issuer}/oauth/revoke`,
      registration_endpoint: `${issuer}/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: [
        "none",
        "client_secret_post",
        "client_secret_basic",
      ],
      scopes_supported: [...MCP_OAUTH_SCOPES],
    };
  }

  getProtectedResourceMetadata(baseUrl?: string): OAuthProtectedResourceMetadataView {
    const issuer = (baseUrl ?? getEnv().FELLOW_PUBLIC_URL).replace(/\/+$/, "");
    return {
      resource: `${issuer}/mcp`,
      authorization_servers: [issuer],
      bearer_methods_supported: ["header"],
      scopes_supported: [...MCP_OAUTH_SCOPES],
    };
  }

  async authorizeDecide(
    principal: AuthPrincipal,
    input: OAuthAuthorizeDecideRequest,
  ): Promise<OAuthAuthorizeDecideView> {
    const now = this.clock.now();
    const requestedScopes = Array.from(new Set(input.scopes));
    const publicUrl = getEnv().FELLOW_PUBLIC_URL.replace(/\/+$/, "");

    if (!OAuthRedirectUriPolicy.matchesResource(input.resource, publicUrl)) {
      throw new BusinessException(
        IdentityErrorCode.OAUTH_INVALID_REQUEST,
        "허용되지 않는 resource 대상입니다.",
      );
    }

    return this.tx.inWriteTx(async () => {
      const client = await this.oauthRepo.findClientByClientId(input.clientId);
      if (!client || !client.isActive) {
        throw new BusinessException(IdentityErrorCode.OAUTH_CLIENT_NOT_FOUND);
      }
      if (!client.allowsAllScopes(requestedScopes)) {
        throw new BusinessException(
          IdentityErrorCode.OAUTH_INVALID_REQUEST,
          "이 클라이언트에 허용되지 않은 스코프가 포함되어 있습니다.",
        );
      }
      if (client.redirectUris.length > 0) {
        if (!input.redirectUri || !client.redirectUris.includes(input.redirectUri)) {
          throw new BusinessException(
            IdentityErrorCode.OAUTH_INVALID_REQUEST,
            "등록되지 않은 redirectUri입니다.",
          );
        }
      }

      const normalizedAllowedProjectIds =
        input.allowedProjectIds === undefined
          ? undefined
          : input.allowedProjectIds === null
            ? null
            : Array.from(new Set(input.allowedProjectIds));

      if (normalizedAllowedProjectIds && normalizedAllowedProjectIds.length > 0 && this.projectRepo) {
        for (const projectId of normalizedAllowedProjectIds) {
          const project = await this.projectRepo.findById(projectId);
          if (!project || !project.isActive) {
            throw new BusinessException(IdentityErrorCode.PROJECT_NOT_ALLOWED);
          }
          if (principal.allowedProjectIds !== null && !principal.allowedProjectIds.includes(project.id)) {
            throw new BusinessException(IdentityErrorCode.PROJECT_NOT_ALLOWED);
          }
          if (principal.role === "member" && project.visibility === "private") {
            const memberCount = await this.projectRepo.countMembers(project.id);
            if (memberCount > 0) {
              const isMember = await this.projectRepo.hasMember(project.id, principal.userId);
              if (!isMember) {
                throw new BusinessException(IdentityErrorCode.PROJECT_NOT_ALLOWED);
              }
            }
          }
        }
      }

      let grant = await this.oauthRepo.findActiveGrant(principal.userId, client.clientId);
      const scopesCovered = grant?.coversScopes(requestedScopes) ?? false;
      const projectsChanged =
        normalizedAllowedProjectIds !== undefined &&
        grant !== null &&
        !grant.hasSameAllowedProjects(normalizedAllowedProjectIds);
      const alreadyCovered = scopesCovered && !projectsChanged;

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
          allowedProjectIds: normalizedAllowedProjectIds ?? null,
          now,
        });
        await this.oauthRepo.saveGrant(grant);
      } else if (!alreadyCovered) {
        if (!scopesCovered) {
          grant.mergeScopes(requestedScopes, now);
        }
        if (projectsChanged && normalizedAllowedProjectIds !== undefined) {
          grant.updateAllowedProjects(normalizedAllowedProjectIds, now);
        }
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
    const issuer = getEnv().FELLOW_PUBLIC_URL.replace(/\/+$/, "");

    if (!input.client_id) {
      throw new BusinessException(
        IdentityErrorCode.OAUTH_INVALID_REQUEST,
        "client_id는 필수입니다.",
      );
    }
    if (!OAuthRedirectUriPolicy.matchesResource(input.resource, issuer)) {
      throw new BusinessException(
        IdentityErrorCode.OAUTH_INVALID_REQUEST,
        "허용되지 않는 resource 대상입니다.",
      );
    }

    const clientId = input.client_id;
    return this.tx.inWriteTx(async () => {
      const client = await this.oauthRepo.findClientByClientId(clientId);
      if (!client || !client.isActive) {
        throw new BusinessException(IdentityErrorCode.OAUTH_INVALID_GRANT);
      }

      const requiresSecret =
        Boolean(client.clientSecretHash) && client.tokenEndpointAuthMethod !== "none";
      if (requiresSecret && !input.client_secret) {
        throw new BusinessException(IdentityErrorCode.OAUTH_INVALID_GRANT);
      }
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
        if (
          !codeToken.pkceChallenge ||
          !verifyPkceS256(input.code_verifier, codeToken.pkceChallenge)
        ) {
          throw new BusinessException(IdentityErrorCode.OAUTH_INVALID_GRANT);
        }
        if (codeToken.redirectUri) {
          const mustMatch = client.isDynamic || Boolean(input.redirect_uri);
          if (mustMatch && codeToken.redirectUri !== input.redirect_uri) {
            throw new BusinessException(IdentityErrorCode.OAUTH_INVALID_GRANT);
          }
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

      // 단일 읽기 트랜잭션 안에서 pg.Client 동시 쿼리를 피하려고 순차 조회합니다.
      const assignedRoles = await this.roleRepo.listRolesByUserId(user.id);
      const memberships = await this.teamRepo.listMembershipsByUserId(user.id);
      const activeTeams = await this.teamRepo.listActive();

      const roleIds = assignedRoles.map((r) => r.id);
      const roleSlugs = assignedRoles.map((r) => r.slug);
      const primaryRole =
        assignedRoles.length > 0
          ? derivePrimarySystemRole(
              assignedRoles.filter((r) => r.isSystem).map((r) => r.slug),
            )
          : user.role;

      const permSet = new Set<PermissionKey>();
      if (primaryRole === "owner") {
        for (const p of ALL_PERMISSION_KEYS) permSet.add(p);
      } else {
        for (const r of assignedRoles) {
          for (const p of r.permissions) permSet.add(p);
        }
      }

      const teamById = new Map(activeTeams.map((t) => [t.id, t]));
      const validMemberships = memberships.filter((m) => teamById.has(m.teamId));
      const primaryMembership = validMemberships.find((m) => m.isPrimary) ?? null;
      const primaryTeam = primaryMembership ? teamById.get(primaryMembership.teamId) ?? null : null;

      return {
        tokenId: token.id,
        grantId: grant.id,
        clientId: client.clientId,
        appSlug: client.appSlug,
        userId: user.id,
        email: user.email,
        displayName: user.displayName,
        title: user.title,
        role: primaryRole,
        roleIds,
        roles: roleSlugs,
        permissions: Array.from(permSet),
        primaryTeamId: primaryTeam?.id ?? null,
        primaryTeamSlug: primaryTeam?.slug ?? null,
        teamIds: validMemberships.map((m) => m.teamId),
        groups: roleSlugs,
        scopes: [...token.scopes],
        allowedProjectIds: grant.allowedProjectIds ? [...grant.allowedProjectIds] : null,
      };
    });
  }

  getUserInfo(oauth: OAuthAccessContext): OAuthUserInfoView {
    return {
      sub: oauth.userId,
      iss: getEnv().FELLOW_PUBLIC_URL.replace(/\/+$/, ""),
      email: oauth.email,
      displayName: oauth.displayName,
      title: oauth.title,
      role: oauth.role,
      roles: [...oauth.roles],
      roleIds: [...oauth.roleIds],
      permissions: [...oauth.permissions],
      primaryTeamId: oauth.primaryTeamId,
      primaryTeamSlug: oauth.primaryTeamSlug,
      teamIds: [...oauth.teamIds],
      groups: [...oauth.groups],
    };
  }

  async listMyGrants(principal: AuthPrincipal): Promise<OAuthGrantView[]> {
    return this.tx.inReadTx(async () => {
      const grants = await this.oauthRepo.listActiveGrantsByUserId(principal.userId);
      if (grants.length === 0) return [];
      const clients = await this.oauthRepo.findClientsByClientIds(
        grants.map((grant) => grant.clientId),
      );
      const clientById = new Map(clients.map((client) => [client.clientId, client]));
      const views: OAuthGrantView[] = [];
      for (const grant of grants) {
        const client = clientById.get(grant.clientId);
        if (!client) continue;
        views.push({
          id: grant.id,
          clientId: grant.clientId,
          appSlug: client.appSlug,
          appName: client.name,
          approvedScopes: [...grant.approvedScopes],
          allowedProjectIds: grant.allowedProjectIds ? [...grant.allowedProjectIds] : null,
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
