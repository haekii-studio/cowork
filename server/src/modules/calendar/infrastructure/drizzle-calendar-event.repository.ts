import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, lte, ne, notInArray, or, sql } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import {
  calendarEventAttendees,
  calendarEvents,
  calendars,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { CalendarEvent } from "../domain/calendar-event";
import type {
  CalendarAttendeeRow,
  CalendarEventRepository,
} from "../domain/calendar-event.repository";
import type { CalendarAttendeeStatus } from "../domain/calendar-types";

@Injectable()
export class DrizzleCalendarEventRepository implements CalendarEventRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findById(id: string): Promise<CalendarEvent | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(calendarEvents)
      .where(and(eq(calendarEvents.id, id), isNull(calendarEvents.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? DrizzleCalendarEventRepository.toDomain(row) : null;
  }

  async findByCalendarAndExternalId(
    calendarId: string,
    externalId: string,
  ): Promise<CalendarEvent | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(calendarEvents)
      .where(
        and(
          eq(calendarEvents.calendarId, calendarId),
          eq(calendarEvents.externalId, externalId),
          isNull(calendarEvents.deletedAt),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? DrizzleCalendarEventRepository.toDomain(row) : null;
  }

  async listInWindowByCalendarIds(params: {
    calendarIds: ReadonlyArray<string>;
    from: Date;
    to: Date;
  }): Promise<CalendarEvent[]> {
    const unique = Array.from(new Set(params.calendarIds.filter(Boolean)));
    if (unique.length === 0) return [];

    // 반복 일정은 시작 시각이 조회 창 이전이어도 현재 창에 전개될 수 있으므로 함께 조회한다.
    const rows = await this.tx
      .current()
      .select()
      .from(calendarEvents)
      .where(
        and(
          inArray(calendarEvents.calendarId, unique),
          isNull(calendarEvents.deletedAt),
          or(
            and(lt(calendarEvents.startsAt, params.to), gt(calendarEvents.endsAt, params.from)),
            and(isNotNull(calendarEvents.rrule), lte(calendarEvents.startsAt, params.to)),
          ),
        ),
      )
      .orderBy(asc(calendarEvents.startsAt));

    return rows.map((row) => DrizzleCalendarEventRepository.toDomain(row));
  }

  async listOverlayEvents(params: {
    overlayUserIds: ReadonlyArray<string>;
    from: Date;
    to: Date;
  }): Promise<CalendarEvent[]> {
    const unique = Array.from(new Set(params.overlayUserIds.filter(Boolean)));
    if (unique.length === 0) return [];

    const personalCals = await this.tx
      .current()
      .select({ id: calendars.id })
      .from(calendars)
      .where(
        and(
          eq(calendars.scopeType, "personal"),
          inArray(calendars.ownerUserId, unique),
          isNull(calendars.deletedAt),
        ),
      );
    const attendeeRows = await this.tx
      .current()
      .select({ eventId: calendarEventAttendees.eventId })
      .from(calendarEventAttendees)
      .where(inArray(calendarEventAttendees.userId, unique));

    const personalCalIds = personalCals.map((c) => c.id);
    const attendedEventIds = Array.from(new Set(attendeeRows.map((r) => r.eventId)));

    const ownerPredicates = [
      sql`${calendarEvents.targetUserIdsJson} ?| array[${sql.join(
        unique.map((id) => sql`${id}::text`),
        sql`, `,
      )}]::text[]`,
    ];
    if (personalCalIds.length > 0) {
      ownerPredicates.push(inArray(calendarEvents.calendarId, personalCalIds));
    }
    if (attendedEventIds.length > 0) {
      ownerPredicates.push(inArray(calendarEvents.id, attendedEventIds));
    }

    const rows = await this.tx
      .current()
      .select({ event: calendarEvents })
      .from(calendarEvents)
      .innerJoin(calendars, eq(calendars.id, calendarEvents.calendarId))
      .where(
        and(
          isNull(calendarEvents.deletedAt),
          isNull(calendars.deletedAt),
          // 타인 비공개 일정은 쿼리 계층에서부터 1차 차단한다.
          ne(calendarEvents.visibility, "private"),
          or(...ownerPredicates),
          or(
            and(lt(calendarEvents.startsAt, params.to), gt(calendarEvents.endsAt, params.from)),
            and(isNotNull(calendarEvents.rrule), lte(calendarEvents.startsAt, params.to)),
          ),
        ),
      )
      .orderBy(asc(calendarEvents.startsAt));

    return rows.map((row) => DrizzleCalendarEventRepository.toDomain(row.event));
  }

  async save(event: CalendarEvent): Promise<void> {
    await this.tx
      .current()
      .insert(calendarEvents)
      .values(DrizzleCalendarEventRepository.toValues(event))
      .onConflictDoUpdate({
        target: calendarEvents.id,
        set: {
          calendarId: event.calendarId,
          title: event.title,
          description: event.description,
          location: event.location,
          startsAt: event.startsAt,
          endsAt: event.endsAt,
          allDay: event.allDay,
          timezone: event.timezone,
          rrule: event.rrule,
          exdatesJson: event.exdatesJson,
          colorToken: event.colorToken,
          visibility: event.visibility,
          sourceAppSlug: event.sourceAppSlug,
          deepLinkPath: event.deepLinkPath,
          targetUserIdsJson: event.targetUserIdsJson,
          targetTeamIdsJson: event.targetTeamIdsJson,
          isReadOnly: event.isReadOnly,
          updatedAt: event.updatedAt,
          deletedAt: event.deletedAt,
        },
      });
  }

  async saveMany(events: ReadonlyArray<CalendarEvent>): Promise<void> {
    if (events.length === 0) return;
    await this.tx
      .current()
      .insert(calendarEvents)
      .values(events.map((event) => DrizzleCalendarEventRepository.toValues(event)));
  }

  async upsertAttendee(
    eventId: string,
    userId: string,
    status: CalendarAttendeeStatus,
    now: Date,
  ): Promise<void> {
    await this.tx
      .current()
      .insert(calendarEventAttendees)
      .values({
        eventId,
        userId,
        status,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [calendarEventAttendees.eventId, calendarEventAttendees.userId],
        set: {
          status,
          updatedAt: now,
        },
      });
  }

  async syncAttendees(
    eventId: string,
    userIds: ReadonlyArray<string>,
    now: Date,
  ): Promise<void> {
    const unique = Array.from(new Set(userIds.filter(Boolean)));
    if (unique.length === 0) {
      await this.tx
        .current()
        .delete(calendarEventAttendees)
        .where(eq(calendarEventAttendees.eventId, eventId));
      return;
    }

    await this.tx
      .current()
      .delete(calendarEventAttendees)
      .where(
        and(
          eq(calendarEventAttendees.eventId, eventId),
          notInArray(calendarEventAttendees.userId, unique),
        ),
      );

    // 기존 참석자의 RSVP 상태는 유지하고 신규 초대자만 needs_action으로 추가한다.
    await this.tx
      .current()
      .insert(calendarEventAttendees)
      .values(
        unique.map((userId) => ({
          eventId,
          userId,
          status: "needs_action" as const,
          updatedAt: now,
        })),
      )
      .onConflictDoNothing();
  }

  async listAttendeesByEventIds(
    eventIds: ReadonlyArray<string>,
  ): Promise<Map<string, CalendarAttendeeRow[]>> {
    const map = new Map<string, CalendarAttendeeRow[]>();
    const unique = Array.from(new Set(eventIds.filter(Boolean)));
    if (unique.length === 0) return map;

    const rows = await this.tx
      .current()
      .select({
        eventId: calendarEventAttendees.eventId,
        userId: calendarEventAttendees.userId,
        status: calendarEventAttendees.status,
      })
      .from(calendarEventAttendees)
      .where(inArray(calendarEventAttendees.eventId, unique));

    for (const row of rows) {
      const list = map.get(row.eventId) ?? [];
      list.push(row);
      map.set(row.eventId, list);
    }
    return map;
  }

  private static toValues(event: CalendarEvent): typeof calendarEvents.$inferInsert {
    return {
      id: event.id,
      calendarId: event.calendarId,
      externalId: event.externalId,
      title: event.title,
      description: event.description,
      location: event.location,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      allDay: event.allDay,
      timezone: event.timezone,
      rrule: event.rrule,
      exdatesJson: [...event.exdatesJson],
      colorToken: event.colorToken,
      visibility: event.visibility,
      sourceAppSlug: event.sourceAppSlug,
      deepLinkPath: event.deepLinkPath,
      targetUserIdsJson: [...event.targetUserIdsJson],
      targetTeamIdsJson: [...event.targetTeamIdsJson],
      isReadOnly: event.isReadOnly,
      createdBy: event.createdBy,
      createdAt: event.createdAt,
      updatedAt: event.updatedAt,
      deletedAt: event.deletedAt,
    };
  }

  private static toDomain(row: typeof calendarEvents.$inferSelect): CalendarEvent {
    return CalendarEvent.reconstitute({
      id: row.id,
      calendarId: row.calendarId,
      externalId: row.externalId,
      title: row.title,
      description: row.description,
      location: row.location,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      allDay: row.allDay,
      timezone: row.timezone,
      rrule: row.rrule,
      exdatesJson: Array.isArray(row.exdatesJson) ? row.exdatesJson : [],
      colorToken: row.colorToken,
      visibility: row.visibility,
      sourceAppSlug: row.sourceAppSlug,
      deepLinkPath: row.deepLinkPath,
      targetUserIdsJson: Array.isArray(row.targetUserIdsJson) ? row.targetUserIdsJson : [],
      targetTeamIdsJson: Array.isArray(row.targetTeamIdsJson) ? row.targetTeamIdsJson : [],
      isReadOnly: row.isReadOnly,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      deletedAt: row.deletedAt,
    });
  }
}
