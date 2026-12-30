import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq, inArray } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { pushSubscriptions } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { PushSubscription } from "../domain/push/push-subscription";
import type { PushSubscriptionRepository } from "../domain/push/push-subscription.repository";

@Injectable()
export class DrizzlePushSubscriptionRepository implements PushSubscriptionRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findByIdForUser(id: string, userId: string): Promise<PushSubscription | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(pushSubscriptions)
      .where(and(eq(pushSubscriptions.id, id), eq(pushSubscriptions.userId, userId)))
      .limit(1);
    const row = rows[0];
    return row ? DrizzlePushSubscriptionRepository.toDomain(row) : null;
  }

  async findByEndpoint(endpoint: string): Promise<PushSubscription | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, endpoint))
      .limit(1);
    const row = rows[0];
    return row ? DrizzlePushSubscriptionRepository.toDomain(row) : null;
  }

  async listByUser(userId: string): Promise<PushSubscription[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId))
      .orderBy(desc(pushSubscriptions.updatedAt));
    return rows.map((row) => DrizzlePushSubscriptionRepository.toDomain(row));
  }

  async listActiveByUserIds(userIds: ReadonlyArray<string>): Promise<PushSubscription[]> {
    const unique = Array.from(new Set(userIds.filter(Boolean)));
    if (unique.length === 0) return [];
    const rows = await this.tx
      .current()
      .select()
      .from(pushSubscriptions)
      .where(and(inArray(pushSubscriptions.userId, unique), eq(pushSubscriptions.status, "active")));
    return rows.map((row) => DrizzlePushSubscriptionRepository.toDomain(row));
  }

  async save(subscription: PushSubscription): Promise<void> {
    await this.tx
      .current()
      .insert(pushSubscriptions)
      .values({
        id: subscription.id,
        userId: subscription.userId,
        sessionId: subscription.sessionId,
        provider: subscription.provider,
        endpoint: subscription.endpoint,
        p256dh: subscription.p256dh,
        auth: subscription.auth,
        deviceLabel: subscription.deviceLabel,
        status: subscription.status,
        failureCount: subscription.failureCount,
        lastError: subscription.lastError,
        lastSeenAt: subscription.lastSeenAt,
        lastPushedAt: subscription.lastPushedAt,
        createdAt: subscription.createdAt,
        updatedAt: subscription.updatedAt,
      })
      .onConflictDoUpdate({
        target: pushSubscriptions.id,
        set: {
          userId: subscription.userId,
          sessionId: subscription.sessionId,
          provider: subscription.provider,
          endpoint: subscription.endpoint,
          p256dh: subscription.p256dh,
          auth: subscription.auth,
          deviceLabel: subscription.deviceLabel,
          status: subscription.status,
          failureCount: subscription.failureCount,
          lastError: subscription.lastError,
          lastSeenAt: subscription.lastSeenAt,
          lastPushedAt: subscription.lastPushedAt,
          updatedAt: subscription.updatedAt,
        },
      });
  }

  async upsertByEndpoint(subscription: PushSubscription): Promise<PushSubscription> {
    // 다중 탭·포커스 재동기화가 동일 endpoint로 동시에 PUT해도 UNIQUE 제약 충돌 없이 단일 행으로 수렴시킵니다.
    const rows = await this.tx
      .current()
      .insert(pushSubscriptions)
      .values({
        id: subscription.id,
        userId: subscription.userId,
        sessionId: subscription.sessionId,
        provider: subscription.provider,
        endpoint: subscription.endpoint,
        p256dh: subscription.p256dh,
        auth: subscription.auth,
        deviceLabel: subscription.deviceLabel,
        status: "active",
        failureCount: 0,
        lastError: null,
        lastSeenAt: subscription.lastSeenAt,
        lastPushedAt: subscription.lastPushedAt,
        createdAt: subscription.createdAt,
        updatedAt: subscription.updatedAt,
      })
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: {
          userId: subscription.userId,
          sessionId: subscription.sessionId,
          provider: subscription.provider,
          p256dh: subscription.p256dh,
          auth: subscription.auth,
          deviceLabel: subscription.deviceLabel,
          status: "active",
          failureCount: 0,
          lastError: null,
          lastSeenAt: subscription.lastSeenAt,
          updatedAt: subscription.updatedAt,
        },
      })
      .returning();
    const row = rows[0];
    return row ? DrizzlePushSubscriptionRepository.toDomain(row) : subscription;
  }

  async revokeBySession(userId: string, sessionId: string | null, now: Date): Promise<number> {
    const condition = sessionId
      ? and(
          eq(pushSubscriptions.userId, userId),
          eq(pushSubscriptions.sessionId, sessionId),
          eq(pushSubscriptions.status, "active"),
        )
      : and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.status, "active"));

    const updated = await this.tx
      .current()
      .update(pushSubscriptions)
      .set({
        status: "revoked",
        updatedAt: now,
      })
      .where(condition)
      .returning({ id: pushSubscriptions.id });
    return updated.length;
  }

  private static toDomain(row: typeof pushSubscriptions.$inferSelect): PushSubscription {
    return PushSubscription.reconstitute({
      id: row.id,
      userId: row.userId,
      sessionId: row.sessionId,
      provider: row.provider,
      endpoint: row.endpoint,
      p256dh: row.p256dh,
      auth: row.auth,
      deviceLabel: row.deviceLabel,
      status: row.status,
      failureCount: row.failureCount,
      lastError: row.lastError,
      lastSeenAt: row.lastSeenAt,
      lastPushedAt: row.lastPushedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
