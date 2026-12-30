import { Inject, Injectable } from "@nestjs/common";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { notifications } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { Notification } from "../domain/notification/notification";
import type { NotificationRepository } from "../domain/notification/notification.repository";

@Injectable()
export class DrizzleNotificationRepository implements NotificationRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async saveMany(items: ReadonlyArray<Notification>): Promise<void> {
    if (items.length === 0) return;
    await this.tx.current().insert(notifications).values(
      items.map((item) => ({
        id: item.id,
        userId: item.userId,
        appSlug: item.appSlug,
        title: item.title,
        body: item.body,
        deepLinkPath: item.deepLinkPath,
        readAt: item.readAt,
        createdAt: item.createdAt,
      })),
    );
  }

  async findByIdForUser(id: string, userId: string): Promise<Notification | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(notifications)
      .where(and(eq(notifications.id, id), eq(notifications.userId, userId)))
      .limit(1);
    const row = rows[0];
    return row ? DrizzleNotificationRepository.toDomain(row) : null;
  }

  async listForUser(params: {
    userId: string;
    unreadOnly?: boolean;
    limit: number;
  }): Promise<Notification[]> {
    const condition = params.unreadOnly
      ? and(eq(notifications.userId, params.userId), isNull(notifications.readAt))
      : eq(notifications.userId, params.userId);

    const rows = await this.tx
      .current()
      .select()
      .from(notifications)
      .where(condition)
      .orderBy(desc(notifications.createdAt))
      .limit(params.limit);
    return rows.map((row) => DrizzleNotificationRepository.toDomain(row));
  }

  async countUnreadForUser(userId: string): Promise<number> {
    const rows = await this.tx
      .current()
      .select({ total: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
    return Number(rows[0]?.total ?? 0);
  }

  async markRead(id: string, userId: string, readAt: Date): Promise<boolean> {
    const updated = await this.tx
      .current()
      .update(notifications)
      .set({ readAt })
      .where(
        and(
          eq(notifications.id, id),
          eq(notifications.userId, userId),
          isNull(notifications.readAt),
        ),
      )
      .returning({ id: notifications.id });
    return updated.length > 0;
  }

  async markAllRead(userId: string, readAt: Date): Promise<number> {
    const updated = await this.tx
      .current()
      .update(notifications)
      .set({ readAt })
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)))
      .returning({ id: notifications.id });
    return updated.length;
  }

  private static toDomain(row: typeof notifications.$inferSelect): Notification {
    return Notification.reconstitute({
      id: row.id,
      userId: row.userId,
      appSlug: row.appSlug,
      title: row.title,
      body: row.body,
      deepLinkPath: row.deepLinkPath,
      readAt: row.readAt,
      createdAt: row.createdAt,
    });
  }
}
