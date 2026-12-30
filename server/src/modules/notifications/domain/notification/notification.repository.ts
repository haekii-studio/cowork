import type { Notification } from "./notification";

export interface NotificationRepository {
  saveMany(items: ReadonlyArray<Notification>): Promise<void>;
  findByIdForUser(id: string, userId: string): Promise<Notification | null>;
  listForUser(params: {
    userId: string;
    unreadOnly?: boolean;
    limit: number;
  }): Promise<Notification[]>;
  countUnreadForUser(userId: string): Promise<number>;
  markRead(id: string, userId: string, readAt: Date): Promise<boolean>;
  markAllRead(userId: string, readAt: Date): Promise<number>;
}

export const NOTIFICATION_REPOSITORY_TOKEN = Symbol("NOTIFICATION_REPOSITORY");
