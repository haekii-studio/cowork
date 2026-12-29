import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { isPublicId, isUuid } from "../../../shared/domain/public-id";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { teamMembers, teams } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { Team } from "../domain/team/team";
import type { TeamMembershipRow, TeamRepository } from "../domain/team/team.repository";

@Injectable()
export class DrizzleTeamRepository implements TeamRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findById(id: string): Promise<Team | null> {
    const trimmed = id.trim();
    if (!trimmed) return null;
    // 외부 12자 public_id를 우선 조회하고, 기존 36자 UUID는 하위호환 경로로 유지합니다.
    const condition = isPublicId(trimmed)
      ? eq(teams.publicId, trimmed)
      : isUuid(trimmed)
        ? eq(teams.id, trimmed)
        : null;
    if (!condition) return null;
    const rows = await this.tx
      .current()
      .select()
      .from(teams)
      .where(and(condition, isNull(teams.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? Team.reconstitute(row) : null;
  }

  async findBySlug(slug: string): Promise<Team | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(teams)
      .where(and(eq(teams.slug, slug.trim().toLowerCase()), isNull(teams.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? Team.reconstitute(row) : null;
  }

  async listActive(): Promise<Team[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(teams)
      .where(isNull(teams.deletedAt))
      .orderBy(asc(teams.position), asc(teams.name));
    return rows.map((row) => Team.reconstitute(row));
  }

  async listMembersByTeamIds(
    teamIds: ReadonlyArray<string>,
  ): Promise<Map<string, TeamMembershipRow[]>> {
    const map = new Map<string, TeamMembershipRow[]>();
    if (teamIds.length === 0) return map;
    const rows = await this.tx
      .current()
      .select({
        teamId: teamMembers.teamId,
        userId: teamMembers.userId,
        isPrimary: teamMembers.isPrimary,
      })
      .from(teamMembers)
      .where(inArray(teamMembers.teamId, [...teamIds]));
    for (const row of rows) {
      const list = map.get(row.teamId) ?? [];
      list.push(row);
      map.set(row.teamId, list);
    }
    return map;
  }

  async listMembershipsByUserIds(
    userIds: ReadonlyArray<string>,
  ): Promise<Map<string, TeamMembershipRow[]>> {
    const map = new Map<string, TeamMembershipRow[]>();
    const unique = Array.from(new Set(userIds.filter(Boolean)));
    if (unique.length === 0) return map;
    const rows = await this.tx
      .current()
      .select({
        teamId: teamMembers.teamId,
        userId: teamMembers.userId,
        isPrimary: teamMembers.isPrimary,
      })
      .from(teamMembers)
      .innerJoin(teams, eq(teams.id, teamMembers.teamId))
      .where(and(inArray(teamMembers.userId, unique), isNull(teams.deletedAt)));
    for (const row of rows) {
      const list = map.get(row.userId) ?? [];
      list.push(row);
      map.set(row.userId, list);
    }
    return map;
  }

  async listMembershipsByUserId(userId: string): Promise<TeamMembershipRow[]> {
    const map = await this.listMembershipsByUserIds([userId]);
    return map.get(userId) ?? [];
  }

  async replaceMembers(
    teamId: string,
    members: ReadonlyArray<{ userId: string; isPrimary: boolean }>,
  ): Promise<void> {
    const dedup = new Map<string, boolean>();
    for (const m of members) {
      if (!m.userId) continue;
      dedup.set(m.userId, m.isPrimary || Boolean(dedup.get(m.userId)));
    }
    // 대표 소속(is_primary) 부분 유니크 충돌을 피하기 위해 먼저 새 대표 지정자의 기존 대표 플래그를 해제합니다.
    const primaryUserIds = Array.from(dedup.entries())
      .filter(([, isPrimary]) => isPrimary)
      .map(([userId]) => userId);
    if (primaryUserIds.length > 0) {
      await this.tx
        .current()
        .update(teamMembers)
        .set({ isPrimary: false })
        .where(and(inArray(teamMembers.userId, primaryUserIds), eq(teamMembers.isPrimary, true)));
    }

    await this.tx.current().delete(teamMembers).where(eq(teamMembers.teamId, teamId));
    if (dedup.size === 0) return;

    await this.tx
      .current()
      .insert(teamMembers)
      .values(
        Array.from(dedup.entries()).map(([userId, isPrimary]) => ({
          teamId,
          userId,
          isPrimary,
        })),
      );
  }

  async addMemberIfMissing(teamId: string, userId: string, isPrimary: boolean): Promise<void> {
    if (!userId) return;
    const existing = await this.tx
      .current()
      .select({ teamId: teamMembers.teamId })
      .from(teamMembers)
      .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)))
      .limit(1);
    if (existing.length > 0) return;

    // 부분 유니크 인덱스(uq_team_members_primary_user)가 삭제된 팀 잔존 행과 충돌하지 않도록 먼저 해제합니다.
    if (isPrimary) {
      await this.tx
        .current()
        .update(teamMembers)
        .set({ isPrimary: false })
        .where(and(eq(teamMembers.userId, userId), eq(teamMembers.isPrimary, true)));
    }

    await this.tx
      .current()
      .insert(teamMembers)
      .values({ teamId, userId, isPrimary })
      .onConflictDoNothing();
  }

  async replaceUserTeams(
    userId: string,
    teamIds: ReadonlyArray<string>,
    primaryTeamId: string | null,
  ): Promise<void> {
    await this.tx.current().delete(teamMembers).where(eq(teamMembers.userId, userId));
    const unique = Array.from(new Set(teamIds.filter(Boolean)));
    if (unique.length === 0) return;
    const effectivePrimary =
      primaryTeamId && unique.includes(primaryTeamId) ? primaryTeamId : unique[0]!;
    await this.tx
      .current()
      .insert(teamMembers)
      .values(
        unique.map((teamId) => ({
          teamId,
          userId,
          isPrimary: teamId === effectivePrimary,
        })),
      );
  }

  async reparentChildren(deletedTeamId: string, nextParentId: string | null, now: Date): Promise<void> {
    await this.tx
      .current()
      .update(teams)
      .set({ parentId: nextParentId, updatedAt: now })
      .where(and(eq(teams.parentId, deletedTeamId), isNull(teams.deletedAt)));
  }

  async save(team: Team): Promise<void> {
    await this.tx
      .current()
      .insert(teams)
      .values({
        id: team.id,
        publicId: team.publicId,
        slug: team.slug,
        name: team.name,
        description: team.description,
        colorHex: team.colorHex,
        icon: team.icon,
        parentId: team.parentId,
        leadUserId: team.leadUserId,
        position: team.position,
        createdAt: team.createdAt,
        updatedAt: team.updatedAt,
        deletedAt: team.deletedAt,
      })
      .onConflictDoUpdate({
        target: teams.id,
        set: {
          name: team.name,
          description: team.description,
          colorHex: team.colorHex,
          icon: team.icon,
          parentId: team.parentId,
          leadUserId: team.leadUserId,
          position: team.position,
          updatedAt: team.updatedAt,
          deletedAt: team.deletedAt,
        },
      });
  }
}
