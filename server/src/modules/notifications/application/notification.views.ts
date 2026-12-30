import type { PushProvider, PushSubscriptionStatus } from "../domain/push/push-subscription";

export interface NotificationView {
  id: string;
  appSlug: string | null;
  title: string;
  body: string;
  deepLinkPath: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationListView {
  unreadCount: number;
  items: NotificationView[];
}

export interface SendNotificationView {
  recipientCount: number;
  notificationIds: string[];
}

export interface PushConfigView {
  enabled: boolean;
  vapidPublicKey: string | null;
}

export interface PushSubscriptionView {
  id: string;
  provider: PushProvider;
  endpoint: string;
  deviceLabel: string;
  status: PushSubscriptionStatus;
  failureCount: number;
  lastError: string | null;
  lastSeenAt: string;
  lastPushedAt: string | null;
  createdAt: string;
}

export interface PushSubscriptionListView {
  items: PushSubscriptionView[];
}

export interface RevokePushSubscriptionView {
  revoked: boolean;
}

export interface PushTestResultView {
  attempted: number;
  delivered: number;
  expired: number;
  failed: number;
}
