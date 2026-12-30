/**
 * 수신자의 전역 알림 설정, 방별 알림 모드, 키워드, 방해 금지(DND) 시간대와 승인 우선 우회를 평가하는 순수 정책입니다.
 */
export class NotificationDeliveryPolicy {
  private static readonly DEFAULT_TIMEZONE = "Asia/Seoul";
  private static readonly WEEKDAY_INDEX: Readonly<Record<string, number>> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  /**
   * "Asia/Seoul (UTC+9)" 같은 표시용 문자열에서 유효한 IANA 타임존 식별자를 추출합니다.
   */
  static parseIanaTimezone(raw: string | null | undefined): string {
    const candidate = raw?.trim().split(/\s+/)[0] ?? "";
    if (!candidate) {
      return NotificationDeliveryPolicy.DEFAULT_TIMEZONE;
    }
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: candidate });
      return candidate;
    } catch {
      return NotificationDeliveryPolicy.DEFAULT_TIMEZONE;
    }
  }

  static parseTimeToMinutes(raw: string | null | undefined): number | null {
    const trimmed = raw?.trim() ?? "";
    const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
    if (!match) return null;
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    return hour * 60 + minute;
  }

  static getLocalClockParts(
    now: Date,
    rawTimezone: string | null | undefined,
  ): { dayOfWeek: number; minutesOfDay: number } {
    const timeZone = NotificationDeliveryPolicy.parseIanaTimezone(rawTimezone);
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);

    let weekday = "Mon";
    let hour = 0;
    let minute = 0;
    for (const part of parts) {
      if (part.type === "weekday") weekday = part.value;
      else if (part.type === "hour") hour = Number(part.value) % 24;
      else if (part.type === "minute") minute = Number(part.value);
    }

    return {
      dayOfWeek: NotificationDeliveryPolicy.WEEKDAY_INDEX[weekday] ?? 1,
      minutesOfDay: hour * 60 + minute,
    };
  }

  static isInDndWindow(params: {
    now: Date;
    timezone: string | null | undefined;
    prefs: DeliveryNotificationPrefs;
  }): boolean {
    if (!params.prefs.dndEnabled) return false;

    const { dayOfWeek, minutesOfDay } = NotificationDeliveryPolicy.getLocalClockParts(
      params.now,
      params.timezone,
    );
    if (params.prefs.dndWeekends && (dayOfWeek === 0 || dayOfWeek === 6)) {
      return true;
    }

    const start = NotificationDeliveryPolicy.parseTimeToMinutes(params.prefs.dndStart);
    const end = NotificationDeliveryPolicy.parseTimeToMinutes(params.prefs.dndEnd);
    if (start === null || end === null || start === end) {
      return false;
    }

    // 자정을 넘는 야간 방해 금지(예: 19:00 ~ 09:00)와 당일 구간(예: 12:00 ~ 14:00)을 모두 처리합니다.
    if (start < end) {
      return minutesOfDay >= start && minutesOfDay < end;
    }
    return minutesOfDay >= start || minutesOfDay < end;
  }

  static matchesKeyword(bodyText: string, keywords: ReadonlyArray<string>): boolean {
    const haystack = bodyText.toLowerCase();
    if (!haystack) return false;
    return keywords.some((keyword) => {
      const normalized = keyword.trim().toLowerCase();
      return normalized.length > 0 && haystack.includes(normalized);
    });
  }

  static shouldSendNotificationPush(params: {
    now: Date;
    timezone: string | null | undefined;
    prefs: DeliveryNotificationPrefs;
    priority?: "normal" | "approval";
  }): boolean {
    if (!params.prefs.pushEnabled) return false;
    if (params.prefs.globalLevel === "off") return false;

    const bypassDnd =
      params.priority === "approval" && params.prefs.approvalPriorityEnabled;
    if (
      !bypassDnd &&
      NotificationDeliveryPolicy.isInDndWindow({
        now: params.now,
        timezone: params.timezone,
        prefs: params.prefs,
      })
    ) {
      return false;
    }

    return true;
  }

  static shouldSendChatPush(params: {
    now: Date;
    timezone: string | null | undefined;
    prefs: DeliveryNotificationPrefs;
    roomKind: "user_dm" | "bot_dm" | "group";
    roomNotifyMode: "all" | "mentions" | "mute";
    bodyText: string;
    isMention?: boolean;
  }): boolean {
    if (!params.prefs.pushEnabled) return false;
    if (params.prefs.globalLevel === "off") return false;
    if (params.roomNotifyMode === "mute") return false;

    if (
      NotificationDeliveryPolicy.isInDndWindow({
        now: params.now,
        timezone: params.timezone,
        prefs: params.prefs,
      })
    ) {
      return false;
    }

    if (params.isMention) return true;
    if (params.roomKind === "user_dm" || params.roomKind === "bot_dm") {
      return true;
    }
    if (params.prefs.globalLevel === "all" || params.roomNotifyMode === "all") {
      return true;
    }
    return NotificationDeliveryPolicy.matchesKeyword(params.bodyText, params.prefs.keywords);
  }
}

export interface DeliveryNotificationPrefs {
  readonly globalLevel: "all" | "mentions" | "off";
  readonly dndEnabled: boolean;
  readonly dndStart: string;
  readonly dndEnd: string;
  readonly dndWeekends: boolean;
  readonly pushEnabled: boolean;
  readonly approvalPriorityEnabled: boolean;
  readonly keywords: ReadonlyArray<string>;
}
