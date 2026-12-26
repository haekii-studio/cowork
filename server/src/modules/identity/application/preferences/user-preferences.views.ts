import type {
  ChatPrefs,
  NotificationPrefs,
  PresenceStatus,
  StatusPreset,
} from "../../domain/preferences/user-preferences";

export interface UserPreferencesView {
  bio: string;
  timezone: string;
  statusPresets: StatusPreset[];
  notificationPrefs: NotificationPrefs;
  chatPrefs: ChatPrefs;
  presenceStatus: PresenceStatus;
  statusMessage: string;
  statusClearLabel: string;
  statusUpdatedAt: string | null;
  updatedAt: string;
}
