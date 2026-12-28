import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../shared/domain/clock";
import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import { BusinessException } from "../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import {
  IDENTITY_FACADE_TOKEN,
  type AuthPrincipal,
  type IdentityFacade,
  type OAuthAccessContext,
  type UserSummary,
} from "../../identity";
import { Calendar } from "../domain/calendar";
import { CalendarEvent } from "../domain/calendar-event";
import {
  CALENDAR_EVENT_REPOSITORY_TOKEN,
  type CalendarAttendeeRow,
  type CalendarEventRepository,
} from "../domain/calendar-event.repository";
import { CalendarIcsPolicy } from "../domain/calendar-ics.policy";
import { CalendarLayerPref } from "../domain/calendar-layer-pref";
import {
  CALENDAR_LAYER_PREF_REPOSITORY_TOKEN,
  type CalendarLayerPrefRepository,
} from "../domain/calendar-layer-pref.repository";
import { CalendarRRulePolicy } from "../domain/calendar-rrule.policy";
import {
  DEFAULT_CALENDAR_TIMEZONE,
  KR_HOLIDAYS_LAYER_KEY,
  type CalendarColorToken,
} from "../domain/calendar-types";
import { CALENDAR_REPOSITORY_TOKEN, type CalendarRepository } from "../domain/calendar.repository";
import { KoreanHolidayPolicy } from "../domain/korean-holiday.policy";
import { CalendarErrorCode } from "./calendar.error-code";
import type {
  CreateCalendarEventRequest,
  CreateCalendarRequest,
  ExportCalendarIcsQuery,
  ImportCalendarIcsRequest,
  ListCalendarEventsQuery,
  UpdateCalendarEventRequest,
  UpdateCalendarRequest,
  UpdateLayerPrefsRequest,
  UpdateRsvpRequest,
  UpsertFoundationCalendarEventRequest,
} from "./calendar.requests";
import type {
  CalendarEventOccurrenceView,
  CalendarView,
  FoundationCalendarEventView,
  ImportCalendarIcsResultView,
} from "./calendar.views";

@Injectable()
export class CalendarService {
  private static readonly MAX_OVERLAY_USERS = 20;
  private static readonly DEFAULT_EXPORT_LOOKBACK_DAYS = 180;
  private static readonly DEFAULT_EXPORT_LOOKAHEAD_DAYS = 185;
  private static readonly UUID_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  constructor(
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(CALENDAR_REPOSITORY_TOKEN) private readonly calendarRepo: CalendarRepository,
    @Inject(CALENDAR_EVENT_REPOSITORY_TOKEN) private readonly eventRepo: CalendarEventRepository,
    @Inject(CALENDAR_LAYER_PREF_REPOSITORY_TOKEN)
    private readonly layerPrefRepo: CalendarLayerPrefRepository,
    @Inject(IDENTITY_FACADE_TOKEN) private readonly identityFacade: IdentityFacade,
  ) {}

  async listCalendars(principal: AuthPrincipal): Promise<{ items: CalendarView[] }> {
    const teamIds = await this.identityFacade.listUserTeamIds(principal.userId);
    const now = this.clock.now();

    return this.tx.inWriteTx(async () => {
      await this.ensureDefaultCalendars(principal.userId, now);
      return this.buildCalendarLayerViews(principal, teamIds, now);
    });
  }

  async createCalendar(
    principal: AuthPrincipal,
    body: CreateCalendarRequest,
  ): Promise<CalendarView> {
    const isAdmin = CalendarService.isAdmin(principal);
    const teamIds = await this.identityFacade.listUserTeamIds(principal.userId);

    if (body.scopeType === "workspace" && !isAdmin) {
      throw new BusinessException(
        CalendarErrorCode.FORBIDDEN,
        "워크스페이스 캘린더는 소유자 또는 관리자만 생성할 수 있습니다.",
      );
    }

    if (body.scopeType === "team") {
      if (!body.teamId) {
        throw new DomainRuleViolation("팀 캘린더 생성 시 teamId는 필수입니다.", [
          { field: "teamId", message: "대상 팀을 선택하세요." },
        ]);
      }
      const allTeams = await this.identityFacade.listAllTeams();
      if (!allTeams.some((t) => t.id === body.teamId)) {
        throw new BusinessException(CalendarErrorCode.CALENDAR_NOT_FOUND, "대상 팀을 찾을 수 없습니다.");
      }
      if (!isAdmin && !teamIds.includes(body.teamId)) {
        throw new BusinessException(
          CalendarErrorCode.FORBIDDEN,
          "소속된 팀의 캘린더만 생성할 수 있습니다.",
        );
      }
    }

    const now = this.clock.now();
    const created = await this.tx.inWriteTx(async () => {
      if (body.scopeType === "team" && body.teamId) {
        const existingTeamCal = await this.calendarRepo.findByTeamId(body.teamId);
        if (existingTeamCal) {
          throw new BusinessException(
            CalendarErrorCode.CALENDAR_ALREADY_EXISTS,
            "해당 팀의 캘린더가 이미 존재합니다.",
          );
        }
      }

      const calendar = Calendar.create({
        id: crypto.randomUUID(),
        scopeType: body.scopeType,
        name: body.name,
        description: body.description,
        colorToken: body.colorToken ?? CalendarService.defaultColorForScope(body.scopeType),
        ownerUserId: body.scopeType === "personal" ? principal.userId : null,
        teamId: body.scopeType === "team" ? (body.teamId ?? null) : null,
        isDefault: false,
        isReadOnly: false,
        createdBy: principal.userId,
        now,
      });
      await this.calendarRepo.save(calendar);
      return calendar;
    });

    return CalendarService.toCalendarView(created, undefined, true);
  }

  async updateCalendar(
    principal: AuthPrincipal,
    calendarId: string,
    body: UpdateCalendarRequest,
  ): Promise<CalendarView> {
    const teamIds = await this.identityFacade.listUserTeamIds(principal.userId);
    const now = this.clock.now();

    const { calendar, pref } = await this.tx.inWriteTx(async () => {
      const existing = await this.calendarRepo.findById(calendarId);
      if (!existing) {
        throw new BusinessException(CalendarErrorCode.CALENDAR_NOT_FOUND);
      }
      CalendarService.assertCanWriteCalendar(existing, principal, teamIds);

      existing.update(
        {
          name: body.name,
          description: body.description,
          colorToken: body.colorToken,
        },
        now,
      );
      await this.calendarRepo.save(existing);

      const prefs = await this.layerPrefRepo.listByUserId(principal.userId);
      const matched = prefs.find((p) => p.layerKey === Calendar.layerKeyFor(existing.id));
      return { calendar: existing, pref: matched };
    });

    return CalendarService.toCalendarView(calendar, pref, true);
  }

  async deleteCalendar(principal: AuthPrincipal, calendarId: string): Promise<void> {
    const teamIds = await this.identityFacade.listUserTeamIds(principal.userId);
    const now = this.clock.now();

    await this.tx.inWriteTx(async () => {
      const existing = await this.calendarRepo.findById(calendarId);
      if (!existing) {
        throw new BusinessException(CalendarErrorCode.CALENDAR_NOT_FOUND);
      }
      if (existing.isReadOnly || existing.scopeType === "external") {
        throw new BusinessException(CalendarErrorCode.READ_ONLY);
      }
      if (!CalendarService.canWriteCalendar(existing, principal, teamIds)) {
        throw new BusinessException(CalendarErrorCode.FORBIDDEN);
      }
      if (existing.isDefault) {
        throw new BusinessException(CalendarErrorCode.CANNOT_DELETE_DEFAULT);
      }
      existing.softDelete(now);
      await this.calendarRepo.save(existing);
    });
  }

  async updateLayerPrefs(
    principal: AuthPrincipal,
    body: UpdateLayerPrefsRequest,
  ): Promise<{ items: CalendarView[] }> {
    const teamIds = await this.identityFacade.listUserTeamIds(principal.userId);
    const now = this.clock.now();

    return this.tx.inWriteTx(async () => {
      await this.ensureDefaultCalendars(principal.userId, now);
      const existingPrefs = await this.layerPrefRepo.listByUserId(principal.userId);
      const existingByKey = new Map(existingPrefs.map((p) => [p.layerKey, p]));
      const entities = body.prefs.map((item) => {
        const prev = existingByKey.get(item.layerKey.trim());
        // colorToken이 생략(undefined)되면 기존 색상을 유지하고, null 명시 시에만 초기화한다.
        const nextColor = item.colorToken === undefined ? (prev?.colorToken ?? null) : item.colorToken;
        return CalendarLayerPref.create({
          userId: principal.userId,
          layerKey: item.layerKey,
          visible: item.visible,
          colorToken: nextColor,
          now,
        });
      });
      await this.layerPrefRepo.upsertMany(entities);
      return this.buildCalendarLayerViews(principal, teamIds, now);
    });
  }

  async listEvents(
    principal: AuthPrincipal,
    query: ListCalendarEventsQuery,
  ): Promise<{ items: CalendarEventOccurrenceView[] }> {
    const from = new Date(query.from);
    const to = new Date(query.to);
    CalendarRRulePolicy.assertWindow(from, to);

    const isAdmin = CalendarService.isAdmin(principal);
    const teamIds = await this.identityFacade.listUserTeamIds(principal.userId);

    const filterTokens = new Set(query.calendarIds);
    const hasFilter = filterTokens.size > 0;
    const requestedOverlayIds = Array.from(
      new Set(
        query.overlayUserIds.filter(
          (uid) => uid !== principal.userId && CalendarService.UUID_RE.test(uid),
        ),
      ),
    ).slice(0, CalendarService.MAX_OVERLAY_USERS);

    const overlayUserMap =
      requestedOverlayIds.length > 0
        ? await this.identityFacade.findUsersByIds(requestedOverlayIds)
        : new Map<string, UserSummary>();
    const activeOverlayUsers = requestedOverlayIds
      .map((id) => overlayUserMap.get(id))
      .filter((u): u is UserSummary => Boolean(u && (u.isActive ?? true)));

    const data = await this.tx.inReadTx(async () => {
      const accessible = await this.calendarRepo.listAccessible({
        userId: principal.userId,
        teamIds,
        isAdmin,
      });
      const prefs = await this.layerPrefRepo.listByUserId(principal.userId);
      const prefByKey = new Map(prefs.map((p) => [p.layerKey, p]));

      const targetCalendars = accessible.filter((cal) => {
        if (!hasFilter) {
          return prefByKey.get(Calendar.layerKeyFor(cal.id))?.visible ?? true;
        }
        return filterTokens.has(cal.id) || filterTokens.has(Calendar.layerKeyFor(cal.id));
      });
      const calendarById = new Map(targetCalendars.map((c) => [c.id, c]));

      const events =
        targetCalendars.length > 0
          ? await this.eventRepo.listInWindowByCalendarIds({
              calendarIds: targetCalendars.map((c) => c.id),
              from,
              to,
            })
          : [];

      const visibleEvents = events.filter((event) => {
        const cal = calendarById.get(event.calendarId);
        if (!cal) return false;
        return CalendarService.isEventVisibleToPrincipal(event, cal, principal, teamIds, isAdmin);
      });

      const activeOverlayIds = activeOverlayUsers.map((u) => u.id);
      const overlayPersonalCalendars =
        activeOverlayIds.length > 0
          ? await this.calendarRepo.listPersonalByOwnerIds(activeOverlayIds)
          : [];
      const overlayRawEvents =
        activeOverlayIds.length > 0
          ? await this.eventRepo.listOverlayEvents({
              overlayUserIds: activeOverlayIds,
              from,
              to,
            })
          : [];

      const allEventIds = Array.from(
        new Set([...visibleEvents.map((e) => e.id), ...overlayRawEvents.map((e) => e.id)]),
      );
      const attendeesMap = await this.eventRepo.listAttendeesByEventIds(allEventIds);

      return {
        calendarById,
        prefByKey,
        visibleEvents,
        overlayPersonalCalendars,
        overlayRawEvents,
        attendeesMap,
      };
    });

    const attendeeUserIds = new Set<string>();
    for (const rows of data.attendeesMap.values()) {
      for (const row of rows) attendeeUserIds.add(row.userId);
    }
    const attendeeUsers =
      attendeeUserIds.size > 0
        ? await this.identityFacade.findUsersByIds(Array.from(attendeeUserIds))
        : new Map<string, UserSummary>();

    const items: CalendarEventOccurrenceView[] = [];

    // 1. 일반 접근 가능 캘린더 일정 전개
    for (const event of data.visibleEvents) {
      const cal = data.calendarById.get(event.calendarId);
      if (!cal) continue;
      const layerPref = data.prefByKey.get(Calendar.layerKeyFor(cal.id));
      const effectiveColor = event.colorToken ?? layerPref?.colorToken ?? cal.colorToken;
      const canEdit =
        !event.isReadOnly && CalendarService.canWriteCalendar(cal, principal, teamIds);
      const attendees = CalendarService.mapAttendees(
        data.attendeesMap.get(event.id) ?? [],
        attendeeUsers,
      );
      const spans = CalendarRRulePolicy.expand(event, from, to);

      for (const span of spans) {
        items.push({
          occurrenceId: span.occurrenceId,
          eventId: event.id,
          calendarId: cal.id,
          calendarName: cal.name,
          scopeType: cal.scopeType,
          colorToken: effectiveColor,
          title: event.title,
          description: event.description,
          location: event.location,
          startsAt: span.startsAt.toISOString(),
          endsAt: span.endsAt.toISOString(),
          allDay: event.allDay,
          timezone: event.timezone,
          rrule: event.rrule,
          isRecurring: Boolean(event.rrule),
          visibility: event.visibility,
          sourceAppSlug: event.sourceAppSlug ?? cal.sourceAppSlug,
          externalId: event.externalId,
          deepLinkPath: event.deepLinkPath,
          isReadOnly: event.isReadOnly || cal.isReadOnly,
          canEdit,
          createdBy: event.createdBy,
          attendees,
          targetUserIds: event.targetUserIdsJson,
          overlayUserId: null,
          overlayUserName: null,
        });
      }
    }

    // 2. 동료 일정 겹쳐보기 전개 (비공개 일정 절대 제외)
    if (activeOverlayUsers.length > 0 && data.overlayRawEvents.length > 0) {
      const overlayCalById = new Map(data.overlayPersonalCalendars.map((c) => [c.id, c]));
      for (const overlayUser of activeOverlayUsers) {
        for (const event of data.overlayRawEvents) {
          if (event.visibility === "private") continue;
          const personalCal = overlayCalById.get(event.calendarId);
          const attendeeRows = data.attendeesMap.get(event.id) ?? [];
          const isOwnedPersonal = personalCal?.ownerUserId === overlayUser.id;
          const isTargeted = event.targetUserIdsJson.includes(overlayUser.id);
          const isAttendee = attendeeRows.some((r) => r.userId === overlayUser.id);
          if (!isOwnedPersonal && !isTargeted && !isAttendee) continue;

          const baseCal = personalCal ?? data.calendarById.get(event.calendarId);
          const effectiveColor = event.colorToken ?? baseCal?.colorToken ?? "neutral";
          const attendees = CalendarService.mapAttendees(attendeeRows, attendeeUsers);
          const spans = CalendarRRulePolicy.expand(event, from, to);

          for (const span of spans) {
            items.push({
              occurrenceId: `${span.occurrenceId}:ov:${overlayUser.id}`,
              eventId: event.id,
              calendarId: event.calendarId,
              calendarName: baseCal?.name ?? `${overlayUser.displayName}의 캘린더`,
              scopeType: baseCal?.scopeType ?? "personal",
              colorToken: effectiveColor,
              title: event.title,
              description: event.description,
              location: event.location,
              startsAt: span.startsAt.toISOString(),
              endsAt: span.endsAt.toISOString(),
              allDay: event.allDay,
              timezone: event.timezone,
              rrule: event.rrule,
              isRecurring: Boolean(event.rrule),
              visibility: event.visibility,
              sourceAppSlug: event.sourceAppSlug,
              externalId: event.externalId,
              deepLinkPath: event.deepLinkPath,
              isReadOnly: true,
              canEdit: false,
              createdBy: event.createdBy,
              attendees,
              targetUserIds: event.targetUserIdsJson,
              overlayUserId: overlayUser.id,
              overlayUserName: overlayUser.displayName,
            });
          }
        }
      }
    }

    // 3. 대한민국 공휴일 내장 레이어
    const holidayPref = data.prefByKey.get(KR_HOLIDAYS_LAYER_KEY);
    const includeHolidays =
      query.includeHolidays === false
        ? false
        : query.includeHolidays === true
          ? true
          : hasFilter
            ? filterTokens.has(KR_HOLIDAYS_LAYER_KEY)
            : (holidayPref?.visible ?? true);
    if (includeHolidays) {
      const holidayColor = holidayPref?.colorToken ?? "danger";
      for (const holiday of KoreanHolidayPolicy.listInRange(from, to)) {
        items.push({
          occurrenceId: `holiday:${holiday.date}`,
          eventId: `holiday:${holiday.date}`,
          calendarId: KR_HOLIDAYS_LAYER_KEY,
          calendarName: KoreanHolidayPolicy.LAYER_NAME,
          scopeType: "holiday",
          colorToken: holidayColor,
          title: holiday.name,
          description: KoreanHolidayPolicy.LAYER_DESCRIPTION,
          location: "",
          startsAt: holiday.startsAt.toISOString(),
          endsAt: holiday.endsAt.toISOString(),
          allDay: true,
          timezone: DEFAULT_CALENDAR_TIMEZONE,
          rrule: null,
          isRecurring: false,
          visibility: "public",
          sourceAppSlug: null,
          externalId: holiday.date,
          deepLinkPath: null,
          isReadOnly: true,
          canEdit: false,
          createdBy: null,
          attendees: [],
          targetUserIds: [],
          overlayUserId: null,
          overlayUserName: null,
        });
      }
    }

    items.sort(
      (a, b) =>
        a.startsAt.localeCompare(b.startsAt) ||
        a.endsAt.localeCompare(b.endsAt) ||
        a.title.localeCompare(b.title, "ko"),
    );

    return { items };
  }

  async createEvent(
    principal: AuthPrincipal,
    body: CreateCalendarEventRequest,
  ): Promise<CalendarEventOccurrenceView> {
    const teamIds = await this.identityFacade.listUserTeamIds(principal.userId);
    const attendeeIds = Array.from(new Set(body.attendeeUserIds ?? []));
    const validUsersMap =
      attendeeIds.length > 0
        ? await this.identityFacade.findUsersByIds(attendeeIds)
        : new Map<string, UserSummary>();
    const now = this.clock.now();

    const { calendar, event, attendeeRows } = await this.tx.inWriteTx(async () => {
      const targetCalendar = await this.calendarRepo.findById(body.calendarId);
      if (!targetCalendar) {
        throw new BusinessException(CalendarErrorCode.CALENDAR_NOT_FOUND);
      }
      CalendarService.assertCanWriteCalendar(targetCalendar, principal, teamIds);

      const created = CalendarEvent.create({
        id: crypto.randomUUID(),
        calendarId: targetCalendar.id,
        title: body.title,
        description: body.description,
        location: body.location,
        startsAt: new Date(body.startsAt),
        endsAt: new Date(body.endsAt),
        allDay: body.allDay,
        timezone: body.timezone,
        rrule: body.rrule ?? null,
        colorToken: body.colorToken ?? null,
        visibility: body.visibility,
        deepLinkPath: body.deepLinkPath ?? null,
        targetUserIdsJson: body.targetUserIds ?? [],
        targetTeamIdsJson: body.targetTeamIds ?? [],
        isReadOnly: false,
        createdBy: principal.userId,
        now,
      });
      await this.eventRepo.save(created);

      const validAttendeeIds = attendeeIds.filter((uid) => validUsersMap.has(uid));
      for (const uid of validAttendeeIds) {
        await this.eventRepo.upsertAttendee(created.id, uid, "needs_action", now);
      }

      const rows: CalendarAttendeeRow[] = validAttendeeIds.map((uid) => ({
        eventId: created.id,
        userId: uid,
        status: "needs_action",
      }));
      return { calendar: targetCalendar, event: created, attendeeRows: rows };
    });

    return CalendarService.toSingleOccurrenceView(event, calendar, attendeeRows, validUsersMap, true);
  }

  async updateEvent(
    principal: AuthPrincipal,
    eventId: string,
    body: UpdateCalendarEventRequest,
  ): Promise<CalendarEventOccurrenceView> {
    const teamIds = await this.identityFacade.listUserTeamIds(principal.userId);
    const requestedAttendeeIds =
      body.attendeeUserIds !== undefined ? Array.from(new Set(body.attendeeUserIds)) : undefined;
    const validAttendeeUsersMap =
      requestedAttendeeIds && requestedAttendeeIds.length > 0
        ? await this.identityFacade.findUsersByIds(requestedAttendeeIds)
        : new Map<string, UserSummary>();
    const now = this.clock.now();

    const { calendar, event, attendeeRows } = await this.tx.inWriteTx(async () => {
      const existing = await this.eventRepo.findById(eventId);
      if (!existing) {
        throw new BusinessException(CalendarErrorCode.EVENT_NOT_FOUND);
      }
      const sourceCal = await this.calendarRepo.findById(existing.calendarId);
      if (!sourceCal) {
        throw new BusinessException(CalendarErrorCode.CALENDAR_NOT_FOUND);
      }
      if (existing.isReadOnly) {
        throw new BusinessException(CalendarErrorCode.READ_ONLY);
      }
      CalendarService.assertCanWriteCalendar(sourceCal, principal, teamIds);

      let targetCal = sourceCal;
      if (body.calendarId && body.calendarId !== existing.calendarId) {
        const foundTarget = await this.calendarRepo.findById(body.calendarId);
        if (!foundTarget) {
          throw new BusinessException(CalendarErrorCode.CALENDAR_NOT_FOUND);
        }
        CalendarService.assertCanWriteCalendar(foundTarget, principal, teamIds);
        targetCal = foundTarget;
      }

      existing.update(
        {
          calendarId: targetCal.id,
          title: body.title,
          description: body.description,
          location: body.location,
          startsAt: body.startsAt ? new Date(body.startsAt) : undefined,
          endsAt: body.endsAt ? new Date(body.endsAt) : undefined,
          allDay: body.allDay,
          timezone: body.timezone,
          rrule: body.rrule,
          exdatesJson: body.exdates,
          colorToken: body.colorToken,
          visibility: body.visibility,
          deepLinkPath: body.deepLinkPath,
          targetUserIdsJson: body.targetUserIds,
          targetTeamIdsJson: body.targetTeamIds,
        },
        now,
      );
      await this.eventRepo.save(existing);

      if (requestedAttendeeIds !== undefined) {
        const validAttendeeIds = requestedAttendeeIds.filter((uid) =>
          validAttendeeUsersMap.has(uid),
        );
        await this.eventRepo.syncAttendees(existing.id, validAttendeeIds, now);
      }

      const attendeesMap = await this.eventRepo.listAttendeesByEventIds([existing.id]);
      return {
        calendar: targetCal,
        event: existing,
        attendeeRows: attendeesMap.get(existing.id) ?? [],
      };
    });

    const userMap =
      attendeeRows.length > 0
        ? await this.identityFacade.findUsersByIds(attendeeRows.map((r) => r.userId))
        : new Map<string, UserSummary>();

    return CalendarService.toSingleOccurrenceView(event, calendar, attendeeRows, userMap, true);
  }

  async deleteEvent(
    principal: AuthPrincipal,
    eventId: string,
    excludeDate?: string,
  ): Promise<void> {
    const teamIds = await this.identityFacade.listUserTeamIds(principal.userId);
    const now = this.clock.now();

    await this.tx.inWriteTx(async () => {
      const existing = await this.eventRepo.findById(eventId);
      if (!existing) {
        throw new BusinessException(CalendarErrorCode.EVENT_NOT_FOUND);
      }
      const cal = await this.calendarRepo.findById(existing.calendarId);
      if (!cal) {
        throw new BusinessException(CalendarErrorCode.CALENDAR_NOT_FOUND);
      }
      if (existing.isReadOnly) {
        throw new BusinessException(CalendarErrorCode.READ_ONLY);
      }
      CalendarService.assertCanWriteCalendar(cal, principal, teamIds);

      if (excludeDate) {
        existing.excludeDate(excludeDate, now);
      } else {
        existing.softDelete(now);
      }
      await this.eventRepo.save(existing);
    });
  }

  async updateRsvp(
    principal: AuthPrincipal,
    eventId: string,
    body: UpdateRsvpRequest,
  ): Promise<CalendarEventOccurrenceView> {
    const isAdmin = CalendarService.isAdmin(principal);
    const teamIds = await this.identityFacade.listUserTeamIds(principal.userId);
    const now = this.clock.now();

    const { calendar, event, attendeeRows } = await this.tx.inWriteTx(async () => {
      const existing = await this.eventRepo.findById(eventId);
      if (!existing) {
        throw new BusinessException(CalendarErrorCode.EVENT_NOT_FOUND);
      }
      const cal = await this.calendarRepo.findById(existing.calendarId);
      if (!cal) {
        throw new BusinessException(CalendarErrorCode.CALENDAR_NOT_FOUND);
      }
      const existingAttendeesMap = await this.eventRepo.listAttendeesByEventIds([existing.id]);
      const isInvited = (existingAttendeesMap.get(existing.id) ?? []).some(
        (row) => row.userId === principal.userId,
      );
      const canReadCalendar = CalendarService.canReadCalendar(cal, principal, teamIds);
      const canReadEvent = CalendarService.isEventVisibleToPrincipal(
        existing,
        cal,
        principal,
        teamIds,
        isAdmin,
      );
      if (!isInvited && (!canReadCalendar || !canReadEvent)) {
        throw new BusinessException(CalendarErrorCode.FORBIDDEN);
      }

      await this.eventRepo.upsertAttendee(existing.id, principal.userId, body.status, now);
      const attendeesMap = await this.eventRepo.listAttendeesByEventIds([existing.id]);
      return { calendar: cal, event: existing, attendeeRows: attendeesMap.get(existing.id) ?? [] };
    });

    const userMap =
      attendeeRows.length > 0
        ? await this.identityFacade.findUsersByIds(attendeeRows.map((r) => r.userId))
        : new Map<string, UserSummary>();
    const canEdit =
      !event.isReadOnly && CalendarService.canWriteCalendar(calendar, principal, teamIds);

    return CalendarService.toSingleOccurrenceView(event, calendar, attendeeRows, userMap, canEdit);
  }

  async exportIcs(principal: AuthPrincipal, query: ExportCalendarIcsQuery): Promise<string> {
    const now = this.clock.now();
    const from = query.from
      ? new Date(query.from)
      : new Date(now.getTime() - CalendarService.DEFAULT_EXPORT_LOOKBACK_DAYS * 86_400_000);
    const to = query.to
      ? new Date(query.to)
      : new Date(now.getTime() + CalendarService.DEFAULT_EXPORT_LOOKAHEAD_DAYS * 86_400_000);
    CalendarRRulePolicy.assertWindow(from, to);

    if (query.calendarId === KR_HOLIDAYS_LAYER_KEY) {
      const holidays = KoreanHolidayPolicy.listInRange(from, to).map((h) => ({
        id: `holiday-${h.date}`,
        title: h.name,
        description: KoreanHolidayPolicy.LAYER_DESCRIPTION,
        location: "",
        startsAt: h.startsAt,
        endsAt: h.endsAt,
        allDay: true,
        rrule: null,
        exdatesJson: [] as string[],
      }));
      return CalendarIcsPolicy.serialize(KoreanHolidayPolicy.LAYER_NAME, holidays, now);
    }

    const isAdmin = CalendarService.isAdmin(principal);
    const teamIds = await this.identityFacade.listUserTeamIds(principal.userId);

    const { calendarName, events } = await this.tx.inReadTx(async () => {
      if (query.calendarId) {
        if (!CalendarService.UUID_RE.test(query.calendarId)) {
          throw new BusinessException(CalendarErrorCode.CALENDAR_NOT_FOUND);
        }
        const cal = await this.calendarRepo.findById(query.calendarId);
        if (!cal) {
          throw new BusinessException(CalendarErrorCode.CALENDAR_NOT_FOUND);
        }
        if (!CalendarService.canReadCalendar(cal, principal, teamIds)) {
          throw new BusinessException(CalendarErrorCode.FORBIDDEN);
        }
        const found = await this.eventRepo.listInWindowByCalendarIds({
          calendarIds: [cal.id],
          from,
          to,
        });
        return {
          calendarName: cal.name,
          events: found.filter((e) =>
            CalendarService.isEventVisibleToPrincipal(e, cal, principal, teamIds, isAdmin),
          ),
        };
      }

      const accessible = await this.calendarRepo.listAccessible({
        userId: principal.userId,
        teamIds,
        isAdmin,
      });
      const calById = new Map(accessible.map((c) => [c.id, c]));
      const found = await this.eventRepo.listInWindowByCalendarIds({
        calendarIds: accessible.map((c) => c.id),
        from,
        to,
      });
      return {
        calendarName: "Cowork 통합 캘린더",
        events: found.filter((e) => {
          const cal = calById.get(e.calendarId);
          return (
            cal && CalendarService.isEventVisibleToPrincipal(e, cal, principal, teamIds, isAdmin)
          );
        }),
      };
    });

    return CalendarIcsPolicy.serialize(calendarName, events, now);
  }

  async importIcs(
    principal: AuthPrincipal,
    body: ImportCalendarIcsRequest,
  ): Promise<ImportCalendarIcsResultView> {
    const teamIds = await this.identityFacade.listUserTeamIds(principal.userId);
    const parsed = CalendarIcsPolicy.parse(body.icsText);
    const now = this.clock.now();

    const errors = [...parsed.errors];
    let skippedCount = parsed.skippedCount;

    const importedCount = await this.tx.inWriteTx(async () => {
      const cal = await this.calendarRepo.findById(body.calendarId);
      if (!cal) {
        throw new BusinessException(CalendarErrorCode.CALENDAR_NOT_FOUND);
      }
      CalendarService.assertCanWriteCalendar(cal, principal, teamIds);

      const toSave: CalendarEvent[] = [];
      for (let i = 0; i < parsed.events.length; i += 1) {
        const item = parsed.events[i]!;
        try {
          toSave.push(
            CalendarEvent.create({
              id: crypto.randomUUID(),
              calendarId: cal.id,
              title: item.title,
              description: item.description,
              location: item.location,
              startsAt: item.startsAt,
              endsAt: item.endsAt,
              allDay: item.allDay,
              timezone: item.timezone,
              rrule: item.rrule,
              exdatesJson: item.exdatesJson,
              visibility: "default",
              isReadOnly: false,
              createdBy: principal.userId,
              now,
            }),
          );
        } catch (err) {
          skippedCount += 1;
          const msg = err instanceof Error ? err.message : "일정 검증 실패";
          errors.push(`#${i + 1}: ${msg}`);
        }
      }

      if (toSave.length > 0) {
        await this.eventRepo.saveMany(toSave);
      }
      return toSave.length;
    });

    return { importedCount, skippedCount, errors };
  }

  async upsertFromFoundation(
    oauth: OAuthAccessContext,
    rawExternalId: string,
    body: UpsertFoundationCalendarEventRequest,
  ): Promise<FoundationCalendarEventView> {
    const externalId = rawExternalId.trim();
    if (!externalId) {
      throw new DomainRuleViolation("externalId는 비어 있을 수 없습니다.");
    }
    const appSlug = oauth.appSlug.trim().toLowerCase();
    const now = this.clock.now();

    return this.tx.inWriteTx(async () => {
      const ensured = await this.calendarRepo.ensureExternal(
        Calendar.create({
          id: crypto.randomUUID(),
          scopeType: "external",
          name: body.calendarName?.trim() || appSlug,
          description: `${appSlug} 연동 일정`,
          colorToken: body.colorToken ?? "warning",
          sourceAppSlug: appSlug,
          isDefault: false,
          isReadOnly: true,
          createdBy: oauth.userId,
          now,
        }),
      );

      if (body.calendarName && ensured.name !== body.calendarName.trim()) {
        ensured.update({ name: body.calendarName.trim() }, now);
        await this.calendarRepo.save(ensured);
      }

      const existing = await this.eventRepo.findByCalendarAndExternalId(ensured.id, externalId);
      if (existing) {
        existing.update(
          {
            title: body.title,
            description: body.description ?? "",
            location: body.location ?? "",
            startsAt: new Date(body.startsAt),
            endsAt: new Date(body.endsAt),
            allDay: Boolean(body.allDay),
            timezone: body.timezone ?? DEFAULT_CALENDAR_TIMEZONE,
            rrule: body.rrule ?? null,
            colorToken: body.colorToken ?? null,
            deepLinkPath: body.deepLinkPath ?? null,
            targetUserIdsJson: body.userIds ?? [],
            targetTeamIdsJson: body.teamIds ?? [],
          },
          now,
        );
        await this.eventRepo.save(existing);

        return {
          eventId: existing.id,
          calendarId: ensured.id,
          externalId,
          sourceAppSlug: appSlug,
          title: existing.title,
          startsAt: existing.startsAt.toISOString(),
          endsAt: existing.endsAt.toISOString(),
          allDay: existing.allDay,
          deepLinkPath: existing.deepLinkPath,
          created: false,
        };
      }

      const created = CalendarEvent.create({
        id: crypto.randomUUID(),
        calendarId: ensured.id,
        externalId,
        title: body.title,
        description: body.description,
        location: body.location,
        startsAt: new Date(body.startsAt),
        endsAt: new Date(body.endsAt),
        allDay: body.allDay,
        timezone: body.timezone,
        rrule: body.rrule ?? null,
        colorToken: body.colorToken ?? null,
        visibility: "default",
        sourceAppSlug: appSlug,
        deepLinkPath: body.deepLinkPath ?? null,
        targetUserIdsJson: body.userIds ?? [],
        targetTeamIdsJson: body.teamIds ?? [],
        isReadOnly: true,
        createdBy: oauth.userId,
        now,
      });
      await this.eventRepo.save(created);

      return {
        eventId: created.id,
        calendarId: ensured.id,
        externalId,
        sourceAppSlug: appSlug,
        title: created.title,
        startsAt: created.startsAt.toISOString(),
        endsAt: created.endsAt.toISOString(),
        allDay: created.allDay,
        deepLinkPath: created.deepLinkPath,
        created: true,
      };
    });
  }

  async deleteFromFoundation(oauth: OAuthAccessContext, rawExternalId: string): Promise<void> {
    const externalId = rawExternalId.trim();
    const appSlug = oauth.appSlug.trim().toLowerCase();
    const now = this.clock.now();

    await this.tx.inWriteTx(async () => {
      const calendar = await this.calendarRepo.findBySourceAppSlug(appSlug);
      if (!calendar) {
        throw new BusinessException(CalendarErrorCode.EVENT_NOT_FOUND);
      }
      const existing = await this.eventRepo.findByCalendarAndExternalId(calendar.id, externalId);
      if (!existing) {
        throw new BusinessException(CalendarErrorCode.EVENT_NOT_FOUND);
      }
      existing.softDelete(now);
      await this.eventRepo.save(existing);
    });
  }

  async countExternalCalendars(): Promise<number> {
    return this.tx.inReadTx(async () => {
      const list = await this.calendarRepo.listAccessible({
        userId: "",
        teamIds: [],
        isAdmin: false,
      });
      return list.filter((c) => c.scopeType === "external").length;
    });
  }

  private async ensureDefaultCalendars(userId: string, now: Date): Promise<void> {
    await this.calendarRepo.ensureDefaultWorkspace(
      Calendar.create({
        id: crypto.randomUUID(),
        scopeType: "workspace",
        name: "워크스페이스 캘린더",
        description: "워크스페이스 공통 일정",
        colorToken: "primary",
        isDefault: true,
        isReadOnly: false,
        createdBy: userId,
        now,
      }),
    );

    await this.calendarRepo.ensureDefaultPersonal(
      Calendar.create({
        id: crypto.randomUUID(),
        scopeType: "personal",
        name: "내 캘린더",
        description: "개인 일정",
        colorToken: "info",
        ownerUserId: userId,
        isDefault: true,
        isReadOnly: false,
        createdBy: userId,
        now,
      }),
    );
  }

  private async buildCalendarLayerViews(
    principal: AuthPrincipal,
    teamIds: ReadonlyArray<string>,
    now: Date,
  ): Promise<{ items: CalendarView[] }> {
    const isAdmin = CalendarService.isAdmin(principal);
    const accessible = await this.calendarRepo.listAccessible({
      userId: principal.userId,
      teamIds,
      isAdmin,
    });
    const prefs = await this.layerPrefRepo.listByUserId(principal.userId);
    const prefByKey = new Map(prefs.map((p) => [p.layerKey, p]));

    const items: CalendarView[] = accessible.map((cal) =>
      CalendarService.toCalendarView(
        cal,
        prefByKey.get(Calendar.layerKeyFor(cal.id)),
        CalendarService.canWriteCalendar(cal, principal, teamIds),
      ),
    );

    const holidayPref = prefByKey.get(KR_HOLIDAYS_LAYER_KEY);
    items.push({
      id: KR_HOLIDAYS_LAYER_KEY,
      layerKey: KR_HOLIDAYS_LAYER_KEY,
      scopeType: "holiday",
      name: KoreanHolidayPolicy.LAYER_NAME,
      description: KoreanHolidayPolicy.LAYER_DESCRIPTION,
      colorToken: holidayPref?.colorToken ?? "danger",
      ownerUserId: null,
      teamId: null,
      sourceAppSlug: null,
      isDefault: false,
      isReadOnly: true,
      visible: holidayPref?.visible ?? true,
      canWrite: false,
      createdAt: now.toISOString(),
    });

    return { items };
  }

  private static isAdmin(principal: AuthPrincipal): boolean {
    return principal.role === "owner" || principal.role === "admin";
  }

  private static canReadCalendar(
    cal: Calendar,
    principal: AuthPrincipal,
    teamIds: ReadonlyArray<string>,
  ): boolean {
    if (cal.scopeType === "workspace" || cal.scopeType === "external") return true;
    if (cal.scopeType === "personal") return cal.ownerUserId === principal.userId;
    if (cal.scopeType === "team") {
      return (
        CalendarService.isAdmin(principal) ||
        (cal.teamId !== null && teamIds.includes(cal.teamId))
      );
    }
    return false;
  }

  private static canWriteCalendar(
    cal: Calendar,
    principal: AuthPrincipal,
    teamIds: ReadonlyArray<string>,
  ): boolean {
    if (cal.isReadOnly || cal.scopeType === "external") return false;
    if (cal.scopeType === "workspace") return CalendarService.isAdmin(principal);
    if (cal.scopeType === "personal") return cal.ownerUserId === principal.userId;
    if (cal.scopeType === "team") {
      return (
        CalendarService.isAdmin(principal) ||
        (cal.teamId !== null && teamIds.includes(cal.teamId))
      );
    }
    return false;
  }

  private static assertCanWriteCalendar(
    cal: Calendar,
    principal: AuthPrincipal,
    teamIds: ReadonlyArray<string>,
  ): void {
    if (cal.isReadOnly || cal.scopeType === "external") {
      throw new BusinessException(CalendarErrorCode.READ_ONLY);
    }
    if (!CalendarService.canWriteCalendar(cal, principal, teamIds)) {
      throw new BusinessException(CalendarErrorCode.FORBIDDEN);
    }
  }

  private static isEventVisibleToPrincipal(
    event: CalendarEvent,
    cal: Calendar,
    principal: AuthPrincipal,
    teamIds: ReadonlyArray<string>,
    isAdmin: boolean,
  ): boolean {
    if (cal.scopeType === "external") {
      const hasTargets =
        event.targetUserIdsJson.length > 0 || event.targetTeamIdsJson.length > 0;
      if (!hasTargets || isAdmin) return true;
      if (event.targetUserIdsJson.includes(principal.userId)) return true;
      if (event.targetTeamIdsJson.some((tid) => teamIds.includes(tid))) return true;
      return false;
    }
    if (cal.scopeType === "personal" && cal.ownerUserId !== principal.userId) {
      return false;
    }
    return true;
  }

  private static defaultColorForScope(scope: "workspace" | "team" | "personal"): CalendarColorToken {
    if (scope === "workspace") return "primary";
    if (scope === "team") return "success";
    return "info";
  }

  private static toCalendarView(
    cal: Calendar,
    pref: CalendarLayerPref | undefined,
    canWrite: boolean,
  ): CalendarView {
    return {
      id: cal.id,
      layerKey: Calendar.layerKeyFor(cal.id),
      scopeType: cal.scopeType,
      name: cal.name,
      description: cal.description,
      colorToken: pref?.colorToken ?? cal.colorToken,
      ownerUserId: cal.ownerUserId,
      teamId: cal.teamId,
      sourceAppSlug: cal.sourceAppSlug,
      isDefault: cal.isDefault,
      isReadOnly: cal.isReadOnly,
      visible: pref?.visible ?? true,
      canWrite,
      createdAt: cal.createdAt.toISOString(),
    };
  }

  private static mapAttendees(
    rows: ReadonlyArray<CalendarAttendeeRow>,
    users: Map<string, UserSummary>,
  ) {
    return rows.map((row) => {
      const user = users.get(row.userId);
      return {
        userId: row.userId,
        displayName: user?.displayName ?? "알 수 없는 멤버",
        email: user?.email ?? "",
        status: row.status,
      };
    });
  }

  private static toSingleOccurrenceView(
    event: CalendarEvent,
    cal: Calendar,
    attendeeRows: ReadonlyArray<CalendarAttendeeRow>,
    users: Map<string, UserSummary>,
    canEdit: boolean,
  ): CalendarEventOccurrenceView {
    return {
      occurrenceId: event.id,
      eventId: event.id,
      calendarId: cal.id,
      calendarName: cal.name,
      scopeType: cal.scopeType,
      colorToken: event.colorToken ?? cal.colorToken,
      title: event.title,
      description: event.description,
      location: event.location,
      startsAt: event.startsAt.toISOString(),
      endsAt: event.endsAt.toISOString(),
      allDay: event.allDay,
      timezone: event.timezone,
      rrule: event.rrule,
      isRecurring: Boolean(event.rrule),
      visibility: event.visibility,
      sourceAppSlug: event.sourceAppSlug ?? cal.sourceAppSlug,
      externalId: event.externalId,
      deepLinkPath: event.deepLinkPath,
      isReadOnly: event.isReadOnly || cal.isReadOnly,
      canEdit,
      createdBy: event.createdBy,
      attendees: CalendarService.mapAttendees(attendeeRows, users),
      targetUserIds: event.targetUserIdsJson,
      overlayUserId: null,
      overlayUserName: null,
    };
  }
}
