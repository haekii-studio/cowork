import { Inject, Injectable } from "@nestjs/common";
import { and, count, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { isPublicId, isUuid } from "../../../shared/domain/public-id";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { users } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { User } from "../domain/user/user";
import type { UserRepository } from "../domain/user/user.repository";

@Injectable()
export class DrizzleUserRepository implements UserRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async countActive(): Promise<number> {
    const rows = await this.tx
      .current()
      .select({ total: count() })
      .from(users)
      .where(isNull(users.deletedAt));
    return rows[0]?.total ?? 0;
  }

  async findById(id: string): Promise<User | null> {
    const trimmed = id.trim();
    if (!trimmed) return null;
    // 외부 12자 public_id를 우선 조회하고, 기존 36자 UUID는 하위호환 경로로 유지합니다.
    const condition = isPublicId(trimmed)
      ? eq(users.publicId, trimmed)
      : isUuid(trimmed)
        ? eq(users.id, trimmed)
        : null;
    if (!condition) return null;
    const rows = await this.tx
      .current()
      .select()
      .from(users)
      .where(and(condition, isNull(users.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? User.reconstitute(row) : null;
  }

  async findByIds(ids: ReadonlyArray<string>): Promise<User[]> {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (unique.length === 0) return [];
    const rows = await this.tx
      .current()
      .select()
      .from(users)
      .where(and(inArray(users.id, unique), isNull(users.deletedAt)));
    return rows.map((row) => User.reconstitute(row));
  }

  async updatePrimaryRoleByIds(
    ids: ReadonlyArray<string>,
    role: User["role"],
    now: Date,
  ): Promise<void> {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (unique.length === 0) return;
    await this.tx
      .current()
      .update(users)
      .set({ role, updatedAt: now })
      .where(and(inArray(users.id, unique), isNull(users.deletedAt), ne(users.role, role)));
  }

  async findByEmail(email: string): Promise<User | null> {
    const normalized = email.trim().toLowerCase();
    const rows = await this.tx
      .current()
      .select()
      .from(users)
      .where(and(sql`lower(${users.email}) = ${normalized}`, isNull(users.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? User.reconstitute(row) : null;
  }

  async save(user: User): Promise<void> {
    await this.tx
      .current()
      .insert(users)
      .values({
        id: user.id,
        publicId: user.publicId,
        email: user.email,
        displayName: user.displayName,
        title: user.title,
        phone: user.phone,
        birthDate: user.birthDate,
        note: user.note,
        avatarMember: user.avatarMember,
        avatarStyle: user.avatarStyle,
        avatarBgColor: user.avatarBgColor,
        avatarUrl: user.avatarUrl,
        avatarDominantColor: user.avatarDominantColor,
        passwordHash: user.passwordHash,
        role: user.role,
        isActive: user.isActive,
        monthlyTokenLimit: user.monthlyTokenLimit,
        quotaEnforceHardBlock: user.quotaEnforceHardBlock,
        quotaWarn80Month: user.quotaWarn80Month,
        quotaWarn100Month: user.quotaWarn100Month,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
        deletedAt: user.deletedAt,
      })
      .onConflictDoUpdate({
        target: users.id,
        set: {
          email: user.email,
          displayName: user.displayName,
          title: user.title,
          phone: user.phone,
          birthDate: user.birthDate,
          note: user.note,
          avatarMember: user.avatarMember,
          avatarStyle: user.avatarStyle,
          avatarBgColor: user.avatarBgColor,
          avatarUrl: user.avatarUrl,
          avatarDominantColor: user.avatarDominantColor,
          passwordHash: user.passwordHash,
          role: user.role,
          isActive: user.isActive,
          monthlyTokenLimit: user.monthlyTokenLimit,
          quotaEnforceHardBlock: user.quotaEnforceHardBlock,
          quotaWarn80Month: user.quotaWarn80Month,
          quotaWarn100Month: user.quotaWarn100Month,
          updatedAt: user.updatedAt,
          deletedAt: user.deletedAt,
        },
      });
  }
}
