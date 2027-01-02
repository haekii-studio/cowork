import { Inject, Injectable } from "@nestjs/common";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { BillingSource } from "../domain/role/permission-key";
import type {
  AiQuotaCheckResult,
  AuthPrincipal,
  IdentityFacade,
  OAuthAccessContext,
  OAuthScope,
  OnboardedProjectResult,
  PatScope,
  ProjectAccessContext,
  ProjectSummary,
  ProjectVisibility,
  ProvisionedOAuthClient,
  TeamSummary,
  UserNotificationPrefsSnapshot,
  UserSummary,
} from "../identity.facade";
import { HmacSessionSigner } from "../infrastructure/hmac-session-signer";
import { AuthService } from "./auth/auth.service";
import { IDENTITY_QUERY_TOKEN, type IdentityQuery } from "./identity.query";
import { OAuthService } from "./oauth/oauth.service";
import { ProjectService } from "./project/project.service";
import { RoleService } from "./role/role.service";
import { TeamService } from "./team/team.service";
import { PatService } from "./token/pat.service";

@Injectable()
export class IdentityFacadeImpl implements IdentityFacade {
  private static readonly PAT_SCOPE_SET = new Set<string>([
    "mcp:read",
    "ontology:read",
    "ontology:propose",
    "ontology:write",
    "catalog:read",
    "catalog:write",
    "projects:write",
  ]);

  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(PatService) private readonly patService: PatService,
    @Inject(ProjectService) private readonly projectService: ProjectService,
    @Inject(RoleService) private readonly roleService: RoleService,
    @Inject(TeamService) private readonly teamService: TeamService,
    @Inject(OAuthService) private readonly oauthService: OAuthService,
    @Inject(IDENTITY_QUERY_TOKEN) private readonly identityQuery: IdentityQuery,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
  ) {}

  authenticatePat(rawToken: string): Promise<AuthPrincipal | null> {
    return this.patService.authenticatePat(rawToken);
  }

  async authenticateBearerToken(
    rawToken: string,
    ipAddress?: string | null,
  ): Promise<AuthPrincipal | null> {
    if (HmacSessionSigner.isBearerSessionToken(rawToken)) {
      return this.authService.authenticateSession(rawToken, ipAddress ?? null);
    }
    const pat = await this.patService.authenticatePat(rawToken);
    if (pat) {
      return pat;
    }
    const oauth = await this.oauthService.verifyAccessToken(rawToken);
    if (!oauth) {
      return null;
    }
    return {
      userId: oauth.userId,
      email: oauth.email,
      displayName: oauth.displayName,
      title: oauth.title,
      role: oauth.role,
      roleIds: oauth.roleIds,
      roleSlugs: oauth.roles,
      permissions: oauth.permissions,
      authType: "oauth",
      oauthClientId: oauth.clientId,
      scopes: oauth.scopes.filter((s): s is PatScope => IdentityFacadeImpl.PAT_SCOPE_SET.has(s)),
      allowedProjectIds: oauth.allowedProjectIds ? [...oauth.allowedProjectIds] : null,
    };
  }

  authenticateSessionToken(
    sessionToken: string,
    ipAddress?: string | null,
  ): Promise<AuthPrincipal | null> {
    return this.authService.authenticateSession(sessionToken, ipAddress ?? null);
  }

  consumeWsTicket(ticket: string, ipAddress?: string | null): Promise<AuthPrincipal | null> {
    return this.authService.consumeWsTicket(ticket, ipAddress ?? null);
  }

  verifyOAuthAccessToken(rawToken: string): Promise<OAuthAccessContext | null> {
    return this.oauthService.verifyAccessToken(rawToken);
  }

  provisionOAuthClient(params: {
    appSlug: string;
    name: string;
    redirectUris: ReadonlyArray<string>;
    allowedOrigins: ReadonlyArray<string>;
    allowedScopes: ReadonlyArray<OAuthScope>;
  }): Promise<ProvisionedOAuthClient> {
    return this.oauthService.provisionClient(params);
  }

  syncOAuthClient(params: {
    clientId: string;
    name: string;
    redirectUris: ReadonlyArray<string>;
    allowedOrigins: ReadonlyArray<string>;
    allowedScopes: ReadonlyArray<OAuthScope>;
    isActive: boolean;
  }): Promise<void> {
    return this.oauthService.syncClient(params);
  }

  listUserRoleIds(userId: string): Promise<string[]> {
    return this.roleService.listUserRoleIds(userId);
  }

  listUserRoleSlugs(userId: string): Promise<string[]> {
    return this.roleService.listUserRoleSlugs(userId);
  }

  listRoleMemberUserIds(roleIds: ReadonlyArray<string>): Promise<string[]> {
    return this.roleService.listRoleMemberUserIds(roleIds);
  }

  listTeamMemberUserIds(teamIds: ReadonlyArray<string>): Promise<string[]> {
    return this.teamService.listTeamMemberUserIds(teamIds);
  }

  listUserTeamIds(userId: string): Promise<string[]> {
    return this.teamService.listUserTeamIds(userId);
  }

  listAllTeams(): Promise<TeamSummary[]> {
    return this.teamService.listAllTeams();
  }

  listUserGroupIds(userId: string): Promise<string[]> {
    return this.roleService.listUserRoleIds(userId);
  }

  listUserGroupSlugs(userId: string): Promise<string[]> {
    return this.roleService.listUserRoleSlugs(userId);
  }

  listGroupMemberUserIds(groupIds: ReadonlyArray<string>): Promise<string[]> {
    return this.roleService.listRoleMemberUserIds(groupIds);
  }

  checkAiQuota(userId: string, billingSource: BillingSource): Promise<AiQuotaCheckResult> {
    return this.authService.checkAiQuota(userId, billingSource);
  }

  consumeAiQuotaAlert(userId: string): Promise<AiQuotaCheckResult | null> {
    return this.authService.consumeAiQuotaAlert(userId);
  }

  listAdminUserIds(): Promise<string[]> {
    return this.authService.listAdminUserIds();
  }

  resolveAuthorizedProject(params: {
    principal: AuthPrincipal;
    projectSlug: string;
    guardMode?: "project_query" | "marker_verified";
  }): Promise<ProjectAccessContext> {
    return this.projectService.resolveAuthorizedProject(params);
  }

  ensureProjectForOnboarding(params: {
    principal: AuthPrincipal;
    slug: string;
    name: string;
    repoSlug?: string | null;
    visibility?: ProjectVisibility;
  }): Promise<OnboardedProjectResult> {
    return this.projectService.ensureProjectForOnboarding(params);
  }

  findUsersByIds(ids: ReadonlyArray<string>): Promise<Map<string, UserSummary>> {
    return this.tx.inReadTx(() => this.identityQuery.findUserSummariesByIds(ids));
  }

  findUserNotificationPrefsByIds(
    userIds: ReadonlyArray<string>,
  ): Promise<Map<string, UserNotificationPrefsSnapshot>> {
    return this.tx.inReadTx(() => this.identityQuery.findUserNotificationPrefsByIds(userIds));
  }

  async listActiveUsers(): Promise<UserSummary[]> {
    const all = await this.tx.inReadTx(() => this.identityQuery.listUsers());
    return all
      .filter((u) => u.isActive)
      .map((u) => ({
        id: u.id,
        publicId: u.publicId,
        email: u.email,
        displayName: u.displayName,
        title: u.title,
        role: u.role,
        isActive: u.isActive,
        avatarMember: u.avatarMember ?? null,
        avatarStyle: u.avatarStyle ?? "3d",
        avatarBgColor: u.avatarBgColor ?? null,
        avatarUrl: u.avatarUrl ?? null,
        avatarDominantColor: u.avatarDominantColor ?? null,
      }));
  }

  async findActiveUserById(userId: string): Promise<UserSummary | null> {
    const active = await this.listActiveUsers();
    return active.find((u) => u.id === userId) ?? null;
  }

  async listProjectsForPrincipal(principal: AuthPrincipal): Promise<ProjectSummary[]> {
    const list = await this.projectService.listProjects(principal);
    return list.map((p) => ({
      id: p.id,
      publicId: p.publicId,
      slug: p.slug,
      name: p.name,
      repoSlug: p.repoSlug,
      ontologyProductKey: p.ontologyProductKey,
      visibility: p.visibility,
      isActive: p.isActive,
    }));
  }
}
