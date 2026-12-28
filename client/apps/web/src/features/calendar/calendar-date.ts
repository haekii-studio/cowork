import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  endOfDay,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  isValid,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { ko } from "date-fns/locale";
import { RRule } from "rrule";
import type { CalendarEventOccurrenceView } from "@/shared/api/types";

export type CalendarDisplayView = "month" | "week" | "list";
export type RecurrencePreset = "none" | "daily" | "weekly" | "weekdays" | "monthly" | "yearly";

export const RECURRENCE_PRESET_OPTIONS: ReadonlyArray<{
  value: RecurrencePreset;
  label: string;
}> = [
  { value: "none", label: "반복 안 함" },
  { value: "daily", label: "매일" },
  { value: "weekly", label: "매주" },
  { value: "weekdays", label: "평일 (월~금)" },
  { value: "monthly", label: "매월" },
  { value: "yearly", label: "매년" },
];

export const WEEKDAY_LABELS_KO = ["일", "월", "화", "수", "목", "금", "토"] as const;

export function toDateKey(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

export function parseDateKey(value: string | undefined | null): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = parseISO(`${value}T00:00:00`);
  return isValid(parsed) ? parsed : null;
}

export function safeParseIso(value: string): Date {
  const parsed = parseISO(value);
  return isValid(parsed) ? parsed : new Date();
}

export function getMonthGridDays(anchorDate: Date): Date[] {
  const monthStart = startOfMonth(anchorDate);
  const monthEnd = endOfMonth(anchorDate);
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 0 });
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 0 });
  const days: Date[] = [];
  let cursor = gridStart;
  while (cursor <= gridEnd) {
    days.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return days;
}

export function getWeekDays(anchorDate: Date): Date[] {
  const weekStart = startOfWeek(anchorDate, { weekStartsOn: 0 });
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

export function getQueryRange(view: CalendarDisplayView, anchorDate: Date): {
  from: string;
  to: string;
} {
  if (view === "week") {
    const start = startOfWeek(anchorDate, { weekStartsOn: 0 });
    const end = endOfWeek(anchorDate, { weekStartsOn: 0 });
    return {
      from: startOfDay(start).toISOString(),
      to: endOfDay(end).toISOString(),
    };
  }
  if (view === "list") {
    const start = startOfMonth(anchorDate);
    const end = endOfMonth(addMonths(anchorDate, 1));
    return {
      from: startOfDay(start).toISOString(),
      to: endOfDay(end).toISOString(),
    };
  }
  const monthStart = startOfMonth(anchorDate);
  const monthEnd = endOfMonth(anchorDate);
  return {
    from: startOfDay(startOfWeek(monthStart, { weekStartsOn: 0 })).toISOString(),
    to: endOfDay(endOfWeek(monthEnd, { weekStartsOn: 0 })).toISOString(),
  };
}

export function formatToolbarHeading(view: CalendarDisplayView, anchorDate: Date): string {
  if (view === "week") {
    const weekStart = startOfWeek(anchorDate, { weekStartsOn: 0 });
    const monthStart = startOfMonth(anchorDate);
    const firstWeekStart = startOfWeek(monthStart, { weekStartsOn: 0 });
    const weekNumber = Math.max(1, Math.floor(differenceInCalendarDays(weekStart, firstWeekStart) / 7) + 1);
    return `${format(anchorDate, "yyyy년 M월")} · ${weekNumber}주차`;
  }
  if (view === "list") {
    return `${format(anchorDate, "yyyy년 M월")} 이후 일정`;
  }
  return format(anchorDate, "yyyy년 M월");
}

export function formatSelectedDateLabel(date: Date): string {
  return format(date, "M월 d일 (EEE)", { locale: ko });
}

export function formatTimeShort(iso: string): string {
  return format(safeParseIso(iso), "HH:mm");
}

const UTC_MIDNIGHT_ISO_RE = /^\d{4}-\d{2}-\d{2}T00:00:00(?:\.000)?Z$/;

export interface EventDaySpan {
  startKey: string;
  endKey: string;
  startDate: Date;
  endDate: Date;
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const parsed = parseDateKey(dateKey);
  if (!parsed) return dateKey;
  return toDateKey(addDays(parsed, days));
}

/**
 * 종일/공휴일 일정은 UTC 자정~익일 UTC 자정 규약을 기준으로 날짜 범위를 계산해
 * KST(UTC+9) 환경에서 하루가 추가로 번지는 현상을 방지합니다.
 */
export function getEventDaySpan(event: Pick<CalendarEventOccurrenceView, "startsAt" | "endsAt" | "allDay" | "scopeType">): EventDaySpan {
  const isAllDay = event.allDay || event.scopeType === "holiday";
  if (isAllDay && UTC_MIDNIGHT_ISO_RE.test(event.startsAt)) {
    const startKey = event.startsAt.slice(0, 10);
    const startDate = parseDateKey(startKey) ?? startOfDay(safeParseIso(event.startsAt));
    let endKey = startKey;

    if (UTC_MIDNIGHT_ISO_RE.test(event.endsAt)) {
      const rawEndKey = event.endsAt.slice(0, 10);
      if (rawEndKey > startKey) {
        endKey = addDaysToDateKey(rawEndKey, -1);
      } else {
        endKey = startKey;
      }
    } else {
      const rawEndKey = event.endsAt.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(rawEndKey) && rawEndKey >= startKey) {
        endKey = rawEndKey;
      }
    }
    const endDate = parseDateKey(endKey) ?? startDate;
    return { startKey, endKey, startDate, endDate };
  }

  const start = safeParseIso(event.startsAt);
  const rawEnd = safeParseIso(event.endsAt);
  const startDate = startOfDay(start);
  let endDate = startOfDay(rawEnd);
  if (
    isAllDay &&
    rawEnd > start &&
    (format(rawEnd, "HH:mm") === "00:00" || UTC_MIDNIGHT_ISO_RE.test(event.endsAt))
  ) {
    endDate = addDays(endDate, -1);
  }
  if (endDate < startDate) endDate = startDate;
  return {
    startKey: toDateKey(startDate),
    endKey: toDateKey(endDate),
    startDate,
    endDate,
  };
}

export function formatEventTimeSummary(event: CalendarEventOccurrenceView): string {
  if (event.allDay || event.scopeType === "holiday") {
    const span = getEventDaySpan(event);
    if (span.startKey === span.endKey) {
      return `${format(span.startDate, "M월 d일 (EEE)", { locale: ko })} · 종일`;
    }
    return `${format(span.startDate, "M월 d일")} – ${format(span.endDate, "M월 d일")} · 종일`;
  }
  const start = safeParseIso(event.startsAt);
  const end = safeParseIso(event.endsAt);
  if (isSameDay(start, end)) {
    return `${format(start, "M월 d일 (EEE)", { locale: ko })} · ${format(start, "HH:mm")}–${format(end, "HH:mm")}`;
  }
  return `${format(start, "M월 d일 HH:mm")} – ${format(end, "M월 d일 HH:mm")}`;
}

export function isEventOnDate(event: CalendarEventOccurrenceView, targetDate: Date): boolean {
  const span = getEventDaySpan(event);
  const targetKey = toDateKey(targetDate);
  return targetKey >= span.startKey && targetKey <= span.endKey;
}

export function groupEventsByDateKey(
  events: readonly CalendarEventOccurrenceView[],
  visibleDays: readonly Date[],
): Map<string, CalendarEventOccurrenceView[]> {
  const map = new Map<string, CalendarEventOccurrenceView[]>();
  for (const day of visibleDays) {
    map.set(toDateKey(day), []);
  }
  for (const event of events) {
    const span = getEventDaySpan(event);
    for (const day of visibleDays) {
      const key = toDateKey(day);
      if (key >= span.startKey && key <= span.endKey) {
        const list = map.get(key);
        if (list) list.push(event);
      }
    }
  }
  for (const list of map.values()) {
    list.sort((a, b) => {
      if (a.scopeType === "holiday" && b.scopeType !== "holiday") return -1;
      if (a.scopeType !== "holiday" && b.scopeType === "holiday") return 1;
      if (a.allDay && !b.allDay) return -1;
      if (!a.allDay && b.allDay) return 1;
      return safeParseIso(a.startsAt).getTime() - safeParseIso(b.startsAt).getTime();
    });
  }
  return map;
}

export interface TimedEventLayoutItem {
  event: CalendarEventOccurrenceView;
  startMinutes: number;
  endMinutes: number;
  column: number;
  totalColumns: number;
}

/**
 * 주간 타임 그리드에서 겹치는 시간대 일정을 가로 컬럼으로 자동 분할합니다.
 */
export function layoutOverlappingEvents(
  dayEvents: readonly CalendarEventOccurrenceView[],
  dayDate: Date,
): TimedEventLayoutItem[] {
  const dayStart = startOfDay(dayDate).getTime();
  const dayEnd = endOfDay(dayDate).getTime();

  const items = dayEvents
    .filter((ev) => !ev.allDay && ev.scopeType !== "holiday")
    .map((ev) => {
      const s = Math.max(safeParseIso(ev.startsAt).getTime(), dayStart);
      const e = Math.min(safeParseIso(ev.endsAt).getTime(), dayEnd + 1);
      const startMinutes = Math.max(0, Math.floor((s - dayStart) / 60_000));
      const rawEndMinutes = Math.ceil((e - dayStart) / 60_000);
      const endMinutes = Math.min(24 * 60, Math.max(startMinutes + 30, rawEndMinutes));
      return { event: ev, startMinutes, endMinutes };
    })
    .sort((a, b) => a.startMinutes - b.startMinutes || b.endMinutes - a.endMinutes);

  const result: TimedEventLayoutItem[] = [];
  let cluster: Array<{ event: CalendarEventOccurrenceView; startMinutes: number; endMinutes: number; column: number }> = [];
  let clusterEnd = -1;

  const flushCluster = () => {
    if (cluster.length === 0) return;
    const maxCol = cluster.reduce((m, item) => Math.max(m, item.column), 0);
    const totalColumns = maxCol + 1;
    for (const item of cluster) {
      result.push({
        event: item.event,
        startMinutes: item.startMinutes,
        endMinutes: item.endMinutes,
        column: item.column,
        totalColumns,
      });
    }
    cluster = [];
    clusterEnd = -1;
  };

  for (const item of items) {
    if (cluster.length > 0 && item.startMinutes >= clusterEnd) {
      flushCluster();
    }
    const usedColumns = new Set<number>();
    for (const placed of cluster) {
      if (placed.endMinutes > item.startMinutes) {
        usedColumns.add(placed.column);
      }
    }
    let col = 0;
    while (usedColumns.has(col)) col += 1;
    cluster.push({ ...item, column: col });
    clusterEnd = Math.max(clusterEnd, item.endMinutes);
  }
  flushCluster();
  return result;
}

export function buildRruleString(preset: RecurrencePreset, untilDateKey: string): string | null {
  if (preset === "none") return null;
  let until: Date | undefined;
  const parsedUntil = parseDateKey(untilDateKey);
  if (parsedUntil) {
    until = new Date(
      Date.UTC(
        parsedUntil.getFullYear(),
        parsedUntil.getMonth(),
        parsedUntil.getDate(),
        23,
        59,
        59,
      ),
    );
  }
  if (preset === "daily") {
    return new RRule({ freq: RRule.DAILY, until }).toString().replace(/^RRULE:/i, "");
  }
  if (preset === "weekly") {
    return new RRule({ freq: RRule.WEEKLY, until }).toString().replace(/^RRULE:/i, "");
  }
  if (preset === "weekdays") {
    return new RRule({
      freq: RRule.WEEKLY,
      byweekday: [RRule.MO, RRule.TU, RRule.WE, RRule.TH, RRule.FR],
      until,
    })
      .toString()
      .replace(/^RRULE:/i, "");
  }
  if (preset === "monthly") {
    return new RRule({ freq: RRule.MONTHLY, until }).toString().replace(/^RRULE:/i, "");
  }
  return new RRule({ freq: RRule.YEARLY, until }).toString().replace(/^RRULE:/i, "");
}

export function parseRruleToForm(rrule: string | null | undefined): {
  preset: RecurrencePreset;
  untilDateKey: string;
} {
  if (!rrule) return { preset: "none", untilDateKey: "" };
  try {
    const clean = rrule.replace(/^RRULE:/i, "");
    const rule = RRule.fromString(`RRULE:${clean}`);
    const opts = rule.options;
    const untilDateKey = opts.until ? format(opts.until, "yyyy-MM-dd") : "";
    if (opts.freq === RRule.DAILY) return { preset: "daily", untilDateKey };
    if (opts.freq === RRule.WEEKLY) {
      if (opts.byweekday && opts.byweekday.length === 5) {
        return { preset: "weekdays", untilDateKey };
      }
      return { preset: "weekly", untilDateKey };
    }
    if (opts.freq === RRule.MONTHLY) return { preset: "monthly", untilDateKey };
    if (opts.freq === RRule.YEARLY) return { preset: "yearly", untilDateKey };
  } catch {
    return { preset: "none", untilDateKey: "" };
  }
  return { preset: "none", untilDateKey: "" };
}

export function describeRrule(rrule: string | null | undefined): string | null {
  if (!rrule) return null;
  const { preset, untilDateKey } = parseRruleToForm(rrule);
  const label = RECURRENCE_PRESET_OPTIONS.find((opt) => opt.value === preset)?.label;
  if (!label || preset === "none") return "반복 일정";
  return untilDateKey ? `${label} (${untilDateKey}까지)` : label;
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * 외부 앱 딥링크가 안전한 내부 상대 경로인지 검증합니다 (외부 스킴 · 프로토콜 상대 URL · 제어문자 차단).
 */
export function resolveSafeDeepLink(
  sourceAppSlug: string | null,
  deepLinkPath: string | null,
): { kind: "app"; slug: string; path?: string } | { kind: "internal"; to: string } | null {
  const safePath =
    deepLinkPath &&
    deepLinkPath.startsWith("/") &&
    !deepLinkPath.startsWith("//") &&
    !deepLinkPath.includes("\\") &&
    !hasControlChar(deepLinkPath) &&
    !/(?:^|\/)(?:javascript|data|vbscript):/i.test(deepLinkPath)
      ? deepLinkPath
      : null;

  if (sourceAppSlug) {
    return {
      kind: "app",
      slug: sourceAppSlug,
      path: safePath ?? undefined,
    };
  }
  if (safePath) {
    return { kind: "internal", to: safePath };
  }
  return null;
}

export function isSameCalendarMonth(a: Date, b: Date): boolean {
  return isSameMonth(a, b);
}

export function formatHourLabel(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function combineDateAndTimeToIso(dateKey: string, timeStr: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  const date = new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1, hh ?? 0, mm ?? 0, 0, 0);
  return date.toISOString();
}

export function isEventDraggable(event: CalendarEventOccurrenceView): boolean {
  return (
    event.canEdit &&
    !event.isReadOnly &&
    event.scopeType !== "external" &&
    event.scopeType !== "holiday" &&
    !event.isRecurring &&
    !event.overlayUserId
  );
}
