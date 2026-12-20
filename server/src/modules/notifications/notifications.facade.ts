export interface SendNotificationInput {
  userIds?: ReadonlyArray<string>;
  groupIds?: ReadonlyArray<string>;
  appSlug: string | null;
  title: string;
  body?: string;
  deepLinkPath?: string | null;
}

export interface SendNotificationResult {
  recipientCount: number;
  notificationIds: string[];
}

export interface NotificationsFacade {
  send(input: SendNotificationInput): Promise<SendNotificationResult>;
}

export const NOTIFICATIONS_FACADE_TOKEN = Symbol("NOTIFICATIONS_FACADE");
