import type { PresenceStatus, UserPreferences } from "./user-preferences";

export interface UserPresenceSnapshot {
  readonly userId: string;
  readonly presenceStatus: PresenceStatus;
  readonly statusMessage: string;
  readonly statusClearLabel: string;
}

export interface UserPreferencesRepository {
  findByUserId(userId: string): Promise<UserPreferences | null>;
  findPresenceByUserIds(userIds: ReadonlyArray<string>): Promise<Map<string, UserPresenceSnapshot>>;
  save(preferences: UserPreferences): Promise<void>;
}

export const USER_PREFERENCES_REPOSITORY_TOKEN = Symbol("USER_PREFERENCES_REPOSITORY");
