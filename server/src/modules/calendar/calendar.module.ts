import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity";
import { CalendarController } from "./application/calendar.controller";
import { CalendarFacadeImpl } from "./application/calendar.facade.impl";
import { CalendarService } from "./application/calendar.service";
import { FoundationCalendarController } from "./application/foundation-calendar.controller";
import { CALENDAR_FACADE_TOKEN } from "./calendar.facade";
import { CALENDAR_EVENT_REPOSITORY_TOKEN } from "./domain/calendar-event.repository";
import { CALENDAR_LAYER_PREF_REPOSITORY_TOKEN } from "./domain/calendar-layer-pref.repository";
import { CALENDAR_REPOSITORY_TOKEN } from "./domain/calendar.repository";
import { DrizzleCalendarEventRepository } from "./infrastructure/drizzle-calendar-event.repository";
import { DrizzleCalendarLayerPrefRepository } from "./infrastructure/drizzle-calendar-layer-pref.repository";
import { DrizzleCalendarRepository } from "./infrastructure/drizzle-calendar.repository";

@Module({
  imports: [IdentityModule],
  controllers: [CalendarController, FoundationCalendarController],
  providers: [
    DrizzleCalendarRepository,
    { provide: CALENDAR_REPOSITORY_TOKEN, useExisting: DrizzleCalendarRepository },
    DrizzleCalendarEventRepository,
    { provide: CALENDAR_EVENT_REPOSITORY_TOKEN, useExisting: DrizzleCalendarEventRepository },
    DrizzleCalendarLayerPrefRepository,
    {
      provide: CALENDAR_LAYER_PREF_REPOSITORY_TOKEN,
      useExisting: DrizzleCalendarLayerPrefRepository,
    },
    CalendarService,
    { provide: CALENDAR_FACADE_TOKEN, useClass: CalendarFacadeImpl },
  ],
  exports: [CALENDAR_FACADE_TOKEN],
})
export class CalendarModule {}
