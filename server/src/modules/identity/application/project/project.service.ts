import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { withPublicIdRetry } from "../../../../shared/domain/public-id";
import { BusinessException } from "../../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../../shared/error/error-code";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { Project } from "../../domain/project/project";
import {
  PROJECT_REPOSITORY_TOKEN,
  type ProjectRepository,
} from "../../domain/project/project.repository";
import type {
  AuthPrincipal,
  OnboardedProjectResult,
  ProjectAccessContext,
  ProjectSummary,
  ProjectVisibility,
} from "../../identity.facade";
import { IdentityErrorCode } from "../identity.error-code";
import { IDENTITY_QUERY_TOKEN, type IdentityQuery } from "../identity.query";
import type { ProjectSnippetsView, ProjectView } from "../identity.views";
import type { CreateProjectRequest, UpdateProjectRequest } from "./project.requests";

@Injectable()
export class ProjectService {
  constructor(
    @Inject(PROJECT_REPOSITORY_TOKEN) private readonly projectRepo: ProjectRepository,
    @Inject(IDENTITY_QUERY_TOKEN) private readonly identityQuery: IdentityQuery,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  async listProjects(principal: AuthPrincipal): Promise<ProjectView[]> {
    const all = await this.tx.inReadTx(() => this.identityQuery.listProjects());
    if (principal.allowedProjectIds === null) {
      return all;
    }
    const allowedSet = new Set(principal.allowedProjectIds);
    return all.filter((p) => allowedSet.has(p.id));
  }

  async getProjectBySlug(slug: string): Promise<ProjectView> {
    const project = await this.tx.inReadTx(() => this.identityQuery.findProjectBySlug(slug));
    if (!project) {
      throw new BusinessException(IdentityErrorCode.PROJECT_NOT_FOUND);
    }
    return project;
  }

  async createProject(
    principal: AuthPrincipal,
    input: CreateProjectRequest,
  ): Promise<ProjectView> {
    return withPublicIdRetry((publicId) =>
      this.tx.inWriteTx(async () => {
        const existing = await this.projectRepo.findBySlug(input.slug);
        if (existing) {
          throw new BusinessException(
            CommonErrorCode.CONFLICT,
            `프로젝트 슬러그 '${input.slug}'가 이미 존재합니다.`,
          );
        }
        const project = Project.create({
          id: crypto.randomUUID(),
          publicId,
          slug: input.slug,
          name: input.name,
          repoSlug: input.repoSlug ?? null,
          ontologyProductKey: input.ontologyProductKey ?? null,
          visibility: input.visibility,
          now: this.clock.now(),
        });

        await this.projectRepo.save(project);
        await this.projectRepo.addMember(project.id, principal.userId, "maintainer");
        return this.toView(project);
      }),
    );
  }

  /**
   * 빌더가 새 저장소에서 에이전트를 통해 원클릭 온보딩할 때 프로젝트를 자동 등록(또는 기존 조회)합니다.
   * 신규 생성은 PAT에 projects:write 스코프가 있는 경우에만 허용합니다.
   */
  async ensureProjectForOnboarding(params: {
    principal: AuthPrincipal;
    slug: string;
    name: string;
    repoSlug?: string | null;
    visibility?: ProjectVisibility;
  }): Promise<OnboardedProjectResult> {
    const normalizedSlug = params.slug.trim().toLowerCase();
    const { created, project } = await withPublicIdRetry((publicId) =>
      this.tx.inWriteTx(async () => {
        const existing = await this.projectRepo.findBySlug(normalizedSlug);
        if (existing) {
          if (!existing.isActive) {
            throw new BusinessException(IdentityErrorCode.PROJECT_NOT_ALLOWED);
          }
          if (
            params.principal.allowedProjectIds !== null &&
            !params.principal.allowedProjectIds.includes(existing.id)
          ) {
            throw new BusinessException(IdentityErrorCode.PROJECT_NOT_ALLOWED);
          }
          if (params.principal.role === "member") {
            const memberCount = await this.projectRepo.countMembers(existing.id);
            if (memberCount > 0) {
              const isMember = await this.projectRepo.hasMember(
                existing.id,
                params.principal.userId,
              );
              if (!isMember && existing.visibility === "private") {
                throw new BusinessException(IdentityErrorCode.PROJECT_NOT_ALLOWED);
              }
            }
          }
          return { created: false, project: existing };
        }

        if (
          params.principal.authType === "pat" &&
          !params.principal.scopes.includes("projects:write")
        ) {
          throw new BusinessException(
            CommonErrorCode.FORBIDDEN,
            "새 프로젝트를 자동 온보딩하려면 PAT에 'projects:write' 스코프가 필요합니다.",
          );
        }

        const nextProject = Project.create({
          id: crypto.randomUUID(),
          publicId,
          slug: normalizedSlug,
          name: params.name.trim() || normalizedSlug,
          repoSlug: params.repoSlug?.trim() || null,
          ontologyProductKey: null,
          visibility: params.visibility ?? "private",
          now: this.clock.now(),
        });
        await this.projectRepo.save(nextProject);
        await this.projectRepo.addMember(nextProject.id, params.principal.userId, "maintainer");
        return { created: true, project: nextProject };
      }),
    );

    const publicUrl = getEnv().COWORK_PUBLIC_URL.replace(/\/+$/, "");
    const summary: ProjectSummary = {
      id: project.id,
      publicId: project.publicId,
      slug: project.slug,
      name: project.name,
      repoSlug: project.repoSlug,
      ontologyProductKey: project.ontologyProductKey,
      visibility: project.visibility,
      isActive: project.isActive,
    };

    return {
      created,
      project: summary,
      markerToken: project.markerToken,
      mcpJson: {
        mcpServers: {
          cowork: {
            type: "http",
            url: `${publicUrl}/mcp?project=${project.slug}`,
          },
        },
      },
      markerJson: {
        schemaVersion: 1,
        project: project.slug,
        markerToken: project.markerToken,
      },
    };
  }

  async updateProject(slug: string, input: UpdateProjectRequest): Promise<ProjectView> {
    return this.tx.inWriteTx(async () => {
      const project = await this.projectRepo.findBySlug(slug);
      if (!project) {
        throw new BusinessException(IdentityErrorCode.PROJECT_NOT_FOUND);
      }
      project.update(input, this.clock.now());
      await this.projectRepo.save(project);
      return this.toView(project);
    });
  }

  async rotateMarkerToken(slug: string): Promise<ProjectView> {
    return this.tx.inWriteTx(async () => {
      const project = await this.projectRepo.findBySlug(slug);
      if (!project) {
        throw new BusinessException(IdentityErrorCode.PROJECT_NOT_FOUND);
      }
      project.rotateMarkerToken(this.clock.now());
      await this.projectRepo.save(project);
      return this.toView(project);
    });
  }

  async deleteProject(slug: string): Promise<void> {
    await this.tx.inWriteTx(async () => {
      const project = await this.projectRepo.findBySlug(slug);
      if (!project) {
        throw new BusinessException(IdentityErrorCode.PROJECT_NOT_FOUND);
      }
      project.softDelete(this.clock.now());
      await this.projectRepo.save(project);
    });
  }

  async getSnippets(slug: string): Promise<ProjectSnippetsView> {
    const project = await this.getProjectBySlug(slug);
    const publicUrl = getEnv().COWORK_PUBLIC_URL.replace(/\/+$/, "");

    return {
      mcpJson: {
        mcpServers: {
          cowork: {
            type: "http",
            url: `${publicUrl}/mcp?project=${project.slug}`,
          },
        },
      },
      markerJson: {
        schemaVersion: 1,
        project: project.slug,
        markerToken: project.markerToken,
      },
    };
  }

  async resolveAuthorizedProject(params: {
    principal: AuthPrincipal;
    projectSlug: string;
    markerToken?: string;
    requireMarkerVerification: boolean;
  }): Promise<ProjectAccessContext> {
    return this.tx.inReadTx(async () => {
      const project = await this.projectRepo.findBySlug(params.projectSlug);
      if (!project || !project.isActive) {
        throw new BusinessException(IdentityErrorCode.PROJECT_NOT_ALLOWED);
      }

      if (
        params.principal.allowedProjectIds !== null &&
        !params.principal.allowedProjectIds.includes(project.id)
      ) {
        throw new BusinessException(IdentityErrorCode.PROJECT_NOT_ALLOWED);
      }

      if (params.principal.role === "member") {
        const memberCount = await this.projectRepo.countMembers(project.id);
        if (memberCount > 0) {
          const isMember = await this.projectRepo.hasMember(project.id, params.principal.userId);
          if (!isMember && project.visibility === "private") {
            throw new BusinessException(IdentityErrorCode.PROJECT_NOT_ALLOWED);
          }
        }
      }

      let guardMode: "project_query" | "marker_verified" = "project_query";
      if (params.requireMarkerVerification) {
        if (!params.markerToken || !project.matchesMarkerToken(params.markerToken)) {
          throw new BusinessException(IdentityErrorCode.PROJECT_MARKER_INVALID);
        }
        guardMode = "marker_verified";
      } else if (params.markerToken) {
        if (!project.matchesMarkerToken(params.markerToken)) {
          throw new BusinessException(IdentityErrorCode.PROJECT_MARKER_INVALID);
        }
        guardMode = "marker_verified";
      }

      const summary: ProjectSummary = {
        id: project.id,
        publicId: project.publicId,
        slug: project.slug,
        name: project.name,
        repoSlug: project.repoSlug,
        ontologyProductKey: project.ontologyProductKey,
        visibility: project.visibility,
        isActive: project.isActive,
      };

      return { project: summary, guardMode };
    });
  }

  private toView(project: Project): ProjectView {
    return {
      id: project.id,
      publicId: project.publicId,
      slug: project.slug,
      name: project.name,
      repoSlug: project.repoSlug,
      ontologyProductKey: project.ontologyProductKey,
      markerToken: project.markerToken,
      visibility: project.visibility,
      isActive: project.isActive,
      createdAt: project.createdAt.toISOString(),
      updatedAt: project.updatedAt.toISOString(),
    };
  }
}
