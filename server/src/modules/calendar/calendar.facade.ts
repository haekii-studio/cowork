export interface CalendarFacade {
  listExternalCalendarCount(): Promise<number>;
}

export const CALENDAR_FACADE_TOKEN = Symbol("CALENDAR_FACADE");
