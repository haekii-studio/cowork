import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import { CalendarRRulePolicy } from "./calendar-rrule.policy";
import { DEFAULT_CALENDAR_TIMEZONE } from "./calendar-types";

export class CalendarIcsPolicy {
  static readonly MAX_BYTES = 1_048_576;
  static readonly MAX_EVENTS = 200;

  static serialize(
    calendarName: string,
    events: ReadonlyArray<IcsSerializableEvent>,
    now: Date,
  ): string {
    const lines: string[] = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Cowork//Unified Calendar//KO",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      `X-WR-CALNAME:${CalendarIcsPolicy.escapeText(calendarName)}`,
    ];

    const dtStamp = CalendarIcsPolicy.formatUtcDateTime(now);

    for (const event of events) {
      lines.push("BEGIN:VEVENT");
      lines.push(`UID:${CalendarIcsPolicy.escapeText(`${event.id}@cowork`)}`);
      lines.push(`DTSTAMP:${dtStamp}`);
      if (event.allDay) {
        lines.push(`DTSTART;VALUE=DATE:${CalendarIcsPolicy.formatDateOnly(event.startsAt)}`);
        lines.push(`DTEND;VALUE=DATE:${CalendarIcsPolicy.formatDateOnly(event.endsAt)}`);
      } else {
        lines.push(`DTSTART:${CalendarIcsPolicy.formatUtcDateTime(event.startsAt)}`);
        lines.push(`DTEND:${CalendarIcsPolicy.formatUtcDateTime(event.endsAt)}`);
      }
      lines.push(`SUMMARY:${CalendarIcsPolicy.escapeText(event.title)}`);
      if (event.description) {
        lines.push(`DESCRIPTION:${CalendarIcsPolicy.escapeText(event.description)}`);
      }
      if (event.location) {
        lines.push(`LOCATION:${CalendarIcsPolicy.escapeText(event.location)}`);
      }
      if (event.rrule) {
        lines.push(`RRULE:${event.rrule}`);
      }
      for (const exdate of event.exdatesJson) {
        const compact = exdate.replace(/-/g, "");
        if (/^\d{8}$/.test(compact)) {
          lines.push(`EXDATE;VALUE=DATE:${compact}`);
        }
      }
      lines.push("END:VEVENT");
    }

    lines.push("END:VCALENDAR");
    return `${lines.map((line) => CalendarIcsPolicy.foldLine(line)).join("\r\n")}\r\n`;
  }

  static parse(icsText: string): IcsParseResult {
    const byteLength = Buffer.byteLength(icsText, "utf8");
    if (byteLength > CalendarIcsPolicy.MAX_BYTES) {
      throw new DomainRuleViolation(
        `ICS 파일 크기는 최대 1MiB(${CalendarIcsPolicy.MAX_BYTES}바이트)를 초과할 수 없습니다.`,
      );
    }

    const unfolded = CalendarIcsPolicy.unfoldLines(icsText);
    const blocks: string[][] = [];
    let current: string[] | null = null;

    for (const line of unfolded) {
      const upper = line.trim().toUpperCase();
      if (upper === "BEGIN:VEVENT") {
        current = [];
        continue;
      }
      if (upper === "END:VEVENT") {
        if (current) {
          blocks.push(current);
          current = null;
        }
        continue;
      }
      if (current && line.trim().length > 0) {
        current.push(line);
      }
    }

    if (blocks.length > CalendarIcsPolicy.MAX_EVENTS) {
      throw new DomainRuleViolation(
        `ICS 가져오기는 한 번에 최대 ${CalendarIcsPolicy.MAX_EVENTS}건까지 지원합니다.`,
      );
    }

    const events: IcsParsedEvent[] = [];
    const errors: string[] = [];

    blocks.forEach((block, index) => {
      try {
        events.push(CalendarIcsPolicy.parseEventBlock(block));
      } catch (err) {
        const msg = err instanceof Error ? err.message : "파싱 실패";
        errors.push(`#${index + 1}: ${msg}`);
      }
    });

    return {
      events,
      skippedCount: errors.length,
      errors,
    };
  }

  private static parseEventBlock(lines: ReadonlyArray<string>): IcsParsedEvent {
    let uid: string | null = null;
    let title = "";
    let description = "";
    let location = "";
    let dtStartRaw: { value: string; params: string } | null = null;
    let dtEndRaw: { value: string; params: string } | null = null;
    let rrule: string | null = null;
    const exdates: string[] = [];

    for (const line of lines) {
      const colonIdx = line.indexOf(":");
      if (colonIdx <= 0) continue;
      const head = line.slice(0, colonIdx);
      const value = line.slice(colonIdx + 1);
      const semiIdx = head.indexOf(";");
      const name = (semiIdx >= 0 ? head.slice(0, semiIdx) : head).toUpperCase();
      const params = semiIdx >= 0 ? head.slice(semiIdx + 1) : "";

      switch (name) {
        case "UID":
          uid = CalendarIcsPolicy.unescapeText(value).trim() || null;
          break;
        case "SUMMARY":
          title = CalendarIcsPolicy.unescapeText(value).trim();
          break;
        case "DESCRIPTION":
          description = CalendarIcsPolicy.unescapeText(value).trim();
          break;
        case "LOCATION":
          location = CalendarIcsPolicy.unescapeText(value).trim();
          break;
        case "DTSTART":
          dtStartRaw = { value: value.trim(), params };
          break;
        case "DTEND":
          dtEndRaw = { value: value.trim(), params };
          break;
        case "RRULE":
          rrule = CalendarRRulePolicy.normalize(value.trim());
          break;
        case "EXDATE":
          for (const part of value.split(",")) {
            const parsedDate = part.trim().slice(0, 8);
            if (/^\d{8}$/.test(parsedDate)) {
              exdates.push(
                `${parsedDate.slice(0, 4)}-${parsedDate.slice(4, 6)}-${parsedDate.slice(6, 8)}`,
              );
            }
          }
          break;
        default:
          break;
      }
    }

    if (!title) {
      throw new DomainRuleViolation("SUMMARY(제목)가 없습니다.");
    }
    if (!dtStartRaw) {
      throw new DomainRuleViolation("DTSTART(시작 일시)가 없습니다.");
    }

    const startParsed = CalendarIcsPolicy.parseDateValue(dtStartRaw.value, dtStartRaw.params);
    let endsAt: Date;
    if (dtEndRaw) {
      endsAt = CalendarIcsPolicy.parseDateValue(dtEndRaw.value, dtEndRaw.params).date;
    } else {
      endsAt = new Date(
        startParsed.date.getTime() + (startParsed.allDay ? 24 * 60 * 60 * 1000 : 60 * 60 * 1000),
      );
    }

    return {
      uid,
      title,
      description,
      location,
      startsAt: startParsed.date,
      endsAt,
      allDay: startParsed.allDay,
      timezone: startParsed.timezone,
      rrule,
      exdatesJson: Array.from(new Set(exdates)).sort(),
    };
  }

  private static parseDateValue(
    raw: string,
    params: string,
  ): { date: Date; allDay: boolean; timezone: string } {
    const upperParams = params.toUpperCase();
    const isDateOnly = upperParams.includes("VALUE=DATE") && !upperParams.includes("VALUE=DATE-TIME");

    if (isDateOnly || /^\d{8}$/.test(raw)) {
      const m = /^(\d{4})(\d{2})(\d{2})$/.exec(raw);
      if (!m) throw new DomainRuleViolation(`유효하지 않은 DATE 값입니다: ${raw}`);
      const date = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00.000Z`);
      if (Number.isNaN(date.getTime())) {
        throw new DomainRuleViolation(`유효하지 않은 DATE 값입니다: ${raw}`);
      }
      return { date, allDay: true, timezone: DEFAULT_CALENDAR_TIMEZONE };
    }

    const dtMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(raw);
    if (!dtMatch) {
      throw new DomainRuleViolation(`유효하지 않은 DATE-TIME 값입니다: ${raw}`);
    }
    const isoBase = `${dtMatch[1]}-${dtMatch[2]}-${dtMatch[3]}T${dtMatch[4]}:${dtMatch[5]}:${dtMatch[6]}`;
    const isUtc = dtMatch[7] === "Z";
    const tzMatch = /TZID=([^;]+)/i.exec(params);
    const tzid = tzMatch?.[1]?.trim();

    if (isUtc) {
      return { date: new Date(`${isoBase}.000Z`), allDay: false, timezone: tzid || "UTC" };
    }
    if (tzid === "Asia/Seoul") {
      return { date: new Date(`${isoBase}+09:00`), allDay: false, timezone: "Asia/Seoul" };
    }
    return {
      date: new Date(`${isoBase}.000Z`),
      allDay: false,
      timezone: tzid || DEFAULT_CALENDAR_TIMEZONE,
    };
  }

  private static unfoldLines(text: string): string[] {
    const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const rawLines = normalized.split("\n");
    const out: string[] = [];
    for (const line of rawLines) {
      if ((line.startsWith(" ") || line.startsWith("\t")) && out.length > 0) {
        out[out.length - 1] = `${out[out.length - 1]}${line.slice(1)}`;
      } else {
        out.push(line);
      }
    }
    return out;
  }

  private static foldLine(line: string): string {
    if (Buffer.byteLength(line, "utf8") <= 75) return line;
    const parts: string[] = [];
    let current = "";
    let currentBytes = 0;
    for (const ch of line) {
      const chBytes = Buffer.byteLength(ch, "utf8");
      if (currentBytes + chBytes > 75 && current.length > 0) {
        parts.push(current);
        current = ` ${ch}`;
        currentBytes = 1 + chBytes;
      } else {
        current += ch;
        currentBytes += chBytes;
      }
    }
    if (current.length > 0) parts.push(current);
    return parts.join("\r\n");
  }

  private static escapeText(value: string): string {
    return value
      .replace(/\\/g, "\\\\")
      .replace(/\r\n|\r|\n/g, "\\n")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,");
  }

  private static unescapeText(value: string): string {
    return value
      .replace(/\\n|\\N/g, "\n")
      .replace(/\\,/g, ",")
      .replace(/\\;/g, ";")
      .replace(/\\\\/g, "\\");
  }

  private static formatUtcDateTime(date: Date): string {
    const pad = (n: number) => String(n).padStart(2, "0");
    return (
      `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
      `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
    );
  }

  private static formatDateOnly(date: Date): string {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
  }
}

export interface IcsSerializableEvent {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly location: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly allDay: boolean;
  readonly rrule: string | null;
  readonly exdatesJson: ReadonlyArray<string>;
}

export interface IcsParsedEvent {
  readonly uid: string | null;
  readonly title: string;
  readonly description: string;
  readonly location: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly allDay: boolean;
  readonly timezone: string;
  readonly rrule: string | null;
  readonly exdatesJson: string[];
}

export interface IcsParseResult {
  readonly events: IcsParsedEvent[];
  readonly skippedCount: number;
  readonly errors: string[];
}
