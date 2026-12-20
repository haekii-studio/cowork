import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { userSessions } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { DeviceType } from "../domain/session/device-agent.policy";
import {
  UserSession,
  type SessionRevokeReason,
} from "../domain/session/user-session";
import type { UserSessionRepository } from "../domain/session/user-session.repository";

@Injectable()
export class DrizzleUserSessionRepository implements UserSessionRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findById(id: string): Promise<UserSession | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(userSessions)
      .where(eq(userSessions.id, id))
      .limit(1);
    return rows[0] ? DrizzleUserSessionRepository.toDomain(rows[0]) : null;
  }

  async listActiveByUserId(userId: string, now: Date): Promise<UserSession[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(userSessions)
      .where(
        and(
          eq(userSessions.userId, userId),
          isNull(userSessions.revokedAt),
          gt(userSessions.expiresAt, now),
        ),
      )
      .orderBy(desc(userSessions.lastSeenAt));
    return rows.map((row) => DrizzleUserSessionRepository.toDomain(row));
  }

  async findActiveByUserAndDevice(
    userId: string,
    deviceId: string,
    now: Date,
  ): Promise<UserSession | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(userSessions)
      .where(
        and(
          eq(userSessions.userId, userId),
          eq(userSessions.deviceId, deviceId),
          isNull(userSessions.revokedAt),
          gt(userSessions.expiresAt, now),
        ),
      )
      .orderBy(desc(userSessions.lastSeenAt))
      .limit(1);
    return rows[0] ? DrizzleUserSessionRepository.toDomain(rows[0]) : null;
  }

  async countActiveByUserIds(
    userIds: ReadonlyArray<string>,
    now: Date,
  ): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    if (userIds.length === 0) return result;
    const rows = await this.tx
      .current()
      .select({
        userId: userSessions.userId,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(userSessions)
      .where(
        and(
          inArray(userSessions.userId, [...userIds]),
          isNull(userSessions.revokedAt),
          gt(userSessions.expiresAt, now),
        ),
      )
      .groupBy(userSessions.userId);
    for (const row of rows) {
      result.set(row.userId, Number(row.count));
    }
    return result;
  }

  async save(session: UserSession): Promise<void> {
    await this.tx
      .current()
      .insert(userSessions)
      .values({
        id: session.id,
        userId: session.userId,
        deviceId: session.deviceId,
        deviceName: session.deviceName,
        deviceType: session.deviceType,
        os: session.os,
        browser: session.browser,
        userAgent: session.userAgent,
        ipAddress: session.ipAddress,
        createdAt: session.createdAt,
        lastSeenAt: session.lastSeenAt,
        expiresAt: session.expiresAt,
        revokedAt: session.revokedAt,
        revokeReason: session.revokeReason,
      })
      .onConflictDoUpdate({
        target: userSessions.id,
        set: {
          deviceName: session.deviceName,
          ipAddress: session.ipAddress,
          lastSeenAt: session.lastSeenAt,
          revokedAt: session.revokedAt,
          revokeReason: session.revokeReason,
        },
      });
  }

  async touchLastSeen(sessionId: string, ipAddress: string | null, now: Date): Promise<void> {
    await this.tx
      .current()
      .update(userSessions)
      .set({
        lastSeenAt: now,
        ...(ipAddress ? { ipAddress } : {}),
      })
      .where(and(eq(userSessions.id, sessionId), isNull(userSessions.revokedAt)));
  }

  async revokeAllByUserId(
    userId: string,
    reason: SessionRevokeReason,
    now: Date,
    exceptSessionId?: string,
  ): Promise<string[]> {
    const conditions = [
      eq(userSessions.userId, userId),
      isNull(userSessions.revokedAt),
    ];
    if (exceptSessionId) {
      conditions.push(ne(userSessions.id, exceptSessionId));
    }
    const updated = await this.tx
      .current()
      .update(userSessions)
      .set({
        revokedAt: now,
        revokeReason: reason,
      })
      .where(and(...conditions))
      .returning({ id: userSessions.id });
    return updated.map((r) => r.id);
  }

  private static toDomain(row: typeof userSessions.$inferSelect): UserSession {
    return UserSession.reconstitute({
      id: row.id,
      userId: row.userId,
      deviceId: row.deviceId,
      deviceName: row.deviceName,
      deviceType: row.deviceType as DeviceType,
      os: row.os,
      browser: row.browser,
      userAgent: row.userAgent,
      ipAddress: row.ipAddress,
      createdAt: row.createdAt,
      lastSeenAt: row.lastSeenAt,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
      revokeReason: (row.revokeReason as SessionRevokeReason | null) ?? null,
    });
  }
}
