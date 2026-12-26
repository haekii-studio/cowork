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
