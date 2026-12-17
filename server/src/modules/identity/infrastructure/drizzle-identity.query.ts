import { Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { personalAccessTokens, projects, users } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { PatScope, UserSummary } from "../identity.facade";
import type { IdentityQuery } from "../application/identity.query";
import type { PatView, ProjectView, UserView } from "../application/identity.views";

@Injectable()
export class DrizzleIdentityQuery implements IdentityQuery {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async listUsers(): Promise<UserView[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(users)
      .where(isNull(users.deletedAt))
      .orderBy(asc(users.createdAt));

    return rows.map((row) => ({
      id: row.id,
      email: row.email,
      displayName: row.displayName,
      role: row.role,
      isActive: row.isActive,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async findUserSummariesByIds(ids: ReadonlyArray<string>): Promise<Map<string, UserSummary>> {
    const uniqueIds = [...new Set(ids.filter((id) => id.length > 0))];
    if (uniqueIds.length === 0) {
      return new Map();
    }
    const rows = await this.tx
      .current()
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
      })
      .from(users)
      .where(and(inArray(users.id, uniqueIds), isNull(users.deletedAt)));

    const map = new Map<string, UserSummary>();
    for (const row of rows) {
      map.set(row.id, row);
    }
    return map;
  }

  async listPatsByUser(userId: string): Promise<PatView[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(personalAccessTokens)
      .where(eq(personalAccessTokens.userId, userId))
      .orderBy(desc(personalAccessTokens.createdAt));

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      tokenPrefix: row.tokenPrefix,
      scopes: row.scopes as PatScope[],
      allowedProjectIds: row.allowedProjectIds,
      expiresAt: row.expiresAt?.toISOString() ?? null,
      lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
      revokedAt: row.revokedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async listProjects(options?: { activeOnly?: boolean }): Promise<ProjectView[]> {
    const conditions = [isNull(projects.deletedAt)];
    if (options?.activeOnly) {
      conditions.push(eq(projects.isActive, true));
    }
    const rows = await this.tx
      .current()
      .select()
      .from(projects)
      .where(and(...conditions))
      .orderBy(asc(projects.slug));

    return rows.map(this.toProjectView);
  }

  async findProjectBySlug(slug: string): Promise<ProjectView | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(projects)
      .where(and(eq(projects.slug, slug.trim().toLowerCase()), isNull(projects.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? this.toProjectView(row) : null;
  }

  private toProjectView(row: typeof projects.$inferSelect): ProjectView {
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      repoSlug: row.repoSlug,
      ontologyProductKey: row.ontologyProductKey,
      markerToken: row.markerToken,
      visibility: row.visibility,
      isActive: row.isActive,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
