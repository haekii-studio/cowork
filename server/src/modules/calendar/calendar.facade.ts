import type { AuthPrincipal } from "../identity";
import type {
  CreateCalendarEventRequest,
  ListCalendarEventsQuery,
} from "./application/calendar.requests";
import type { CalendarEventOccurrenceView, CalendarView } from "./application/calendar.views";

export interface CalendarFacade {
  listExternalCalendarCount(): Promise<number>;
  listCalendars(principal: AuthPrincipal): Promise<{ items: CalendarView[] }>;
  listEvents(
    principal: AuthPrincipal,
    query: ListCalendarEventsQuery,
  ): Promise<{ items: CalendarEventOccurrenceView[] }>;
  createEvent(
    principal: AuthPrincipal,
    body: CreateCalendarEventRequest,
  ): Promise<CalendarEventOccurrenceView>;
}

export const CALENDAR_FACADE_TOKEN = Symbol("CALENDAR_FACADE");
