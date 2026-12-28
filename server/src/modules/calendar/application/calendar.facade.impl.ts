import { Inject, Injectable } from "@nestjs/common";
import type { CalendarFacade } from "../calendar.facade";
import { CalendarService } from "./calendar.service";

@Injectable()
export class CalendarFacadeImpl implements CalendarFacade {
  constructor(@Inject(CalendarService) private readonly service: CalendarService) {}

  listExternalCalendarCount(): Promise<number> {
    return this.service.countExternalCalendars();
  }
}
