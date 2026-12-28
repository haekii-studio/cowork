import type {
  CalendarAttendeeStatus,
  CalendarColorToken,
  CalendarLayerScopeType,
  CalendarVisibility,
} from "../domain/calendar-types";

export interface CalendarView {
  id: string;
  layerKey: string;
  scopeType: CalendarLayerScopeType;
  name: string;
  description: string;
  colorToken: CalendarColorToken;
  ownerUserId: string | null;
  teamId: string | null;
  sourceAppSlug: string | null;
  isDefault: boolean;
  isReadOnly: boolean;
  visible: boolean;
  canWrite: boolean;
  createdAt: string;
}

export interface CalendarAttendeeView {
  userId: string;
  displayName: string;
  email: string;
  status: CalendarAttendeeStatus;
}

export interface CalendarEventOccurrenceView {
  occurrenceId: string;
  eventId: string;
  calendarId: string;
  calendarName: string;
  scopeType: CalendarLayerScopeType;
  colorToken: CalendarColorToken;
  title: string;
  description: string;
  location: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timezone: string;
  rrule: string | null;
  isRecurring: boolean;
  visibility: CalendarVisibility;
  sourceAppSlug: string | null;
  externalId: string | null;
  deepLinkPath: string | null;
  isReadOnly: boolean;
  canEdit: boolean;
  createdBy: string | null;
  attendees: CalendarAttendeeView[];
  targetUserIds: string[];
  overlayUserId: string | null;
  overlayUserName: string | null;
}

export interface ImportCalendarIcsResultView {
  importedCount: number;
  skippedCount: number;
  errors: string[];
}

export interface FoundationCalendarEventView {
  eventId: string;
  calendarId: string;
  externalId: string;
  sourceAppSlug: string;
  title: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  deepLinkPath: string | null;
  created: boolean;
}
