import { Inject, Injectable } from "@nestjs/common";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type {
  AuthPrincipal,
  IdentityFacade,
  OnboardedProjectResult,
  ProjectAccessContext,
  ProjectSummary,
  ProjectVisibility,
  UserSummary,
} from "../identity.facade";
import { AuthService } from "./auth/auth.service";
import { IDENTITY_QUERY_TOKEN, type IdentityQuery } from "./identity.query";
import { ProjectService } from "./project/project.service";
import { PatService } from "./token/pat.service";

@Injectable()
export class IdentityFacadeImpl implements IdentityFacade {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(PatService) private readonly patService: PatService,
    @Inject(ProjectService) private readonly projectService: ProjectService,
    @Inject(IDENTITY_QUERY_TOKEN) private readonly identityQuery: IdentityQuery,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
  ) {}

  authenticatePat(rawToken: string): Promise<AuthPrincipal | null> {
    return this.patService.authenticatePat(rawToken);
  }

  authenticateSessionToken(sessionToken: string): Promise<AuthPrincipal | null> {
    return this.authService.authenticateSession(sessionToken);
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
