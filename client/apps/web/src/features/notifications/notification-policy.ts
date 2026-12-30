import type { GlobalNotifyLevel, RoomNotifyMode } from "@/shared/api/types";

export interface NotificationPolicyPrefs {
  globalLevel: GlobalNotifyLevel;
  dndEnabled: boolean;
  dndStart: string;
  dndEnd: string;
  dndWeekends: boolean;
  pushEnabled: boolean;
  approvalPriorityEnabled: boolean;
  soundEnabled: boolean;
  keywords: string[];
}

export interface NotificationEvaluationInput {
  prefs: NotificationPolicyPrefs;
  timezone: string;
  roomNotifyMode?: RoomNotifyMode;
  roomMuted?: boolean;
  isDirectMessage?: boolean;
  isMention?: boolean;
  isApproval?: boolean;
  bodyText?: string;
  now?: Date;
}

export interface NotificationEvaluationResult {
  shouldNotify: boolean;
  shouldPlaySound: boolean;
  inDnd: boolean;
  matchedKeyword: boolean;
}

/** `"Asia/Seoul (UTC+9)"` 같은 표시 문자열에서 IANA 타임존을 추출해 검증합니다. */
export function extractIanaTimezone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const candidate = raw.trim().split(/\s+/)[0];
  if (!candidate) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate }).format(new Date(0));
    return candidate;
  } catch {
    return null;
  }
}

function parseMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

function getZonedDayAndMinutes(date: Date, timeZone: string | null): {
  weekday: string;
  minutes: number;
} {
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timeZone ?? undefined,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const weekday = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
    const hourRaw = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
    const hour = hourRaw === 24 ? 0 : hourRaw;
    const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
    return { weekday, minutes: hour * 60 + minute };
  } catch {
    return {
      weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][date.getDay()] ?? "Mon",
      minutes: date.getHours() * 60 + date.getMinutes(),
    };
  }
}

/** 현재 시각이 사용자의 방해 금지(야간/주말) 시간대에 해당하는지 평가합니다. */
export function isWithinDnd(
  prefs: Pick<NotificationPolicyPrefs, "dndEnabled" | "dndStart" | "dndEnd" | "dndWeekends">,
  timezone: string,
  now = new Date(),
): boolean {
  if (!prefs.dndEnabled) return false;
  const tz = extractIanaTimezone(timezone);
  const { weekday, minutes } = getZonedDayAndMinutes(now, tz);

  if (prefs.dndWeekends && (weekday === "Sat" || weekday === "Sun")) {
    return true;
  }

  const start = parseMinutes(prefs.dndStart);
  const end = parseMinutes(prefs.dndEnd);
  if (start === null || end === null || start === end) return false;

  if (start < end) {
    return minutes >= start && minutes < end;
  }
  // 자정을 넘기는 야간 구간 (예: 19:00 ~ 09:00)
  return minutes >= start || minutes < end;
}

export function matchesNotificationKeyword(
  bodyText: string | undefined,
  keywords: ReadonlyArray<string>,
): boolean {
  if (!bodyText || keywords.length === 0) return false;
  const lowerBody = bodyText.toLowerCase();
  return keywords.some((word) => {
    const trimmed = word.trim().toLowerCase();
    return trimmed.length > 0 && lowerBody.includes(trimmed);
  });
}

/** 개인 알림 설정 + 방 알림 모드를 종합해 OS 알림·효과음 발송 여부를 판정합니다. */
export function evaluateNotificationDelivery({
  prefs,
  timezone,
  roomNotifyMode,
  roomMuted = false,
  isDirectMessage = false,
  isMention = false,
  isApproval = false,
  bodyText,
  now = new Date(),
}: NotificationEvaluationInput): NotificationEvaluationResult {
  const inDnd = isWithinDnd(prefs, timezone, now);
  const matchedKeyword = matchesNotificationKeyword(bodyText, prefs.keywords);

  if (isApproval) {
    const bypassDnd = prefs.approvalPriorityEnabled;
    const allowedByDnd = !inDnd || bypassDnd;
    return {
      shouldNotify: prefs.pushEnabled && allowedByDnd,
      shouldPlaySound: prefs.soundEnabled && allowedByDnd,
      inDnd,
      matchedKeyword,
    };
  }

  if (roomMuted || roomNotifyMode === "mute") {
    return { shouldNotify: false, shouldPlaySound: false, inDnd, matchedKeyword };
  }

  if (prefs.globalLevel === "off") {
    return { shouldNotify: false, shouldPlaySound: false, inDnd, matchedKeyword };
  }

  let matchesRule = false;
  if (matchedKeyword || isDirectMessage || isMention) {
    matchesRule = true;
  } else if (roomNotifyMode === "all") {
    matchesRule = true;
  } else if (prefs.globalLevel === "all" && roomNotifyMode !== "mentions") {
    matchesRule = true;
  }

  const allowedByDnd = !inDnd;
  return {
    shouldNotify: matchesRule && prefs.pushEnabled && allowedByDnd,
    shouldPlaySound: matchesRule && prefs.soundEnabled && allowedByDnd,
    inDnd,
    matchedKeyword,
  };
}
