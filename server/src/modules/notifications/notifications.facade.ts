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
}

export interface SendNotificationResult {
  recipientCount: number;
  notificationIds: string[];
}

export interface NotificationsFacade {
  send(input: SendNotificationInput): Promise<SendNotificationResult>;
}

export const NOTIFICATIONS_FACADE_TOKEN = Symbol("NOTIFICATIONS_FACADE");
