import type { EntityData } from "../../../../shared/domain/entity-data";

export class UserPreferences {
  static readonly DEFAULT_TIMEZONE = "Asia/Seoul (UTC+9)";
  static readonly DEFAULT_STATUS_PRESETS: ReadonlyArray<StatusPreset> = [
    { id: "focus", label: "집중 작업 중", clearLabel: "2시간" },
    { id: "meeting", label: "회의 중", clearLabel: "1시간" },
    { id: "lunch", label: "점심 식사", clearLabel: "1시간" },
    { id: "vacation", label: "휴가 중", clearLabel: "직접 해제" },
  ];
  static readonly DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
    globalLevel: "mentions",
    dndEnabled: true,
    dndStart: "19:00",
    dndEnd: "09:00",
    dndWeekends: true,
    pushEnabled: true,
    emailDigestEnabled: true,
    approvalPriorityEnabled: true,
    soundEnabled: false,
    keywords: ["장애", "배포", "긴급"],
    mobilePushDelaySeconds: 15,
  };
  static readonly DEFAULT_CHAT_PREFS: ChatPrefs = {
    sendKey: "enter",
    density: "comfortable",
    clockFormat: "24h",
    linkPreviews: true,
    codeWrap: true,
    expandThinking: false,
    showToolPayload: true,
    showModelMeta: true,
    allowedTools: [],
  };

  readonly userId!: string;
  readonly bio!: string;
  readonly timezone!: string;
  readonly statusPresets!: ReadonlyArray<StatusPreset>;
  readonly notificationPrefs!: NotificationPrefs;
  readonly chatPrefs!: ChatPrefs;
  readonly presenceStatus!: PresenceStatus;
  readonly statusMessage!: string;
  readonly statusClearLabel!: string;
  readonly statusUpdatedAt!: Date | null;
  readonly updatedAt!: Date;

  private constructor(data: EntityData<UserPreferences>) {
    Object.assign(this, data);
  }

  static createDefault(userId: string, now: Date): UserPreferences {
    return new UserPreferences({
      userId,
      bio: "",
      timezone: UserPreferences.DEFAULT_TIMEZONE,
      statusPresets: UserPreferences.DEFAULT_STATUS_PRESETS.map((item) => ({ ...item })),
      notificationPrefs: {
        ...UserPreferences.DEFAULT_NOTIFICATION_PREFS,
        keywords: [...UserPreferences.DEFAULT_NOTIFICATION_PREFS.keywords],
      },
      chatPrefs: {
        ...UserPreferences.DEFAULT_CHAT_PREFS,
        allowedTools: [],
      },
      presenceStatus: "online",
      statusMessage: "",
      statusClearLabel: "지우지 않음",
      statusUpdatedAt: null,
      updatedAt: now,
    });
  }

  static reconstitute(row: EntityData<UserPreferences>): UserPreferences {
    return new UserPreferences({
      ...row,
      bio: row.bio ?? "",
      timezone: row.timezone || UserPreferences.DEFAULT_TIMEZONE,
      statusPresets: Array.isArray(row.statusPresets)
        ? row.statusPresets.map((item) => ({ ...item }))
        : UserPreferences.DEFAULT_STATUS_PRESETS.map((item) => ({ ...item })),
      notificationPrefs: {
        ...UserPreferences.DEFAULT_NOTIFICATION_PREFS,
        ...(row.notificationPrefs ?? {}),
        mobilePushDelaySeconds: UserPreferences.normalizeMobilePushDelay(
          row.notificationPrefs?.mobilePushDelaySeconds,
        ),
        keywords: Array.isArray(row.notificationPrefs?.keywords)
          ? [...row.notificationPrefs.keywords]
          : [...UserPreferences.DEFAULT_NOTIFICATION_PREFS.keywords],
      },
      chatPrefs: {
        ...UserPreferences.DEFAULT_CHAT_PREFS,
        ...(row.chatPrefs ?? {}),
        allowedTools: Array.isArray(row.chatPrefs?.allowedTools)
          ? row.chatPrefs.allowedTools.map((item) => ({ ...item }))
          : [],
      },
      presenceStatus: row.presenceStatus ?? "online",
      statusMessage: row.statusMessage ?? "",
      statusClearLabel: row.statusClearLabel || "지우지 않음",
      statusUpdatedAt: row.statusUpdatedAt ?? null,
    });
  }

  update(patch: UserPreferencesPatch, now: Date): void {
    const statusTouched =
      patch.presenceStatus !== undefined ||
      patch.statusMessage !== undefined ||
      patch.statusClearLabel !== undefined;

    this.assign({
      bio: patch.bio !== undefined ? patch.bio.trim().slice(0, 300) : this.bio,
      timezone:
        patch.timezone !== undefined
          ? patch.timezone.trim().slice(0, 64) || UserPreferences.DEFAULT_TIMEZONE
          : this.timezone,
      statusPresets:
        patch.statusPresets !== undefined
          ? patch.statusPresets.slice(0, 12).map((item) => ({
              id: item.id.trim().slice(0, 64),
              label: item.label.trim().slice(0, 40),
              clearLabel: item.clearLabel.trim().slice(0, 24) || "직접 해제",
            }))
          : this.statusPresets,
      notificationPrefs:
        patch.notificationPrefs !== undefined
          ? {
              ...this.notificationPrefs,
              ...patch.notificationPrefs,
              mobilePushDelaySeconds:
                patch.notificationPrefs.mobilePushDelaySeconds !== undefined
                  ? UserPreferences.normalizeMobilePushDelay(
                      patch.notificationPrefs.mobilePushDelaySeconds,
                    )
                  : this.notificationPrefs.mobilePushDelaySeconds,
              keywords:
                patch.notificationPrefs.keywords !== undefined
                  ? Array.from(
                      new Set(
                        patch.notificationPrefs.keywords
                          .map((k) => k.trim())
                          .filter((k) => k.length > 0 && k.length <= 32),
                      ),
                    ).slice(0, 30)
                  : [...this.notificationPrefs.keywords],
            }
          : this.notificationPrefs,
      chatPrefs:
        patch.chatPrefs !== undefined
          ? {
              ...this.chatPrefs,
              ...patch.chatPrefs,
              allowedTools:
                patch.chatPrefs.allowedTools !== undefined
                  ? patch.chatPrefs.allowedTools.slice(0, 100).map((item) => ({
                      id: item.id.trim().slice(0, 64),
                      toolName: item.toolName.trim().slice(0, 80),
                      scopeLabel: item.scopeLabel.trim().slice(0, 80),
                      grantedDate: item.grantedDate.trim().slice(0, 32),
                    }))
                  : [...this.chatPrefs.allowedTools],
            }
          : this.chatPrefs,
      presenceStatus: patch.presenceStatus ?? this.presenceStatus,
      statusMessage:
        patch.statusMessage !== undefined
          ? patch.statusMessage.trim().slice(0, 120)
          : this.statusMessage,
      statusClearLabel:
        patch.statusClearLabel !== undefined
          ? patch.statusClearLabel.trim().slice(0, 32) || "지우지 않음"
          : this.statusClearLabel,
      statusUpdatedAt: statusTouched ? now : this.statusUpdatedAt,
      updatedAt: now,
    });
  }

  static normalizeMobilePushDelay(value: unknown): MobilePushDelaySeconds {
    if (value === 0 || value === 15 || value === 30 || value === 60) {
      return value;
    }
    return UserPreferences.DEFAULT_NOTIFICATION_PREFS.mobilePushDelaySeconds;
  }

  private assign(patch: Partial<EntityData<UserPreferences>>): void {
    Object.assign(this, patch);
  }
}

export type PresenceStatus = "online" | "away" | "dnd" | "offline";
export type GlobalNotifyLevel = "all" | "mentions" | "off";
export type MobilePushDelaySeconds = 0 | 15 | 30 | 60;
export type ComposerSendKey = "enter" | "ctrl_enter";
export type TimelineDensity = "comfortable" | "compact";
export type ClockFormat = "24h" | "12h";

export interface StatusPreset {
  id: string;
  label: string;
  clearLabel: string;
}

export interface AllowedToolGrant {
  id: string;
  toolName: string;
  scopeLabel: string;
  grantedDate: string;
}

export interface NotificationPrefs {
  globalLevel: GlobalNotifyLevel;
  dndEnabled: boolean;
  dndStart: string;
  dndEnd: string;
  dndWeekends: boolean;
  pushEnabled: boolean;
  emailDigestEnabled: boolean;
  approvalPriorityEnabled: boolean;
  soundEnabled: boolean;
  keywords: string[];
  mobilePushDelaySeconds: MobilePushDelaySeconds;
}

export interface ChatPrefs {
  sendKey: ComposerSendKey;
  density: TimelineDensity;
  clockFormat: ClockFormat;
  linkPreviews: boolean;
  codeWrap: boolean;
  expandThinking: boolean;
  showToolPayload: boolean;
  showModelMeta: boolean;
  allowedTools: AllowedToolGrant[];
}

export interface UserPreferencesPatch {
  bio?: string;
  timezone?: string;
  statusPresets?: ReadonlyArray<StatusPreset>;
  notificationPrefs?: Partial<NotificationPrefs>;
  chatPrefs?: Partial<ChatPrefs>;
  presenceStatus?: PresenceStatus;
  statusMessage?: string;
  statusClearLabel?: string;
}
