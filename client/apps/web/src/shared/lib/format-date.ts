const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

function toDate(value: string | Date): Date {
  return value instanceof Date ? value : new Date(value);
}

/**
 * 표 목록에서 시각 노이즈를 줄이기 위해 최근 항목은 상대 시각(예: 2일 전),
 * 그 외에는 간결한 날짜(예: 12월 19일)로 포맷합니다.
 */
export function formatRelativeDate(value: string | Date): string {
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return "-";

  const now = new Date();
  const diffMs = now.getTime() - date.getTime();

  if (diffMs >= 0 && diffMs < MINUTE_MS) return "방금";
  if (diffMs >= 0 && diffMs < HOUR_MS) {
    return `${Math.max(1, Math.floor(diffMs / MINUTE_MS))}분 전`;
  }
  if (diffMs >= 0 && diffMs < DAY_MS) {
    return `${Math.floor(diffMs / HOUR_MS)}시간 전`;
  }
  if (diffMs >= 0 && diffMs < 7 * DAY_MS) {
    return `${Math.floor(diffMs / DAY_MS)}일 전`;
  }

  const sameYear = date.getFullYear() === now.getFullYear();
  if (sameYear) {
    return `${date.getMonth() + 1}월 ${date.getDate()}일`;
  }
  return `${date.getFullYear()}. ${date.getMonth() + 1}. ${date.getDate()}.`;
}

/** 툴팁(title) 등에 표기할 전체 날짜·시각 문자열 */
export function formatFullDateTime(value: string | Date): string {
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("ko-KR");
}

const ISO_TIMESTAMP_PATTERN =
  /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})/g;

const ISO_RANGE_PATTERN = new RegExp(
  `(${ISO_TIMESTAMP_PATTERN.source})\\s*[~–-]\\s*(${ISO_TIMESTAMP_PATTERN.source})`,
  "g",
);

function extractKoDateParts(date: Date): {
  dateKey: string;
  dateLabel: string;
  timeLabel: string;
} {
  const parts = new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const rawHour = get("hour");
  const hour = rawHour === "24" ? "00" : rawHour;
  const dateKey = `${get("year")}.${get("month")}.${get("day")}`;
  const weekday = get("weekday");
  return {
    dateKey,
    dateLabel: weekday ? `${dateKey} (${weekday})` : dateKey,
    timeLabel: `${hour}:${get("minute")}`,
  };
}

/**
 * ISO 8601 시작·종료 시각을 사람이 읽기 쉬운 한국어 일정 표기로 변환합니다.
 * 예: `2027.02.01 (월) 10:00 ~ 11:00`, `2027.03.13 (토) 종일`
 */
export function formatHumanDateRange(
  startsAtRaw: string,
  endsAtRaw: string,
  allDay = false,
): string {
  const startDate = new Date(startsAtRaw);
  const endDate = new Date(endsAtRaw);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return `${startsAtRaw} ~ ${endsAtRaw}`;
  }
  const s = extractKoDateParts(startDate);
  const e = extractKoDateParts(endDate);
  const isFullDaySpan =
    allDay || (s.dateKey === e.dateKey && s.timeLabel === "00:00" && e.timeLabel === "23:59");

  if (isFullDaySpan) {
    return s.dateKey === e.dateKey ? `${s.dateLabel} 종일` : `${s.dateLabel} ~ ${e.dateLabel} 종일`;
  }
  if (s.dateKey === e.dateKey) {
    return `${s.dateLabel} ${s.timeLabel} ~ ${e.timeLabel}`;
  }
  return `${s.dateLabel} ${s.timeLabel} ~ ${e.dateLabel} ${e.timeLabel}`;
}

/** 단일 ISO 8601 시각 문자열을 한국어 일시(`2027.02.01 (월) 10:00`)로 변환합니다. */
export function formatHumanDateTime(isoRaw: string): string {
  const date = new Date(isoRaw);
  if (Number.isNaN(date.getTime())) return isoRaw;
  const p = extractKoDateParts(date);
  return `${p.dateLabel} ${p.timeLabel}`;
}

/** 텍스트 안에 섞인 ISO 8601 구간 및 단일 타임스탬프를 사람 친화적인 한국어 표기로 치환합니다. */
export function formatIsoDatesInText(text: string): string {
  if (!text || !text.includes("T")) return text;
  const replacedRanges = text.replace(ISO_RANGE_PATTERN, (_match, start: string, end: string) =>
    formatHumanDateRange(start, end),
  );
  return replacedRanges.replace(ISO_TIMESTAMP_PATTERN, (match) => formatHumanDateTime(match));
}
