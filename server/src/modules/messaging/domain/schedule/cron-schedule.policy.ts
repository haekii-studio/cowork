import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";

/**
 * 표준 5필드 cron(분 시 일 월 요일)과 IANA 타임존(기본 Asia/Seoul)을 해석해
 * 다음 실행 시각을 계산하는 순수 도메인 정책입니다.
 */
export class CronSchedulePolicy {
  private static readonly MAX_SEARCH_MINUTES = 366 * 24 * 60;
  private static readonly WEEKDAY_MAP: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  static validateTimezone(timezone: string): string {
    const trimmed = timezone.trim() || "Asia/Seoul";
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: trimmed }).format(new Date(0));
      return trimmed;
    } catch {
      throw new DomainRuleViolation(`유효하지 않은 IANA 타임존입니다: ${trimmed}`);
    }
  }

  static parseExpression(expr: string): ParsedCronExpression {
    const parts = expr.trim().split(/\s+/);
    if (parts.length !== 5) {
      throw new DomainRuleViolation(
        "cron 표현식은 '분 시 일 월 요일' 5개 필드로 입력해야 합니다 (예: 0 9 * * 1-5).",
      );
    }

    const minutes = CronSchedulePolicy.parseField(parts[0]!, 0, 59, false);
    const hours = CronSchedulePolicy.parseField(parts[1]!, 0, 23, false);
    const daysOfMonth = CronSchedulePolicy.parseField(parts[2]!, 1, 31, false);
    const months = CronSchedulePolicy.parseField(parts[3]!, 1, 12, false);
    const daysOfWeek = CronSchedulePolicy.parseField(parts[4]!, 0, 7, true);

    return {
      minutes,
      hours,
      daysOfMonth,
      months,
      daysOfWeek,
      domWildcard: parts[2] === "*",
      dowWildcard: parts[4] === "*",
    };
  }

  static computeNextRun(expr: string, timezone: string, after: Date): Date {
    const tz = CronSchedulePolicy.validateTimezone(timezone);
    const parsed = CronSchedulePolicy.parseExpression(expr);
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      weekday: "short",
      hourCycle: "h23",
    });

    // 다음 정각 분(초/밀리초 0)부터 탐색을 시작합니다.
    const startMs = Math.floor(after.getTime() / 60_000) * 60_000 + 60_000;
    let cursorMs = startMs;
    const limitMs = startMs + CronSchedulePolicy.MAX_SEARCH_MINUTES * 60_000;

    while (cursorMs <= limitMs) {
      const candidate = new Date(cursorMs);
      const parts = CronSchedulePolicy.extractZonedParts(formatter, candidate);

      if (!parsed.months.has(parts.month)) {
        cursorMs += 24 * 60 * 60_000;
        continue;
      }

      const dayMatches = CronSchedulePolicy.matchesDay(parsed, parts.day, parts.weekday);
      if (!dayMatches) {
        // 다음 날로 빠르게 건너뛰되 타임존 오프셋 변화 안전을 위해 1시간 단위로 접근합니다.
        cursorMs += parts.hour < 23 ? (23 - parts.hour) * 60 * 60_000 + (60 - parts.minute) * 60_000 : (60 - parts.minute) * 60_000;
        continue;
      }

      if (!parsed.hours.has(parts.hour)) {
        cursorMs += (60 - parts.minute) * 60_000;
        continue;
      }

      if (parsed.minutes.has(parts.minute)) {
        return candidate;
      }

      cursorMs += 60_000;
    }

    throw new DomainRuleViolation("1년 이내에 실행 가능한 cron 시각을 찾을 수 없습니다.");
  }

  private static matchesDay(parsed: ParsedCronExpression, day: number, weekday: number): boolean {
    if (parsed.domWildcard && parsed.dowWildcard) return true;
    if (parsed.domWildcard) return parsed.daysOfWeek.has(weekday);
    if (parsed.dowWildcard) return parsed.daysOfMonth.has(day);
    return parsed.daysOfMonth.has(day) || parsed.daysOfWeek.has(weekday);
  }

  private static extractZonedParts(
    formatter: Intl.DateTimeFormat,
    date: Date,
  ): { month: number; day: number; hour: number; minute: number; weekday: number } {
    const map: Record<string, string> = {};
    for (const part of formatter.formatToParts(date)) {
      if (part.type !== "literal") {
        map[part.type] = part.value;
      }
    }
    const rawHour = Number(map.hour ?? 0);
    return {
      month: Number(map.month ?? 1),
      day: Number(map.day ?? 1),
      hour: rawHour === 24 ? 0 : rawHour,
      minute: Number(map.minute ?? 0),
      weekday: CronSchedulePolicy.WEEKDAY_MAP[map.weekday ?? "Sun"] ?? 0,
    };
  }

  private static parseField(
    raw: string,
    min: number,
    max: number,
    normalizeSunday: boolean,
  ): Set<number> {
    const values = new Set<number>();
    const segments = raw.split(",");
    for (const seg of segments) {
      if (!seg) {
        throw new DomainRuleViolation(`잘못된 cron 필드입니다: ${raw}`);
      }
      const [rangePart, stepPart] = seg.split("/");
      const step = stepPart !== undefined ? Number(stepPart) : 1;
      if (!Number.isInteger(step) || step <= 0) {
        throw new DomainRuleViolation(`잘못된 cron 간격입니다: ${seg}`);
      }

      let rangeStart = min;
      let rangeEnd = max;
      if (rangePart !== "*") {
        if (rangePart!.includes("-")) {
          const [s, e] = rangePart!.split("-");
          rangeStart = Number(s);
          rangeEnd = Number(e);
        } else {
          rangeStart = Number(rangePart);
          rangeEnd = stepPart !== undefined ? max : rangeStart;
        }
      }

      if (
        !Number.isInteger(rangeStart) ||
        !Number.isInteger(rangeEnd) ||
        rangeStart < min ||
        rangeEnd > max ||
        rangeStart > rangeEnd
      ) {
        throw new DomainRuleViolation(`허용 범위를 벗어난 cron 값입니다: ${seg}`);
      }

      for (let v = rangeStart; v <= rangeEnd; v += step) {
        values.add(normalizeSunday && v === 7 ? 0 : v);
      }
    }
    return values;
  }
}

export interface ParsedCronExpression {
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
  domWildcard: boolean;
  dowWildcard: boolean;
}
