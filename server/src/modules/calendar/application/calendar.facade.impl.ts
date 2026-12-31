import { Inject, Injectable } from "@nestjs/common";
import type { AuthPrincipal } from "../../identity";
import type { CalendarFacade } from "../calendar.facade";
import type { CreateCalendarEventRequest, ListCalendarEventsQuery } from "./calendar.requests";
import { CalendarService } from "./calendar.service";
import type { CalendarEventOccurrenceView, CalendarView } from "./calendar.views";

@Injectable()
export class CalendarFacadeImpl implements CalendarFacade {
  constructor(@Inject(CalendarService) private readonly service: CalendarService) {}

  listExternalCalendarCount(): Promise<number> {
    return this.service.countExternalCalendars();
  }

  listCalendars(principal: AuthPrincipal): Promise<{ items: CalendarView[] }> {
    return this.service.listCalendars(principal);
  }

  listEvents(
    principal: AuthPrincipal,
    query: ListCalendarEventsQuery,
  ): Promise<{ items: CalendarEventOccurrenceView[] }> {
    return this.service.listEvents(principal, query);
  }

  createEvent(
    principal: AuthPrincipal,
    body: CreateCalendarEventRequest,
  ): Promise<CalendarEventOccurrenceView> {
    return this.service.createEvent(principal, body);
  }
}
