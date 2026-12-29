import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { isPublicId, isUuid } from "../../../shared/domain/public-id";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { roles, userRoles, users } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { normalizePermissions } from "../domain/role/permission-key";
import { Role } from "../domain/role/role";
import type { RoleRepository } from "../domain/role/role.repository";

@Injectable()
export class DrizzleRoleRepository implements RoleRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findById(id: string): Promise<Role | null> {
    const trimmed = id.trim();
    if (!trimmed) return null;
    // 외부 12자 public_id를 우선 조회하고, 기존 36자 UUID는 하위호환 경로로 유지합니다.
    const condition = isPublicId(trimmed)
      ? eq(roles.publicId, trimmed)
      : isUuid(trimmed)
        ? eq(roles.id, trimmed)
        : null;
    if (!condition) return null;
    const rows = await this.tx
      .current()
      .select()
      .from(roles)
      .where(and(condition, isNull(roles.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? DrizzleRoleRepository.toDomain(row) : null;
  }

  async findByIds(ids: ReadonlyArray<string>): Promise<Role[]> {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (unique.length === 0) return [];
    const rows = await this.tx
      .current()
      .select()
      .from(roles)
      .where(and(inArray(roles.id, unique), isNull(roles.deletedAt)))
      .orderBy(asc(roles.position), asc(roles.name));
    return rows.map((row) => DrizzleRoleRepository.toDomain(row));
  }

  async findBySlug(slug: string): Promise<Role | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(roles)
      .where(and(eq(roles.slug, slug.trim().toLowerCase()), isNull(roles.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? DrizzleRoleRepository.toDomain(row) : null;
  }

  async listActive(): Promise<Role[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(roles)
      .where(isNull(roles.deletedAt))
      .orderBy(asc(roles.position), asc(roles.name));
    return rows.map((row) => DrizzleRoleRepository.toDomain(row));
  }

  async listMemberIdsByRoleIds(roleIds: ReadonlyArray<string>): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();
    if (roleIds.length === 0) return map;
    const rows = await this.tx
      .current()
      .select({ roleId: userRoles.roleId, userId: userRoles.userId })
      .from(userRoles)
      .where(inArray(userRoles.roleId, [...roleIds]));
    for (const row of rows) {
      const list = map.get(row.roleId) ?? [];
      list.push(row.userId);
      map.set(row.roleId, list);
    }
    return map;
  }

  async listRolesByUserId(userId: string): Promise<Role[]> {
    const rows = await this.tx
      .current()
      .select({ role: roles })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(and(eq(userRoles.userId, userId), isNull(roles.deletedAt)))
      .orderBy(asc(roles.position), asc(roles.name));
    return rows.map((r) => DrizzleRoleRepository.toDomain(r.role));
  }

  async listRolesByUserIds(userIds: ReadonlyArray<string>): Promise<Map<string, Role[]>> {
    const map = new Map<string, Role[]>();
    const unique = Array.from(new Set(userIds.filter(Boolean)));
    if (unique.length === 0) return map;
    const rows = await this.tx
      .current()
      .select({ userId: userRoles.userId, role: roles })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(and(inArray(userRoles.userId, unique), isNull(roles.deletedAt)))
      .orderBy(asc(roles.position), asc(roles.name));
    for (const row of rows) {
      const list = map.get(row.userId) ?? [];
      list.push(DrizzleRoleRepository.toDomain(row.role));
      map.set(row.userId, list);
    }
    return map;
  }

  async replaceMembers(roleId: string, userIds: ReadonlyArray<string>): Promise<void> {
    await this.tx.current().delete(userRoles).where(eq(userRoles.roleId, roleId));
    const unique = Array.from(new Set(userIds.filter(Boolean)));
    if (unique.length === 0) return;
    await this.tx
      .current()
      .insert(userRoles)
      .values(unique.map((userId) => ({ userId, roleId })))
      .onConflictDoNothing();
  }

  async replaceUserRoles(userId: string, roleIds: ReadonlyArray<string>): Promise<void> {
    await this.tx.current().delete(userRoles).where(eq(userRoles.userId, userId));
    const unique = Array.from(new Set(roleIds.filter(Boolean)));
    if (unique.length === 0) return;
    await this.tx
      .current()
      .insert(userRoles)
      .values(unique.map((roleId) => ({ userId, roleId })))
      .onConflictDoNothing();
  }

  async replaceUsersRole(userIds: ReadonlyArray<string>, roleId: string | null): Promise<void> {
    const unique = Array.from(new Set(userIds.filter(Boolean)));
    if (unique.length === 0) return;
    await this.tx.current().delete(userRoles).where(inArray(userRoles.userId, unique));
    if (!roleId) return;
    await this.tx
      .current()
      .insert(userRoles)
      .values(unique.map((userId) => ({ userId, roleId })))
      .onConflictDoNothing();
  }

  async countActiveUsersWithRoleSlug(slug: string): Promise<number> {
    const rows = await this.tx
      .current()
      .select({ count: sql<number>`COUNT(DISTINCT ${users.id})::int` })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .innerJoin(users, eq(users.id, userRoles.userId))
      .where(
        and(
          eq(roles.slug, slug.trim().toLowerCase()),
          eq(roles.isSystem, true),
          isNull(roles.deletedAt),
          eq(users.isActive, true),
          isNull(users.deletedAt),
        ),
      );
    return Number(rows[0]?.count ?? 0);
  }

  async save(role: Role): Promise<void> {
    await this.tx
      .current()
      .insert(roles)
      .values({
        id: role.id,
        publicId: role.publicId,
        slug: role.slug,
        name: role.name,
        description: role.description,
        position: role.position,
        isSystem: role.isSystem,
        permissions: [...role.permissions],
        createdAt: role.createdAt,
        updatedAt: role.updatedAt,
        deletedAt: role.deletedAt,
      })
      .onConflictDoUpdate({
        target: roles.id,
        set: {
          name: role.name,
          description: role.description,
          position: role.position,
          permissions: [...role.permissions],
          updatedAt: role.updatedAt,
          deletedAt: role.deletedAt,
        },
      });
  }

  private static toDomain(row: typeof roles.$inferSelect): Role {
    return Role.reconstitute({
      id: row.id,
      publicId: row.publicId,
      slug: row.slug,
      name: row.name,
      description: row.description,
      position: row.position,
      isSystem: row.isSystem,
      permissions: normalizePermissions(row.permissions ?? []),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      deletedAt: row.deletedAt,
    });
  }
}
