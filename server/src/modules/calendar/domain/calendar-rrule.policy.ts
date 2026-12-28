import { Frequency, RRule } from "rrule";
import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import { DEFAULT_CALENDAR_TIMEZONE } from "./calendar-types";

export class CalendarRRulePolicy {
  static readonly MAX_WINDOW_DAYS = 400;
  static readonly MAX_WINDOW_MS = CalendarRRulePolicy.MAX_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  static readonly MAX_OCCURRENCES_PER_EVENT = 500;
  private static readonly MAX_ITERATIONS = 2000;
  private static readonly ALLOWED_FREQS = new Set<Frequency>([
    Frequency.DAILY,
    Frequency.WEEKLY,
    Frequency.MONTHLY,
    Frequency.YEARLY,
  ]);

  static assertWindow(from: Date, to: Date): void {
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      throw new DomainRuleViolation("유효한 조회 시작·종료 일시를 입력하세요.");
    }
    const span = to.getTime() - from.getTime();
    if (span <= 0) {
      throw new DomainRuleViolation("조회 종료 일시는 시작 일시보다 뒤여야 합니다.");
    }
    if (span > CalendarRRulePolicy.MAX_WINDOW_MS) {
      throw new DomainRuleViolation(
        `캘린더 조회 기간은 최대 ${CalendarRRulePolicy.MAX_WINDOW_DAYS}일을 초과할 수 없습니다.`,
      );
    }
  }

  static normalize(raw?: string | null): string | null {
    if (raw === undefined || raw === null) return null;
    const stripped = raw.trim().replace(/^RRULE:/i, "").trim();
    if (!stripped) return null;

    let parsed: ReturnType<typeof RRule.parseString>;
    try {
      parsed = RRule.parseString(stripped);
    } catch {
      throw new DomainRuleViolation("반복 규칙(RRULE) 형식이 올바르지 않습니다.", [
        { field: "rrule", message: "예: FREQ=WEEKLY;BYDAY=MO,WE" },
      ]);
    }

    if (parsed.freq === undefined || !CalendarRRulePolicy.ALLOWED_FREQS.has(parsed.freq)) {
      throw new DomainRuleViolation(
        "반복 주기는 DAILY, WEEKLY, MONTHLY, YEARLY만 지원합니다.",
        [{ field: "rrule", message: "지원되지 않는 반복 주기입니다." }],
      );
    }

    if (
      parsed.interval !== undefined &&
      (!Number.isInteger(parsed.interval) || parsed.interval < 1 || parsed.interval > 1000)
    ) {
      throw new DomainRuleViolation("반복 간격(INTERVAL)은 1 이상 1000 이하의 정수여야 합니다.", [
        { field: "rrule", message: "올바른 INTERVAL 값을 지정하세요." },
      ]);
    }

    if (
      parsed.count !== undefined &&
      parsed.count !== null &&
      (!Number.isInteger(parsed.count) || parsed.count < 1)
    ) {
      throw new DomainRuleViolation("반복 횟수(COUNT)는 1 이상의 정수여야 합니다.", [
        { field: "rrule", message: "올바른 COUNT 값을 지정하세요." },
      ]);
    }

    return stripped.toUpperCase();
  }

  static expand(
    event: {
      id: string;
      startsAt: Date;
      endsAt: Date;
      allDay: boolean;
      timezone: string;
      rrule: string | null;
      exdatesJson: ReadonlyArray<string>;
    },
    windowFrom: Date,
    windowTo: Date,
  ): CalendarOccurrenceSpan[] {
    const exdates = new Set(event.exdatesJson);
    const tz = event.allDay ? "UTC" : CalendarRRulePolicy.safeTimeZone(event.timezone);

    if (!event.rrule) {
      if (event.startsAt.getTime() < windowTo.getTime() && event.endsAt.getTime() > windowFrom.getTime()) {
        const dateKey = CalendarRRulePolicy.formatDateKey(event.startsAt, tz);
        if (!exdates.has(dateKey)) {
          return [
            {
              occurrenceId: event.id,
              startsAt: event.startsAt,
              endsAt: event.endsAt,
              dateKey,
            },
          ];
        }
      }
      return [];
    }

    const durationMs = Math.max(0, event.endsAt.getTime() - event.startsAt.getTime());
    const parsed = RRule.parseString(event.rrule);
    const rule = new RRule({
      ...parsed,
      dtstart: event.startsAt,
    });

    const searchFrom = new Date(windowFrom.getTime() - durationMs);
    const results: CalendarOccurrenceSpan[] = [];
    let iterations = 0;

    rule.between(searchFrom, windowTo, true, (occStart) => {
      iterations += 1;
      if (
        iterations > CalendarRRulePolicy.MAX_ITERATIONS ||
        results.length >= CalendarRRulePolicy.MAX_OCCURRENCES_PER_EVENT
      ) {
        return false;
      }

      const occEnd = new Date(occStart.getTime() + durationMs);
      if (occStart.getTime() >= windowTo.getTime()) {
        return false;
      }
      if (occEnd.getTime() <= windowFrom.getTime()) {
        return true;
      }

      const dateKey = CalendarRRulePolicy.formatDateKey(occStart, tz);
      if (exdates.has(dateKey)) {
        return true;
      }

      results.push({
        occurrenceId: `${event.id}:${occStart.toISOString()}`,
        startsAt: occStart,
        endsAt: occEnd,
        dateKey,
      });
      return true;
    });

    return results;
  }

  static formatDateKey(date: Date, timeZone: string): string {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  }

  private static safeTimeZone(tz: string): string {
    try {
      Intl.DateTimeFormat("en-CA", { timeZone: tz });
      return tz;
    } catch {
      return DEFAULT_CALENDAR_TIMEZONE;
    }
  }
}

export interface CalendarOccurrenceSpan {
  readonly occurrenceId: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly dateKey: string;
}
