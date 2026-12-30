import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import { emitPresencePreferenceChanged } from "../../../../shared/security/presence-tracker";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { UserPreferences } from "../../domain/preferences/user-preferences";
import {
  USER_PREFERENCES_REPOSITORY_TOKEN,
  type UserPreferencesRepository,
} from "../../domain/preferences/user-preferences.repository";
import type { AuthPrincipal } from "../../identity.facade";
import type { UpdateMyPreferencesRequest } from "./user-preferences.requests";
import type { UserPreferencesView } from "./user-preferences.views";

@Injectable()
export class UserPreferencesService {
  constructor(
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(USER_PREFERENCES_REPOSITORY_TOKEN)
    private readonly repo: UserPreferencesRepository,
  ) {}

  async getMyPreferences(principal: AuthPrincipal): Promise<UserPreferencesView> {
    const now = this.clock.now();
    const existing = await this.tx.inReadTx(() => this.repo.findByUserId(principal.userId));
    return UserPreferencesService.toView(
      existing ?? UserPreferences.createDefault(principal.userId, now),
    );
  }

  async updateMyPreferences(
    principal: AuthPrincipal,
    body: UpdateMyPreferencesRequest,
  ): Promise<UserPreferencesView> {
    const now = this.clock.now();
    const saved = await this.tx.inWriteTx(async () => {
      const current =
        (await this.repo.findByUserId(principal.userId)) ??
        UserPreferences.createDefault(principal.userId, now);
      current.update(body, now);
      await this.repo.save(current);
      return current;
    });
    if (body.presenceStatus !== undefined) {
      emitPresencePreferenceChanged(principal.userId, saved.presenceStatus);
    }
    return UserPreferencesService.toView(saved);
  }

  private static toView(prefs: UserPreferences): UserPreferencesView {
    return {
      bio: prefs.bio,
      timezone: prefs.timezone,
      statusPresets: prefs.statusPresets.map((item) => ({ ...item })),
      notificationPrefs: {
        ...prefs.notificationPrefs,
        keywords: [...prefs.notificationPrefs.keywords],
      },
      chatPrefs: {
        ...prefs.chatPrefs,
        allowedTools: prefs.chatPrefs.allowedTools.map((item) => ({ ...item })),
      },
      presenceStatus: prefs.presenceStatus,
      statusMessage: prefs.statusMessage,
      statusClearLabel: prefs.statusClearLabel,
      statusUpdatedAt: prefs.statusUpdatedAt?.toISOString() ?? null,
      updatedAt: prefs.updatedAt.toISOString(),
    };
  }
}
