import { Inject, Injectable } from "@nestjs/common";
import { eq, inArray } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { userPreferences } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { UserPreferences } from "../domain/preferences/user-preferences";
import type {
  UserPreferencesRepository,
  UserPresenceSnapshot,
} from "../domain/preferences/user-preferences.repository";

@Injectable()
export class DrizzleUserPreferencesRepository implements UserPreferencesRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findByUserId(userId: string): Promise<UserPreferences | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId))
      .limit(1);
    const row = rows[0];
    return row ? DrizzleUserPreferencesRepository.toDomain(row) : null;
  }

  async findPresenceByUserIds(
    userIds: ReadonlyArray<string>,
  ): Promise<Map<string, UserPresenceSnapshot>> {
    const map = new Map<string, UserPresenceSnapshot>();
    const unique = Array.from(new Set(userIds.filter(Boolean)));
    if (unique.length === 0) return map;

    const rows = await this.tx
      .current()
      .select({
        userId: userPreferences.userId,
        presenceStatus: userPreferences.presenceStatus,
        statusMessage: userPreferences.statusMessage,
        statusClearLabel: userPreferences.statusClearLabel,
      })
      .from(userPreferences)
      .where(inArray(userPreferences.userId, unique));

    for (const row of rows) {
      map.set(row.userId, row);
    }
    return map;
  }

  async save(prefs: UserPreferences): Promise<void> {
    await this.tx
      .current()
      .insert(userPreferences)
      .values({
        userId: prefs.userId,
        bio: prefs.bio,
        timezone: prefs.timezone,
        statusPresetsJson: prefs.statusPresets.map((item) => ({ ...item })),
        notificationPrefsJson: {
          ...prefs.notificationPrefs,
          keywords: [...prefs.notificationPrefs.keywords],
        },
        chatPrefsJson: {
          ...prefs.chatPrefs,
          allowedTools: prefs.chatPrefs.allowedTools.map((item) => ({ ...item })),
        },
        presenceStatus: prefs.presenceStatus,
        statusMessage: prefs.statusMessage,
        statusClearLabel: prefs.statusClearLabel,
        statusUpdatedAt: prefs.statusUpdatedAt,
        updatedAt: prefs.updatedAt,
      })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: {
          bio: prefs.bio,
          timezone: prefs.timezone,
          statusPresetsJson: prefs.statusPresets.map((item) => ({ ...item })),
          notificationPrefsJson: {
            ...prefs.notificationPrefs,
            keywords: [...prefs.notificationPrefs.keywords],
          },
          chatPrefsJson: {
            ...prefs.chatPrefs,
            allowedTools: prefs.chatPrefs.allowedTools.map((item) => ({ ...item })),
          },
          presenceStatus: prefs.presenceStatus,
          statusMessage: prefs.statusMessage,
          statusClearLabel: prefs.statusClearLabel,
          statusUpdatedAt: prefs.statusUpdatedAt,
          updatedAt: prefs.updatedAt,
        },
      });
  }

  private static toDomain(row: typeof userPreferences.$inferSelect): UserPreferences {
    return UserPreferences.reconstitute({
      userId: row.userId,
      bio: row.bio,
      timezone: row.timezone,
      statusPresets: row.statusPresetsJson,
      notificationPrefs: {
        ...UserPreferences.DEFAULT_NOTIFICATION_PREFS,
        ...row.notificationPrefsJson,
        mobilePushDelaySeconds: UserPreferences.normalizeMobilePushDelay(
          row.notificationPrefsJson?.mobilePushDelaySeconds,
        ),
        keywords: Array.isArray(row.notificationPrefsJson?.keywords)
          ? [...row.notificationPrefsJson.keywords]
          : [...UserPreferences.DEFAULT_NOTIFICATION_PREFS.keywords],
      },
      chatPrefs: row.chatPrefsJson,
      presenceStatus: row.presenceStatus,
      statusMessage: row.statusMessage,
      statusClearLabel: row.statusClearLabel,
      statusUpdatedAt: row.statusUpdatedAt,
      updatedAt: row.updatedAt,
    });
  }
}
