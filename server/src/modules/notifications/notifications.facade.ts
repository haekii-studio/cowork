import type { AuthPrincipal } from "../identity";
import type { NotificationListView, NotificationView } from "./application/notification.views";

export type NotificationPriority = "normal" | "approval";

export interface SendNotificationInput {
  userIds?: ReadonlyArray<string>;
  roleIds?: ReadonlyArray<string>;
  teamIds?: ReadonlyArray<string>;
  /** @deprecated roleIds 별칭입니다. */
  groupIds?: ReadonlyArray<string>;
  appSlug: string | null;
  title: string;
  body?: string;
  deepLinkPath?: string | null;
  priority?: NotificationPriority;
  roomId?: string | null;
  roomPublicId?: string | null;
  tag?: string;
}

export interface SendNotificationResult {
  recipientCount: number;
  notificationIds: string[];
}

export interface ChatPushRecipient {
  readonly userId: string;
  readonly notifyMode: "all" | "mentions" | "mute";
}

export interface DispatchChatPushInput {
  readonly recipients: ReadonlyArray<ChatPushRecipient>;
  readonly roomKind: "user_dm" | "bot_dm" | "group";
  readonly bodyText: string;
  readonly title: string;
  readonly body: string;
  readonly deepLinkPath: string;
  readonly roomId: string;
  readonly roomPublicId?: string | null;
  readonly tag: string;
  readonly unreadCountByUser?: ReadonlyMap<string, number>;
}

export interface DispatchChatPushResult {
  readonly attempted: number;
  readonly delivered: number;
  readonly expired: number;
  readonly failed: number;
}

export interface NotificationsFacade {
  send(input: SendNotificationInput): Promise<SendNotificationResult>;
  dispatchChatPush(input: DispatchChatPushInput): Promise<DispatchChatPushResult>;
  listForUser(
    principal: AuthPrincipal,
    query: { unreadOnly?: boolean; limit: number },
  ): Promise<NotificationListView>;
  markRead(principal: AuthPrincipal, id: string): Promise<NotificationView>;
  markAllRead(principal: AuthPrincipal): Promise<{ markedCount: number }>;
}

export const NOTIFICATIONS_FACADE_TOKEN = Symbol("NOTIFICATIONS_FACADE");
