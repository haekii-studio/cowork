import type { CalendarEvent } from "./calendar-event";

export interface CalendarAttendeeRow {
  readonly eventId: string;
  readonly userId: string;
}

export interface CalendarEventRepository {
  findById(id: string): Promise<CalendarEvent | null>;
  findByCalendarAndExternalId(calendarId: string, externalId: string): Promise<CalendarEvent | null>;
  listInWindowByCalendarIds(params: {
    calendarIds: ReadonlyArray<string>;
    from: Date;
    to: Date;
  }): Promise<CalendarEvent[]>;
  listOverlayEvents(params: {
    overlayUserIds: ReadonlyArray<string>;
    from: Date;
    to: Date;
  }): Promise<CalendarEvent[]>;
  save(event: CalendarEvent): Promise<void>;
  saveMany(events: ReadonlyArray<CalendarEvent>): Promise<void>;
  syncAttendees(eventId: string, userIds: ReadonlyArray<string>, now: Date): Promise<void>;
  listAttendeesByEventIds(eventIds: ReadonlyArray<string>): Promise<Map<string, CalendarAttendeeRow[]>>;
}

export const CALENDAR_EVENT_REPOSITORY_TOKEN = Symbol("CALENDAR_EVENT_REPOSITORY");
