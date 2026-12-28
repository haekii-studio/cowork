import { resolveApiUrl } from "./host-connection";
import { apiRequest, buildQueryString } from "./http";
import type {
  CalendarAttendeeStatus,
  CalendarColorToken,
  CalendarEventOccurrenceView,
  CalendarEventVisibility,
  CalendarIcsImportResultView,
  CalendarScopeType,
  CalendarView,
} from "./types";

export interface CreateCalendarPayload {
  scopeType: Exclude<CalendarScopeType, "external" | "holiday">;
  name: string;
  description?: string;
  colorToken?: CalendarColorToken;
  teamId?: string | null;
}

export interface UpdateCalendarPayload {
  name?: string;
  description?: string;
  colorToken?: CalendarColorToken;
}

export interface CalendarLayerPrefInput {
  layerKey: string;
  visible: boolean;
  colorToken?: CalendarColorToken;
}

export interface ListCalendarEventsParams {
  from: string;
  to: string;
  calendarIds?: readonly string[];
  includeHolidays?: boolean;
  overlayUserIds?: readonly string[];
}

export interface CreateCalendarEventPayload {
  calendarId: string;
  title: string;
  description?: string;
  location?: string;
  startsAt: string;
  endsAt: string;
  allDay?: boolean;
  timezone?: string;
  rrule?: string | null;
  colorToken?: CalendarColorToken | null;
  visibility?: CalendarEventVisibility;
  attendeeUserIds?: string[];
  targetUserIds?: string[];
}

export interface UpdateCalendarEventPayload {
  calendarId?: string;
  title?: string;
  description?: string;
  location?: string;
  startsAt?: string;
  endsAt?: string;
  allDay?: boolean;
  timezone?: string;
  rrule?: string | null;
  exdates?: string[];
  colorToken?: CalendarColorToken | null;
  visibility?: CalendarEventVisibility;
  attendeeUserIds?: string[];
  targetUserIds?: string[];
}

/** 통합 캘린더 코어 API 클라이언트 (ADR-0015). */
export const calendarApi = {
  listCalendars: () =>
    apiRequest<{ items: CalendarView[] }>("/api/v1/calendar/calendars"),

  createCalendar: (body: CreateCalendarPayload) =>
    apiRequest<CalendarView>("/api/v1/calendar/calendars", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  updateCalendar: (calendarId: string, body: UpdateCalendarPayload) =>
    apiRequest<CalendarView>(
      `/api/v1/calendar/calendars/${encodeURIComponent(calendarId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      },
    ),

  deleteCalendar: (calendarId: string) =>
    apiRequest<void>(
      `/api/v1/calendar/calendars/${encodeURIComponent(calendarId)}`,
      { method: "DELETE" },
    ),

  saveLayerPrefs: (prefs: readonly CalendarLayerPrefInput[]) =>
    apiRequest<{ items: CalendarView[] }>("/api/v1/calendar/layers/prefs", {
      method: "PUT",
      body: JSON.stringify({ prefs }),
    }),

  listEvents: (params: ListCalendarEventsParams) =>
    apiRequest<{ items: CalendarEventOccurrenceView[] }>(
      `/api/v1/calendar/events${buildQueryString({
        from: params.from,
        to: params.to,
        calendarIds: params.calendarIds?.length ? params.calendarIds.join(",") : undefined,
        includeHolidays:
          params.includeHolidays === undefined ? undefined : params.includeHolidays ? "true" : "false",
        overlayUserIds: params.overlayUserIds?.length
          ? params.overlayUserIds.join(",")
          : undefined,
      })}`,
    ),

  createEvent: (body: CreateCalendarEventPayload) =>
    apiRequest<CalendarEventOccurrenceView>("/api/v1/calendar/events", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  updateEvent: (eventId: string, body: UpdateCalendarEventPayload) =>
    apiRequest<CalendarEventOccurrenceView>(
      `/api/v1/calendar/events/${encodeURIComponent(eventId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      },
    ),

  deleteEvent: (eventId: string, excludeDate?: string) =>
    apiRequest<void>(
      `/api/v1/calendar/events/${encodeURIComponent(eventId)}${buildQueryString({
        excludeDate,
      })}`,
      { method: "DELETE" },
    ),

  rsvpEvent: (
    eventId: string,
    status: Exclude<CalendarAttendeeStatus, "needs_action">,
  ) =>
    apiRequest<CalendarEventOccurrenceView>(
      `/api/v1/calendar/events/${encodeURIComponent(eventId)}/rsvp`,
      {
        method: "PUT",
        body: JSON.stringify({ status }),
      },
    ),

  getExportIcsUrl: (params: { calendarId?: string; from?: string; to?: string }) =>
    resolveApiUrl(
      `/api/v1/calendar/export.ics${buildQueryString({
        calendarId: params.calendarId,
        from: params.from,
        to: params.to,
      })}`,
    ),

  exportIcsText: (params: { calendarId?: string; from?: string; to?: string }) =>
    apiRequest<string>(
      `/api/v1/calendar/export.ics${buildQueryString({
        calendarId: params.calendarId,
        from: params.from,
        to: params.to,
      })}`,
    ),

  importIcs: (body: { calendarId: string; icsText: string }) =>
    apiRequest<CalendarIcsImportResultView>("/api/v1/calendar/import-ics", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
