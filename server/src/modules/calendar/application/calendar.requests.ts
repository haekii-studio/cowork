import { z } from "zod";
import { createZodDto, normalizeQueryList } from "../../../shared/web/zod-validation";

const colorTokenSchema = z.enum(["primary", "info", "warning", "success", "danger", "neutral"]);
const visibilitySchema = z.enum(["default", "public", "private"]);
const isoDateTimeSchema = z.string().datetime({ offset: true });
const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD 형식이어야 합니다.");

export const calendarIdParamSchema = z.string().uuid();
export const eventIdParamSchema = z.string().uuid();
export const externalEventIdParamSchema = z.string().trim().min(1).max(200);

export class CreateCalendarRequest extends createZodDto(
  z.object({
    scopeType: z.enum(["workspace", "team", "personal"]),
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(500).optional(),
    colorToken: colorTokenSchema.optional(),
    teamId: z.string().uuid().nullable().optional(),
  }),
) {}

export class UpdateCalendarRequest extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(500).optional(),
    colorToken: colorTokenSchema.optional(),
  }),
) {}

export class UpdateLayerPrefsRequest extends createZodDto(
  z.object({
    prefs: z
      .array(
        z.object({
          layerKey: z.string().trim().min(1).max(120),
          visible: z.boolean(),
          colorToken: colorTokenSchema.nullable().optional(),
        }),
      )
      .min(1)
      .max(200),
  }),
) {}

export class ListCalendarEventsQuery extends createZodDto(
  z.object({
    from: isoDateTimeSchema,
    to: isoDateTimeSchema,
    calendarIds: z
      .union([z.string(), z.array(z.string())])
      .optional()
      .transform((val) => normalizeQueryList(val)),
    includeHolidays: z
      .enum(["true", "false"])
      .optional()
      .transform((val) => (val === undefined ? undefined : val === "true")),
    overlayUserIds: z
      .union([z.string(), z.array(z.string())])
      .optional()
      .transform((val) => normalizeQueryList(val)),
  }),
) {}

export class CreateCalendarEventRequest extends createZodDto(
  z.object({
    calendarId: z.string().uuid(),
    title: z.string().trim().min(1).max(200),
    description: z.string().max(4000).optional(),
    location: z.string().max(300).optional(),
    startsAt: isoDateTimeSchema,
    endsAt: isoDateTimeSchema,
    allDay: z.boolean().optional(),
    timezone: z.string().trim().min(1).max(80).optional(),
    rrule: z.string().trim().max(500).nullable().optional(),
    colorToken: colorTokenSchema.nullable().optional(),
    visibility: visibilitySchema.optional(),
    deepLinkPath: z.string().trim().max(500).nullable().optional(),
    targetUserIds: z.array(z.string().uuid()).max(200).optional(),
    targetTeamIds: z.array(z.string().uuid()).max(50).optional(),
    attendeeUserIds: z.array(z.string().uuid()).max(200).optional(),
  }),
) {}

export class UpdateCalendarEventRequest extends createZodDto(
  z.object({
    calendarId: z.string().uuid().optional(),
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(4000).optional(),
    location: z.string().max(300).optional(),
    startsAt: isoDateTimeSchema.optional(),
    endsAt: isoDateTimeSchema.optional(),
    allDay: z.boolean().optional(),
    timezone: z.string().trim().min(1).max(80).optional(),
    rrule: z.string().trim().max(500).nullable().optional(),
    exdates: z.array(isoDateSchema).max(500).optional(),
    colorToken: colorTokenSchema.nullable().optional(),
    visibility: visibilitySchema.optional(),
    deepLinkPath: z.string().trim().max(500).nullable().optional(),
    targetUserIds: z.array(z.string().uuid()).max(200).optional(),
    targetTeamIds: z.array(z.string().uuid()).max(50).optional(),
    attendeeUserIds: z.array(z.string().uuid()).max(200).optional(),
  }),
) {}

export class DeleteCalendarEventQuery extends createZodDto(
  z.object({
    excludeDate: isoDateSchema.optional(),
  }),
) {}

export class UpdateRsvpRequest extends createZodDto(
  z.object({
    status: z.enum(["accepted", "declined", "tentative"]),
  }),
) {}

export class ExportCalendarIcsQuery extends createZodDto(
  z.object({
    calendarId: z.string().trim().min(1).max(120).optional(),
    from: isoDateTimeSchema.optional(),
    to: isoDateTimeSchema.optional(),
  }),
) {}

export class ImportCalendarIcsRequest extends createZodDto(
  z.object({
    calendarId: z.string().uuid(),
    icsText: z.string().min(1),
  }),
) {}

export class UpsertFoundationCalendarEventRequest extends createZodDto(
  z.object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(4000).optional(),
    location: z.string().max(300).optional(),
    startsAt: isoDateTimeSchema,
    endsAt: isoDateTimeSchema,
    allDay: z.boolean().optional(),
    timezone: z.string().trim().min(1).max(80).optional(),
    rrule: z.string().trim().max(500).nullable().optional(),
    colorToken: colorTokenSchema.nullable().optional(),
    deepLinkPath: z.string().trim().max(500).nullable().optional(),
    userIds: z.array(z.string().uuid()).max(200).optional(),
    teamIds: z.array(z.string().uuid()).max(50).optional(),
    calendarName: z.string().trim().min(1).max(100).optional(),
  }),
) {}
