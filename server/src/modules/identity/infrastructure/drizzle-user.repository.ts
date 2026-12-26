import { Inject, Injectable } from "@nestjs/common";
import { and, count, eq, isNull, sql } from "drizzle-orm";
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
    const rows = await this.tx
      .current()
      .select()
      .from(users)
      .where(and(eq(users.id, id), isNull(users.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? User.reconstitute(row) : null;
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
        email: user.email,
        displayName: user.displayName,
        title: user.title,
        phone: user.phone,
        birthDate: user.birthDate,
        note: user.note,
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
