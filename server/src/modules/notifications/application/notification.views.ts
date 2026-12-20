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
