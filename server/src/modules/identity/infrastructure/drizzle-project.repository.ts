import { Inject, Injectable } from "@nestjs/common";
import { and, count, eq, isNull } from "drizzle-orm";
import { isPublicId, isUuid } from "../../../shared/domain/public-id";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { projectMembers, projects } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { Project } from "../domain/project/project";
import type { ProjectRepository } from "../domain/project/project.repository";

@Injectable()
export class DrizzleProjectRepository implements ProjectRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findById(id: string): Promise<Project | null> {
    const trimmed = id.trim();
    if (!trimmed) return null;
    // 외부 12자 public_id를 우선 조회하고, 기존 36자 UUID는 하위호환 경로로 유지합니다.
    const condition = isPublicId(trimmed)
      ? eq(projects.publicId, trimmed)
      : isUuid(trimmed)
        ? eq(projects.id, trimmed)
        : null;
    if (!condition) return null;
    const rows = await this.tx
      .current()
      .select()
      .from(projects)
      .where(and(condition, isNull(projects.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? Project.reconstitute(row) : null;
  }

  async findBySlug(slug: string): Promise<Project | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(projects)
      .where(and(eq(projects.slug, slug.trim().toLowerCase()), isNull(projects.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? Project.reconstitute(row) : null;
  }

  async save(project: Project): Promise<void> {
    await this.tx
      .current()
      .insert(projects)
      .values({
        id: project.id,
        publicId: project.publicId,
        slug: project.slug,
        name: project.name,
        repoSlug: project.repoSlug,
        ontologyProductKey: project.ontologyProductKey,
        visibility: project.visibility,
        isActive: project.isActive,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
        deletedAt: project.deletedAt,
      })
      .onConflictDoUpdate({
        target: projects.id,
        set: {
          name: project.name,
          repoSlug: project.repoSlug,
          ontologyProductKey: project.ontologyProductKey,
          visibility: project.visibility,
          isActive: project.isActive,
          updatedAt: project.updatedAt,
          deletedAt: project.deletedAt,
        },
      });
  }

  async addMember(
    projectId: string,
    userId: string,
    role: "maintainer" | "member" | "viewer",
  ): Promise<void> {
    await this.tx
      .current()
      .insert(projectMembers)
      .values({ projectId, userId, role })
      .onConflictDoUpdate({
        target: [projectMembers.projectId, projectMembers.userId],
        set: { role },
      });
  }

  async hasMember(projectId: string, userId: string): Promise<boolean> {
    const rows = await this.tx
      .current()
      .select({ projectId: projectMembers.projectId })
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)))
      .limit(1);
    return rows.length > 0;
  }

  async countMembers(projectId: string): Promise<number> {
    const rows = await this.tx
      .current()
      .select({ total: count() })
      .from(projectMembers)
      .where(eq(projectMembers.projectId, projectId));
    return rows[0]?.total ?? 0;
  }

  async listMemberProjectIds(userId: string): Promise<string[]> {
    const rows = await this.tx
      .current()
      .select({ projectId: projectMembers.projectId })
      .from(projectMembers)
      .where(eq(projectMembers.userId, userId));
    return rows.map((row) => row.projectId);
  }

  async listProjectIdsWithMembers(): Promise<string[]> {
    const rows = await this.tx
      .current()
      .selectDistinct({ projectId: projectMembers.projectId })
      .from(projectMembers);
    return rows.map((row) => row.projectId);
  }
}
