import { Inject, Injectable } from "@nestjs/common";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type {
  AuthPrincipal,
  IdentityFacade,
  OAuthAccessContext,
  OAuthScope,
  OnboardedProjectResult,
  ProjectAccessContext,
  ProjectSummary,
  ProjectVisibility,
  ProvisionedOAuthClient,
  UserSummary,
} from "../identity.facade";
import { AuthService } from "./auth/auth.service";
import { GroupService } from "./group/group.service";
import { IDENTITY_QUERY_TOKEN, type IdentityQuery } from "./identity.query";
import { OAuthService } from "./oauth/oauth.service";
import { ProjectService } from "./project/project.service";
import { PatService } from "./token/pat.service";

@Injectable()
export class IdentityFacadeImpl implements IdentityFacade {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(PatService) private readonly patService: PatService,
    @Inject(ProjectService) private readonly projectService: ProjectService,
    @Inject(GroupService) private readonly groupService: GroupService,
    @Inject(OAuthService) private readonly oauthService: OAuthService,
    @Inject(IDENTITY_QUERY_TOKEN) private readonly identityQuery: IdentityQuery,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
  ) {}

  authenticatePat(rawToken: string): Promise<AuthPrincipal | null> {
    return this.patService.authenticatePat(rawToken);
  }

  authenticateSessionToken(
    sessionToken: string,
    ipAddress?: string | null,
  ): Promise<AuthPrincipal | null> {
    return this.authService.authenticateSession(sessionToken, ipAddress ?? null);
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

  listUserGroupIds(userId: string): Promise<string[]> {
    return this.groupService.listUserGroupIds(userId);
  }

  listUserGroupSlugs(userId: string): Promise<string[]> {
    return this.groupService.listUserGroupSlugs(userId);
  }

  listGroupMemberUserIds(groupIds: ReadonlyArray<string>): Promise<string[]> {
    return this.groupService.listGroupMemberUserIds(groupIds);
  }

  resolveAuthorizedProject(params: {
    principal: AuthPrincipal;
    projectSlug: string;
    markerToken?: string;
    requireMarkerVerification: boolean;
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

  async listActiveUsers(): Promise<UserSummary[]> {
    const all = await this.tx.inReadTx(() => this.identityQuery.listUsers());
    return all
      .filter((u) => u.isActive)
      .map((u) => ({
        id: u.id,
        email: u.email,
        displayName: u.displayName,
        role: u.role,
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
      slug: p.slug,
      name: p.name,
      repoSlug: p.repoSlug,
      ontologyProductKey: p.ontologyProductKey,
      visibility: p.visibility,
      isActive: p.isActive,
    }));
  }
}
