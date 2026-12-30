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

  /**
   * 묶인 일반 채팅 푸시 목록을 단일 알림 제목·본문(최대 120자)으로 요약합니다.
   * 최신 본문이 잘려 핵심 내용을 놓치지 않도록 앞선 메시지에 남은 길이만 할당합니다.
   */
  static formatCoalescedChatPush(
    items: ReadonlyArray<{ readonly title: string; readonly body: string }>,
  ): { title: string; body: string } {
    if (items.length === 0) {
      return { title: "", body: "" };
    }
    const first = items[0]!;
    if (items.length === 1) {
      return { title: first.title, body: first.body };
    }

    const latest = items[items.length - 1]!;
    const title = `${latest.title} (${items.length})`;
    const nonEmptyBodies = items.map((item) => item.body.trim()).filter(Boolean);
    if (nonEmptyBodies.length === 0) {
      return { title, body: "" };
    }
    const maxLen = NotificationDeliveryPolicy.MAX_COALESCED_BODY_LENGTH;
    const latestBody = nonEmptyBodies[nonEmptyBodies.length - 1]!;
    if (nonEmptyBodies.length === 1) {
      return { title, body: NotificationDeliveryPolicy.truncateText(latestBody, maxLen) };
    }

    const prevBody = nonEmptyBodies[nonEmptyBodies.length - 2]!;
    const sep = " / ";
    const combined = `${prevBody}${sep}${latestBody}`;
    if (combined.length <= maxLen) {
      return { title, body: combined };
    }
    if (latestBody.length >= maxLen) {
      return { title, body: NotificationDeliveryPolicy.truncateText(latestBody, maxLen) };
    }
    const maxPrev = maxLen - sep.length - latestBody.length;
    if (maxPrev >= 6) {
      return {
        title,
        body: `${NotificationDeliveryPolicy.truncateText(prevBody, maxPrev)}${sep}${latestBody}`,
      };
    }
    return { title, body: latestBody };
  }

  private static readonly MAX_COALESCED_BODY_LENGTH = 120;

  private static truncateText(text: string, maxLen: number): string {
    if (text.length <= maxLen) return text;
    if (maxLen <= 3) return text.slice(0, maxLen);
    return `${text.slice(0, maxLen - 3)}...`;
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
  readonly mobilePushDelaySeconds: 0 | 15 | 30 | 60;
}
