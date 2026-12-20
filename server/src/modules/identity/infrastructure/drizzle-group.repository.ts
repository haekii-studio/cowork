import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { groupMembers, groups } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { Group } from "../domain/group/group";
import type { GroupRepository } from "../domain/group/group.repository";

@Injectable()
export class DrizzleGroupRepository implements GroupRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findById(id: string): Promise<Group | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(groups)
      .where(and(eq(groups.id, id), isNull(groups.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? Group.reconstitute(row) : null;
  }

  async findBySlug(slug: string): Promise<Group | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(groups)
      .where(and(eq(groups.slug, slug.trim().toLowerCase()), isNull(groups.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? Group.reconstitute(row) : null;
  }

  async listActive(): Promise<Group[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(groups)
      .where(isNull(groups.deletedAt))
      .orderBy(asc(groups.name));
    return rows.map((row) => Group.reconstitute(row));
  }

  async listMemberIdsByGroupIds(groupIds: ReadonlyArray<string>): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();
    if (groupIds.length === 0) return map;
    const rows = await this.tx
      .current()
      .select({ groupId: groupMembers.groupId, userId: groupMembers.userId })
      .from(groupMembers)
      .where(inArray(groupMembers.groupId, [...groupIds]));
    for (const row of rows) {
      const list = map.get(row.groupId) ?? [];
      list.push(row.userId);
      map.set(row.groupId, list);
    }
    return map;
  }

  async listGroupIdsByUserId(userId: string): Promise<string[]> {
    const rows = await this.tx
      .current()
      .select({ groupId: groupMembers.groupId })
      .from(groupMembers)
      .innerJoin(groups, eq(groups.id, groupMembers.groupId))
      .where(and(eq(groupMembers.userId, userId), isNull(groups.deletedAt)));
    return rows.map((r) => r.groupId);
  }

  async listGroupSlugsByUserId(userId: string): Promise<string[]> {
    const rows = await this.tx
      .current()
      .select({ slug: groups.slug })
      .from(groupMembers)
      .innerJoin(groups, eq(groups.id, groupMembers.groupId))
      .where(and(eq(groupMembers.userId, userId), isNull(groups.deletedAt)))
      .orderBy(asc(groups.slug));
    return rows.map((r) => r.slug);
  }

  async replaceMembers(groupId: string, userIds: ReadonlyArray<string>): Promise<void> {
    await this.tx.current().delete(groupMembers).where(eq(groupMembers.groupId, groupId));
    const unique = Array.from(new Set(userIds));
    if (unique.length === 0) return;
    await this.tx
      .current()
      .insert(groupMembers)
      .values(unique.map((userId) => ({ groupId, userId })))
      .onConflictDoNothing();
  }

  async save(group: Group): Promise<void> {
    await this.tx
      .current()
      .insert(groups)
      .values({
        id: group.id,
        slug: group.slug,
        name: group.name,
        description: group.description,
        createdAt: group.createdAt,
        updatedAt: group.updatedAt,
        deletedAt: group.deletedAt,
      })
      .onConflictDoUpdate({
        target: groups.id,
        set: {
          name: group.name,
          description: group.description,
          updatedAt: group.updatedAt,
          deletedAt: group.deletedAt,
        },
      });
  }
}
