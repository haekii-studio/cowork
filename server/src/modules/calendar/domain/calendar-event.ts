import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../shared/domain/entity-data";
import { CalendarDeepLinkPolicy } from "./calendar-deep-link.policy";
import { CalendarRRulePolicy } from "./calendar-rrule.policy";
import {
  CALENDAR_COLOR_TOKENS,
  DEFAULT_CALENDAR_TIMEZONE,
  type CalendarColorToken,
  type CalendarVisibility,
} from "./calendar-types";

export class CalendarEvent {
  private static readonly MAX_TITLE_LENGTH = 200;
  private static readonly MAX_DESCRIPTION_LENGTH = 4000;
  private static readonly MAX_LOCATION_LENGTH = 300;
  private static readonly MAX_EXDATES = 500;
  private static readonly ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  readonly id!: string;
  readonly calendarId!: string;
  readonly externalId!: string | null;
  readonly title!: string;
  readonly description!: string;
  readonly location!: string;
  readonly startsAt!: Date;
  readonly endsAt!: Date;
  readonly allDay!: boolean;
  readonly timezone!: string;
  readonly rrule!: string | null;
  readonly exdatesJson!: string[];
  readonly colorToken!: CalendarColorToken | null;
  readonly visibility!: CalendarVisibility;
  readonly sourceAppSlug!: string | null;
  readonly deepLinkPath!: string | null;
  readonly targetUserIdsJson!: string[];
  readonly targetTeamIdsJson!: string[];
  readonly isReadOnly!: boolean;
  readonly createdBy!: string | null;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<CalendarEvent>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    calendarId: string;
    externalId?: string | null;
    title: string;
    description?: string;
    location?: string;
    startsAt: Date;
    endsAt: Date;
    allDay?: boolean;
    timezone?: string;
    rrule?: string | null;
    exdatesJson?: ReadonlyArray<string>;
    colorToken?: CalendarColorToken | null;
    visibility?: CalendarVisibility;
    sourceAppSlug?: string | null;
    deepLinkPath?: string | null;
    targetUserIdsJson?: ReadonlyArray<string>;
    targetTeamIdsJson?: ReadonlyArray<string>;
    isReadOnly?: boolean;
    createdBy?: string | null;
    now: Date;
  }): CalendarEvent {
    const title = CalendarEvent.normalizeTitle(params.title);
    const description = CalendarEvent.normalizeDescription(params.description ?? "");
    const location = CalendarEvent.normalizeLocation(params.location ?? "");
    const allDay = Boolean(params.allDay);
    CalendarEvent.assertTimeRange(params.startsAt, params.endsAt, allDay);
    const timezone = CalendarEvent.normalizeTimezone(params.timezone ?? DEFAULT_CALENDAR_TIMEZONE);
    const rrule = CalendarRRulePolicy.normalize(params.rrule);
    const exdatesJson = CalendarEvent.normalizeExdates(params.exdatesJson ?? []);
    const colorToken = params.colorToken
      ? CalendarEvent.normalizeColorToken(params.colorToken)
      : null;
    const visibility: CalendarVisibility = params.visibility ?? "default";
    const externalId = params.externalId ? params.externalId.trim() : null;
    const sourceAppSlug = params.sourceAppSlug ? params.sourceAppSlug.trim().toLowerCase() : null;
    const deepLinkPath = CalendarDeepLinkPolicy.normalize(params.deepLinkPath);

    return new CalendarEvent({
      id: params.id,
      calendarId: params.calendarId,
      externalId,
      title,
      description,
      location,
      startsAt: params.startsAt,
      endsAt: params.endsAt,
      allDay,
      timezone,
      rrule,
      exdatesJson,
      colorToken,
      visibility,
      sourceAppSlug,
      deepLinkPath,
      targetUserIdsJson: Array.from(new Set(params.targetUserIdsJson ?? [])),
      targetTeamIdsJson: Array.from(new Set(params.targetTeamIdsJson ?? [])),
      isReadOnly: Boolean(params.isReadOnly),
      createdBy: params.createdBy ?? null,
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(data: EntityData<CalendarEvent>): CalendarEvent {
    return new CalendarEvent(data);
  }

  update(
    patch: {
      calendarId?: string;
      title?: string;
      description?: string;
      location?: string;
      startsAt?: Date;
      endsAt?: Date;
      allDay?: boolean;
      timezone?: string;
      rrule?: string | null;
      exdatesJson?: ReadonlyArray<string>;
      colorToken?: CalendarColorToken | null;
      visibility?: CalendarVisibility;
      deepLinkPath?: string | null;
      targetUserIdsJson?: ReadonlyArray<string>;
      targetTeamIdsJson?: ReadonlyArray<string>;
    },
    now: Date,
  ): void {
    const nextStartsAt = patch.startsAt ?? this.startsAt;
    const nextEndsAt = patch.endsAt ?? this.endsAt;
    const nextAllDay = patch.allDay ?? this.allDay;
    CalendarEvent.assertTimeRange(nextStartsAt, nextEndsAt, nextAllDay);

    this.assign({
      calendarId: patch.calendarId ?? this.calendarId,
      title: patch.title !== undefined ? CalendarEvent.normalizeTitle(patch.title) : this.title,
      description:
        patch.description !== undefined
          ? CalendarEvent.normalizeDescription(patch.description)
          : this.description,
      location:
        patch.location !== undefined
          ? CalendarEvent.normalizeLocation(patch.location)
          : this.location,
      startsAt: nextStartsAt,
      endsAt: nextEndsAt,
      allDay: nextAllDay,
      timezone:
        patch.timezone !== undefined
          ? CalendarEvent.normalizeTimezone(patch.timezone)
          : this.timezone,
      rrule: patch.rrule !== undefined ? CalendarRRulePolicy.normalize(patch.rrule) : this.rrule,
      exdatesJson:
        patch.exdatesJson !== undefined
          ? CalendarEvent.normalizeExdates(patch.exdatesJson)
          : this.exdatesJson,
      colorToken:
        patch.colorToken !== undefined
          ? patch.colorToken
            ? CalendarEvent.normalizeColorToken(patch.colorToken)
            : null
          : this.colorToken,
      visibility: patch.visibility ?? this.visibility,
      deepLinkPath:
        patch.deepLinkPath !== undefined
          ? CalendarDeepLinkPolicy.normalize(patch.deepLinkPath)
          : this.deepLinkPath,
      targetUserIdsJson:
        patch.targetUserIdsJson !== undefined
          ? Array.from(new Set(patch.targetUserIdsJson))
          : this.targetUserIdsJson,
      targetTeamIdsJson:
        patch.targetTeamIdsJson !== undefined
          ? Array.from(new Set(patch.targetTeamIdsJson))
          : this.targetTeamIdsJson,
      updatedAt: now,
    });
  }

  excludeDate(dateKey: string, now: Date): void {
    const trimmed = dateKey.trim();
    if (!CalendarEvent.ISO_DATE_RE.test(trimmed)) {
      throw new DomainRuleViolation("제외 일자는 YYYY-MM-DD 형식이어야 합니다.", [
        { field: "excludeDate", message: "예: 2026-06-15" },
      ]);
    }
    if (this.exdatesJson.includes(trimmed)) {
      return;
    }
    const next = CalendarEvent.normalizeExdates([...this.exdatesJson, trimmed]);
    this.assign({
      exdatesJson: next,
      updatedAt: now,
    });
  }

  softDelete(now: Date): void {
    if (this.deletedAt !== null) return;
    this.assign({
      deletedAt: now,
      updatedAt: now,
    });
  }

  private assign(patch: Partial<EntityData<CalendarEvent>>): void {
    Object.assign(this, patch);
  }

  private static assertTimeRange(startsAt: Date, endsAt: Date, allDay: boolean): void {
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
      throw new DomainRuleViolation("유효한 시작·종료 시각을 입력하세요.");
    }
    if (allDay ? endsAt.getTime() < startsAt.getTime() : endsAt.getTime() <= startsAt.getTime()) {
      throw new DomainRuleViolation("종료 시각은 시작 시각보다 뒤여야 합니다.", [
        { field: "endsAt", message: "종료 시각을 다시 확인하세요." },
      ]);
    }
  }

  private static normalizeTitle(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > CalendarEvent.MAX_TITLE_LENGTH) {
      throw new DomainRuleViolation(
        `일정 제목은 1자 이상 ${CalendarEvent.MAX_TITLE_LENGTH}자 이하이어야 합니다.`,
        [{ field: "title", message: "올바른 일정 제목을 입력하세요." }],
      );
    }
    return trimmed;
  }

  private static normalizeDescription(raw: string): string {
    const trimmed = raw.trim();
    if (trimmed.length > CalendarEvent.MAX_DESCRIPTION_LENGTH) {
      throw new DomainRuleViolation(
        `일정 설명은 ${CalendarEvent.MAX_DESCRIPTION_LENGTH}자를 초과할 수 없습니다.`,
        [{ field: "description", message: "설명을 줄여 주세요." }],
      );
    }
    return trimmed;
  }

  private static normalizeLocation(raw: string): string {
    const trimmed = raw.trim();
    if (trimmed.length > CalendarEvent.MAX_LOCATION_LENGTH) {
      throw new DomainRuleViolation(
        `일정 장소는 ${CalendarEvent.MAX_LOCATION_LENGTH}자를 초과할 수 없습니다.`,
        [{ field: "location", message: "장소를 줄여 주세요." }],
      );
    }
    return trimmed;
  }

  private static normalizeTimezone(raw: string): string {
    const trimmed = raw.trim() || DEFAULT_CALENDAR_TIMEZONE;
    try {
      Intl.DateTimeFormat("en-CA", { timeZone: trimmed });
      return trimmed;
    } catch {
      throw new DomainRuleViolation("지원하지 않는 시간대입니다.", [
        { field: "timezone", message: "예: Asia/Seoul" },
      ]);
    }
  }

  private static normalizeExdates(raw: ReadonlyArray<string>): string[] {
    const unique = Array.from(
      new Set(
        raw
          .map((item) => item.trim())
          .filter((item) => item.length > 0),
      ),
    );
    for (const key of unique) {
      if (!CalendarEvent.ISO_DATE_RE.test(key)) {
        throw new DomainRuleViolation("제외 일자는 YYYY-MM-DD 형식이어야 합니다.", [
          { field: "exdates", message: `잘못된 날짜 형식: ${key}` },
        ]);
      }
    }
    if (unique.length > CalendarEvent.MAX_EXDATES) {
      throw new DomainRuleViolation(
        `제외 일자는 최대 ${CalendarEvent.MAX_EXDATES}건까지 저장할 수 있습니다.`,
      );
    }
    return unique.sort();
  }

  private static normalizeColorToken(token: CalendarColorToken): CalendarColorToken {
    if (!CALENDAR_COLOR_TOKENS.includes(token)) {
      throw new DomainRuleViolation("지원하지 않는 색상 토큰입니다.", [
        { field: "colorToken", message: "허용된 색상 토큰을 선택하세요." },
      ]);
    }
    return token;
  }
}
