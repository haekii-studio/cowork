import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "vitest";
import type { Clock } from "../src/shared/domain/clock";
import { DomainRuleViolation } from "../src/shared/domain/domain-rule-violation";
import { BusinessException } from "../src/shared/error/business-exception";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import {
  CreateCalendarRequest,
} from "../src/modules/calendar/application/calendar.requests";
import { CalendarService } from "../src/modules/calendar/application/calendar.service";
import { FoundationCalendarController } from "../src/modules/calendar/application/foundation-calendar.controller";
import { Calendar } from "../src/modules/calendar/domain/calendar";
import { CalendarDeepLinkPolicy } from "../src/modules/calendar/domain/calendar-deep-link.policy";
import { CalendarEvent } from "../src/modules/calendar/domain/calendar-event";
import type {
  CalendarAttendeeRow,
  CalendarEventRepository,
} from "../src/modules/calendar/domain/calendar-event.repository";
import { CalendarIcsPolicy } from "../src/modules/calendar/domain/calendar-ics.policy";
import type { CalendarLayerPref } from "../src/modules/calendar/domain/calendar-layer-pref";
import type { CalendarLayerPrefRepository } from "../src/modules/calendar/domain/calendar-layer-pref.repository";
import { CalendarRRulePolicy } from "../src/modules/calendar/domain/calendar-rrule.policy";
import { KR_HOLIDAYS_LAYER_KEY } from "../src/modules/calendar/domain/calendar-types";
import type { CalendarRepository } from "../src/modules/calendar/domain/calendar.repository";
import { KoreanHolidayPolicy } from "../src/modules/calendar/domain/korean-holiday.policy";
import { OAuthScopeGuard } from "../src/modules/identity/application/oauth-scope.guard";
import type {
  AuthPrincipal,
  IdentityFacade,
  OAuthAccessContext,
  TeamSummary,
  UserSummary,
} from "../src/modules/identity";

const NOW = new Date("2026-06-01T09:00:00.000Z");

const ADMIN_ID = "00000000-0000-4000-8000-000000000001";
const ALICE_ID = "00000000-0000-4000-8000-000000000002";
const BOB_ID = "00000000-0000-4000-8000-000000000003";
const INACTIVE_ID = "00000000-0000-4000-8000-000000000004";
const TEAM_DEV_ID = "00000000-0000-4000-8000-000000000010";
const TEAM_OPS_ID = "00000000-0000-4000-8000-000000000020";

const adminPrincipal: AuthPrincipal = {
  userId: ADMIN_ID,
  email: "admin@example.org",
  displayName: "관리자",
  role: "admin",
  authType: "session",
  scopes: [],
  allowedProjectIds: null,
};

const alicePrincipal: AuthPrincipal = {
  userId: ALICE_ID,
  email: "alice@example.org",
  displayName: "앨리스",
  role: "member",
  authType: "session",
  scopes: [],
  allowedProjectIds: null,
};

const bobPrincipal: AuthPrincipal = {
  userId: BOB_ID,
  email: "bob@example.org",
  displayName: "밥",
  role: "member",
  authType: "session",
  scopes: [],
  allowedProjectIds: null,
};

function makeOAuthContext(appSlug: string, scopes: OAuthAccessContext["scopes"]): OAuthAccessContext {
  return {
    tokenId: "tok-1",
    grantId: "grant-1",
    clientId: `client-${appSlug}`,
    appSlug,
    userId: alicePrincipal.userId,
    email: alicePrincipal.email,
    displayName: alicePrincipal.displayName,
    title: "",
    role: "member",
    roleIds: [],
    roles: [],
    permissions: [],
    primaryTeamId: TEAM_DEV_ID,
    primaryTeamSlug: "dev",
    teamIds: [TEAM_DEV_ID],
    groups: [],
    scopes,
    allowedProjectIds: null,
  };
}

function createHarness() {
  const calendarStore = new Map<string, Calendar>();
  const eventStore = new Map<string, CalendarEvent>();
  const attendeeStore = new Map<string, CalendarAttendeeRow>();
  const prefStore = new Map<string, CalendarLayerPref>();

  const users = new Map<string, UserSummary>([
    [ADMIN_ID, { id: ADMIN_ID, email: "admin@example.org", displayName: "관리자", role: "admin", isActive: true }],
    [ALICE_ID, { id: ALICE_ID, email: "alice@example.org", displayName: "앨리스", role: "member", isActive: true }],
    [BOB_ID, { id: BOB_ID, email: "bob@example.org", displayName: "밥", role: "member", isActive: true }],
    [INACTIVE_ID, { id: INACTIVE_ID, email: "old@example.org", displayName: "비활성", role: "member", isActive: false }],
  ]);

  const userTeams = new Map<string, string[]>([
    [ADMIN_ID, [TEAM_DEV_ID, TEAM_OPS_ID]],
    [ALICE_ID, [TEAM_DEV_ID]],
    [BOB_ID, [TEAM_OPS_ID]],
  ]);

  const allTeams: TeamSummary[] = [
    { id: TEAM_DEV_ID, slug: "dev", name: "제품팀" },
    { id: TEAM_OPS_ID, slug: "ops", name: "운영팀" },
  ];

  const tx: TxManager = {
    inReadTx: (fn) => fn(),
    inWriteTx: (fn) => fn(),
    current: () => ({}) as never,
  };
  const clock: Clock = { now: () => NOW };

  const calendarRepo: CalendarRepository = {
    findById: async (id) => {
      const cal = calendarStore.get(id);
      return cal && cal.deletedAt === null ? cal : null;
    },
    findDefaultWorkspace: async () =>
      [...calendarStore.values()].find(
        (c) => c.scopeType === "workspace" && c.isDefault && c.deletedAt === null,
      ) ?? null,
    findDefaultPersonal: async (userId) =>
      [...calendarStore.values()].find(
        (c) =>
          c.scopeType === "personal" &&
          c.ownerUserId === userId &&
          c.isDefault &&
          c.deletedAt === null,
      ) ?? null,
    findBySourceAppSlug: async (slug) =>
      [...calendarStore.values()].find(
        (c) => c.sourceAppSlug === slug.trim().toLowerCase() && c.deletedAt === null,
      ) ?? null,
    findByTeamId: async (teamId) =>
      [...calendarStore.values()].find(
        (c) => c.scopeType === "team" && c.teamId === teamId && c.deletedAt === null,
      ) ?? null,
    listAccessible: async ({ userId, teamIds, isAdmin }) =>
      [...calendarStore.values()].filter((c) => {
        if (c.deletedAt !== null) return false;
        if (c.scopeType === "workspace" || c.scopeType === "external") return true;
        if (c.scopeType === "personal") return Boolean(userId) && c.ownerUserId === userId;
        if (c.scopeType === "team") {
          return isAdmin || (c.teamId !== null && teamIds.includes(c.teamId));
        }
        return false;
      }),
    listPersonalByOwnerIds: async (ownerIds) =>
      [...calendarStore.values()].filter(
        (c) =>
          c.deletedAt === null &&
          c.scopeType === "personal" &&
          c.ownerUserId !== null &&
          ownerIds.includes(c.ownerUserId),
      ),
    ensureDefaultWorkspace: async (cal) => {
      const existing = await calendarRepo.findDefaultWorkspace();
      if (existing) return existing;
      calendarStore.set(cal.id, cal);
      return cal;
    },
    ensureDefaultPersonal: async (cal) => {
      const existing = cal.ownerUserId
        ? await calendarRepo.findDefaultPersonal(cal.ownerUserId)
        : null;
      if (existing) return existing;
      calendarStore.set(cal.id, cal);
      return cal;
    },
    ensureExternal: async (cal) => {
      const existing = cal.sourceAppSlug
        ? await calendarRepo.findBySourceAppSlug(cal.sourceAppSlug)
        : null;
      if (existing) return existing;
      calendarStore.set(cal.id, cal);
      return cal;
    },
    save: async (cal) => {
      calendarStore.set(cal.id, cal);
    },
  };

  const eventRepo: CalendarEventRepository = {
    findById: async (id) => {
      const ev = eventStore.get(id);
      return ev && ev.deletedAt === null ? ev : null;
    },
    findByCalendarAndExternalId: async (calendarId, externalId) =>
      [...eventStore.values()].find(
        (e) =>
          e.deletedAt === null && e.calendarId === calendarId && e.externalId === externalId,
      ) ?? null,
    listInWindowByCalendarIds: async ({ calendarIds, from, to }) =>
      [...eventStore.values()].filter(
        (e) =>
          e.deletedAt === null &&
          calendarIds.includes(e.calendarId) &&
          ((e.startsAt < to && e.endsAt > from) || (e.rrule !== null && e.startsAt <= to)),
      ),
    listOverlayEvents: async ({ overlayUserIds, from, to }) => {
      const personalCalIds = new Set(
        [...calendarStore.values()]
          .filter(
            (c) =>
              c.deletedAt === null &&
              c.scopeType === "personal" &&
              c.ownerUserId !== null &&
              overlayUserIds.includes(c.ownerUserId),
          )
          .map((c) => c.id),
      );
      return [...eventStore.values()].filter((e) => {
        if (e.deletedAt !== null || e.visibility === "private") return false;
        const cal = calendarStore.get(e.calendarId);
        if (!cal || cal.deletedAt !== null) return false;
        const inWindow =
          (e.startsAt < to && e.endsAt > from) || (e.rrule !== null && e.startsAt <= to);
        if (!inWindow) return false;
        const ownedPersonal = personalCalIds.has(e.calendarId);
        const targeted = e.targetUserIdsJson.some((id) => overlayUserIds.includes(id));
        const attended = [...attendeeStore.values()].some(
          (row) => row.eventId === e.id && overlayUserIds.includes(row.userId),
        );
        return ownedPersonal || targeted || attended;
      });
    },
    save: async (ev) => {
      eventStore.set(ev.id, ev);
    },
    saveMany: async (evs) => {
      for (const ev of evs) eventStore.set(ev.id, ev);
    },
    upsertAttendee: async (eventId, userId, status) => {
      attendeeStore.set(`${eventId}:${userId}`, { eventId, userId, status });
    },
    syncAttendees: async (eventId, userIds) => {
      const keep = new Set(userIds);
      for (const [key, row] of attendeeStore.entries()) {
        if (row.eventId === eventId && !keep.has(row.userId)) {
          attendeeStore.delete(key);
        }
      }
      for (const userId of keep) {
        const key = `${eventId}:${userId}`;
        if (!attendeeStore.has(key)) {
          attendeeStore.set(key, { eventId, userId, status: "needs_action" });
        }
      }
    },
    listAttendeesByEventIds: async (eventIds) => {
      const map = new Map<string, CalendarAttendeeRow[]>();
      for (const row of attendeeStore.values()) {
        if (!eventIds.includes(row.eventId)) continue;
        const list = map.get(row.eventId) ?? [];
        list.push(row);
        map.set(row.eventId, list);
      }
      return map;
    },
  };

  const layerPrefRepo: CalendarLayerPrefRepository = {
    listByUserId: async (userId) =>
      [...prefStore.values()].filter((p) => p.userId === userId),
    upsertMany: async (prefs) => {
      for (const pref of prefs) {
        prefStore.set(`${pref.userId}:${pref.layerKey}`, pref);
      }
    },
  };

  const identityFacade = {
    listUserTeamIds: async (userId: string) => userTeams.get(userId) ?? [],
    listAllTeams: async () => allTeams,
    findUsersByIds: async (ids: ReadonlyArray<string>) => {
      const map = new Map<string, UserSummary>();
      for (const id of ids) {
        const u = users.get(id);
        if (u) map.set(id, u);
      }
      return map;
    },
    verifyOAuthAccessToken: async () => null,
  } as unknown as IdentityFacade;

  const service = new CalendarService(
    tx,
    clock,
    calendarRepo,
    eventRepo,
    layerPrefRepo,
    identityFacade,
  );

  return { service, calendarStore, eventStore, attendeeStore, prefStore };
}

describe("통합 캘린더 도메인 정책", () => {
  it("deepLinkPath는 상대 경로만 허용하고 외부 URL·프로토콜 상대·제어문자·스킴을 차단한다", () => {
    expect(CalendarDeepLinkPolicy.normalize(null)).toBeNull();
    expect(CalendarDeepLinkPolicy.normalize("  /requests/42?tab=detail  ")).toBe(
      "/requests/42?tab=detail",
    );
    expect(() => CalendarDeepLinkPolicy.normalize("https://evil.example/a")).toThrow(
      DomainRuleViolation,
    );
    expect(() => CalendarDeepLinkPolicy.normalize("//evil.example/a")).toThrow(
      DomainRuleViolation,
    );
    expect(() => CalendarDeepLinkPolicy.normalize("/ok\r\nInjected: 1")).toThrow(
      DomainRuleViolation,
    );
    expect(() => CalendarDeepLinkPolicy.normalize("/\\evil")).toThrow(DomainRuleViolation);
    expect(() => CalendarDeepLinkPolicy.normalize("/javascript:alert(1)")).toThrow(
      DomainRuleViolation,
    );
  });

  it("CalendarRRulePolicy는 조회 기간 400일 상한·반복 전개·500건 캡·exdates 제외를 수행한다", () => {
    expect(() =>
      CalendarRRulePolicy.assertWindow(
        new Date("2026-01-01T00:00:00Z"),
        new Date("2027-04-01T00:00:00Z"),
      ),
    ).toThrow(DomainRuleViolation);

    expect(() => CalendarRRulePolicy.normalize("FREQ=HOURLY;INTERVAL=1")).toThrow(
      DomainRuleViolation,
    );
    expect(CalendarRRulePolicy.normalize("RRULE:freq=weekly;byday=mo,we")).toBe(
      "FREQ=WEEKLY;BYDAY=MO,WE",
    );

    const weekly = CalendarRRulePolicy.expand(
      {
        id: "ev-weekly",
        startsAt: new Date("2026-06-01T01:00:00Z"),
        endsAt: new Date("2026-06-01T02:00:00Z"),
        allDay: false,
        timezone: "Asia/Seoul",
        rrule: "FREQ=WEEKLY;COUNT=4",
        exdatesJson: ["2026-06-08"],
      },
      new Date("2026-06-01T00:00:00Z"),
      new Date("2026-07-01T00:00:00Z"),
    );
    expect(weekly.map((o) => o.dateKey)).toEqual(["2026-06-01", "2026-06-15", "2026-06-22"]);

    // 일간 무한 반복이라도 이벤트당 최대 500건 상한이 강제된다 (2년 이상 조회 창 대신 399일 기준 확인)
    const daily = CalendarRRulePolicy.expand(
      {
        id: "ev-daily",
        startsAt: new Date("2026-01-01T01:00:00Z"),
        endsAt: new Date("2026-01-01T02:00:00Z"),
        allDay: false,
        timezone: "Asia/Seoul",
        rrule: "FREQ=DAILY",
        exdatesJson: [],
      },
      new Date("2026-01-01T00:00:00Z"),
      new Date("2028-01-01T00:00:00Z"),
    );
    expect(daily.length).toBe(CalendarRRulePolicy.MAX_OCCURRENCES_PER_EVENT);
  });

  it("KoreanHolidayPolicy는 2025~2028년 법정·대체공휴일을 조회 구간별로 반환한다", () => {
    const h2026 = KoreanHolidayPolicy.listInRange(
      new Date("2026-02-15T00:00:00Z"),
      new Date("2026-03-05T00:00:00Z"),
    );
    expect(h2026.map((h) => h.date)).toEqual([
      "2026-02-16",
      "2026-02-17",
      "2026-02-18",
      "2026-03-01",
      "2026-03-02",
    ]);

    const h2028 = KoreanHolidayPolicy.listInRange(
      new Date("2028-10-01T00:00:00Z"),
      new Date("2028-10-10T00:00:00Z"),
    );
    expect(h2028.some((h) => h.date === "2028-10-05")).toBe(true);
  });

  it("CalendarIcsPolicy는 RFC 5545 직렬화·파싱 라운드트립과 1MiB·200건 상한을 검증한다", () => {
    const ics = CalendarIcsPolicy.serialize(
      "제품팀 일정",
      [
        {
          id: "ev-1",
          title: "주간 싱크, Q3; 점검",
          description: "첫 줄\n둘째 줄",
          location: "회의실 A",
          startsAt: new Date("2026-06-02T01:00:00Z"),
          endsAt: new Date("2026-06-02T02:00:00Z"),
          allDay: false,
          rrule: "FREQ=WEEKLY;BYDAY=TU",
          exdatesJson: ["2026-06-09"],
        },
        {
          id: "ev-2",
          title: "워크숍",
          description: "",
          location: "",
          startsAt: new Date("2026-06-15T00:00:00Z"),
          endsAt: new Date("2026-06-17T00:00:00Z"),
          allDay: true,
          rrule: null,
          exdatesJson: [],
        },
      ],
      NOW,
    );

    const parsed = CalendarIcsPolicy.parse(ics);
    expect(parsed.skippedCount).toBe(0);
    expect(parsed.events).toHaveLength(2);
    expect(parsed.events[0]?.title).toBe("주간 싱크, Q3; 점검");
    expect(parsed.events[0]?.description).toBe("첫 줄\n둘째 줄");
    expect(parsed.events[0]?.rrule).toBe("FREQ=WEEKLY;BYDAY=TU");
    expect(parsed.events[0]?.exdatesJson).toEqual(["2026-06-09"]);
    expect(parsed.events[1]?.allDay).toBe(true);

    // 1MiB 초과 차단
    const oversized = "A".repeat(CalendarIcsPolicy.MAX_BYTES + 1);
    expect(() => CalendarIcsPolicy.parse(oversized)).toThrow(DomainRuleViolation);

    // 200건 초과 차단
    const tooManyBlocks = Array.from(
      { length: CalendarIcsPolicy.MAX_EVENTS + 1 },
      (_, i) =>
        `BEGIN:VEVENT\r\nSUMMARY:Event ${i}\r\nDTSTART:20260601T090000Z\r\nEND:VEVENT`,
    ).join("\r\n");
    expect(() =>
      CalendarIcsPolicy.parse(`BEGIN:VCALENDAR\r\n${tooManyBlocks}\r\nEND:VCALENDAR`),
    ).toThrow(DomainRuleViolation);
  });

  it("Calendar·CalendarEvent 불변식(외부 읽기 전용 강제, 기본 삭제 불가, 종료 시각 검증)", () => {
    const ext = Calendar.create({
      id: "cal-ext",
      scopeType: "external",
      name: "휴가 앱",
      sourceAppSlug: "leave-app",
      isReadOnly: false,
      now: NOW,
    });
    expect(ext.isReadOnly).toBe(true);

    const def = Calendar.create({
      id: "cal-def",
      scopeType: "workspace",
      name: "기본",
      isDefault: true,
      now: NOW,
    });
    expect(() => def.softDelete(NOW)).toThrow(DomainRuleViolation);

    expect(() =>
      CalendarEvent.create({
        id: "ev-bad",
        calendarId: "cal-def",
        title: "역전된 시각",
        startsAt: new Date("2026-06-01T10:00:00Z"),
        endsAt: new Date("2026-06-01T09:00:00Z"),
        now: NOW,
      }),
    ).toThrow(DomainRuleViolation);
  });
});

describe("통합 캘린더 서비스 · 권한 · 프라이버시 · Foundation API", () => {
  it("기본 캘린더 멱등 생성, 내장 공휴일 레이어, 레이어 환경설정 저장이 동작한다", async () => {
    const { service } = createHarness();
    const first = await service.listCalendars(alicePrincipal);
    const second = await service.listCalendars(alicePrincipal);

    expect(first.items.map((c) => c.scopeType)).toEqual(["workspace", "personal", "holiday"]);
    expect(second.items).toHaveLength(first.items.length);
    expect(first.items.find((c) => c.scopeType === "holiday")?.layerKey).toBe(
      KR_HOLIDAYS_LAYER_KEY,
    );

    const updated = await service.updateLayerPrefs(alicePrincipal, {
      prefs: [{ layerKey: KR_HOLIDAYS_LAYER_KEY, visible: false, colorToken: "warning" }],
    });
    const holiday = updated.items.find((c) => c.layerKey === KR_HOLIDAYS_LAYER_KEY);
    expect(holiday?.visible).toBe(false);
    expect(holiday?.colorToken).toBe("warning");
  });

  it("역할·팀별 CRUD 권한과 기본/읽기 전용 캘린더 보호를 강제한다", async () => {
    const { service } = createHarness();
    const { items } = await service.listCalendars(alicePrincipal);
    const workspaceCal = items.find((c) => c.scopeType === "workspace")!;
    const alicePersonalCal = items.find((c) => c.scopeType === "personal")!;

    await expect(
      service.createCalendar(alicePrincipal, {
        scopeType: "workspace",
        name: "무단 워크스페이스 캘린더",
      }),
    ).rejects.toThrow(BusinessException);

    await expect(
      service.createEvent(alicePrincipal, {
        calendarId: workspaceCal.id,
        title: "멤버 쓰기 차단",
        startsAt: "2026-06-05T01:00:00Z",
        endsAt: "2026-06-05T02:00:00Z",
      }),
    ).rejects.toThrow(BusinessException);

    await expect(service.deleteCalendar(alicePrincipal, alicePersonalCal.id)).rejects.toThrow(
      BusinessException,
    );

    // 팀 캘린더 생성 · 중복 생성 차단 · 타 팀원 쓰기 차단
    const devTeamCal = await service.createCalendar(alicePrincipal, {
      scopeType: "team",
      teamId: TEAM_DEV_ID,
      name: "제품팀 캘린더",
    });
    await expect(
      service.createCalendar(adminPrincipal, {
        scopeType: "team",
        teamId: TEAM_DEV_ID,
        name: "중복 팀 캘린더",
      }),
    ).rejects.toThrow(BusinessException);

    await expect(
      service.createEvent(bobPrincipal, {
        calendarId: devTeamCal.id,
        title: "타 팀 일정 등록 시도",
        startsAt: "2026-06-05T01:00:00Z",
        endsAt: "2026-06-05T02:00:00Z",
      }),
    ).rejects.toThrow(BusinessException);

    // 단건 제외(excludeDate) 및 RSVP
    const recurring = await service.createEvent(alicePrincipal, {
      calendarId: devTeamCal.id,
      title: "스탠드업",
      startsAt: "2026-06-01T01:00:00Z",
      endsAt: "2026-06-01T01:30:00Z",
      rrule: "FREQ=WEEKLY;COUNT=3",
      attendeeUserIds: [ADMIN_ID],
    });
    const rsvp = await service.updateRsvp(adminPrincipal, recurring.eventId, {
      status: "accepted",
    });
    expect(rsvp.attendees.find((a) => a.userId === ADMIN_ID)?.status).toBe("accepted");

    await service.deleteEvent(alicePrincipal, recurring.eventId, "2026-06-08");
    const listed = await service.listEvents(alicePrincipal, {
      from: "2026-06-01T00:00:00Z",
      to: "2026-06-30T00:00:00Z",
      calendarIds: [devTeamCal.id],
      includeHolidays: false,
      overlayUserIds: [],
    });
    expect(listed.items).toHaveLength(2);
    expect(listed.items.some((ev) => ev.startsAt.startsWith("2026-06-08"))).toBe(false);

    // ICS 내보내기 & 가져오기 라운드트립
    const exported = await service.exportIcs(alicePrincipal, {
      calendarId: devTeamCal.id,
      from: "2026-06-01T00:00:00Z",
      to: "2026-06-30T00:00:00Z",
    });
    const imported = await service.importIcs(alicePrincipal, {
      calendarId: alicePersonalCal.id,
      icsText: exported,
    });
    expect(imported.importedCount).toBe(1);
    expect(imported.skippedCount).toBe(0);
  });

  it("overlayUserIds 조회 시 타인의 비공개(private) 및 비활성 멤버 일정은 절대 노출하지 않는다", async () => {
    const { service } = createHarness();
    const bobCalendars = await service.listCalendars(bobPrincipal);
    const bobPersonal = bobCalendars.items.find((c) => c.scopeType === "personal")!;

    await service.createEvent(bobPrincipal, {
      calendarId: bobPersonal.id,
      title: "밥의 공개 일정",
      startsAt: "2026-06-10T01:00:00Z",
      endsAt: "2026-06-10T02:00:00Z",
      visibility: "public",
    });
    await service.createEvent(bobPrincipal, {
      calendarId: bobPersonal.id,
      title: "밥의 비밀 일정",
      startsAt: "2026-06-10T03:00:00Z",
      endsAt: "2026-06-10T04:00:00Z",
      visibility: "private",
    });

    await service.listCalendars(alicePrincipal);
    const view = await service.listEvents(alicePrincipal, {
      from: "2026-06-09T00:00:00Z",
      to: "2026-06-12T00:00:00Z",
      calendarIds: [],
      includeHolidays: false,
      overlayUserIds: [BOB_ID, INACTIVE_ID],
    });

    expect(view.items.some((e) => e.title === "밥의 비밀 일정")).toBe(false);
    const overlaid = view.items.find((e) => e.title === "밥의 공개 일정");
    expect(overlaid?.overlayUserId).toBe(BOB_ID);
    expect(overlaid?.overlayUserName).toBe("밥");
    expect(overlaid?.canEdit).toBe(false);
    expect(overlaid?.isReadOnly).toBe(true);
  });

  it("Foundation Calendar API는 멱등 upsert, 읽기 전용 강제, 앱 격리, calendar:write 스코프를 검증한다", async () => {
    const { service } = createHarness();
    const leaveAppOAuth = makeOAuthContext("leave-app", ["calendar:write"]);
    const otherAppOAuth = makeOAuthContext("other-app", ["calendar:write"]);

    const first = await service.upsertFromFoundation(leaveAppOAuth, "leave-101", {
      title: "앨리스 연차",
      startsAt: "2026-06-12T00:00:00Z",
      endsAt: "2026-06-13T00:00:00Z",
      allDay: true,
      deepLinkPath: "/leaves/101",
      userIds: [ALICE_ID],
      calendarName: "휴가 캘린더",
    });
    expect(first.created).toBe(true);
    expect(first.deepLinkPath).toBe("/leaves/101");

    // 같은 externalId 재호출 시 멱등 업데이트
    const second = await service.upsertFromFoundation(leaveAppOAuth, "leave-101", {
      title: "앨리스 연차 (수정)",
      startsAt: "2026-06-12T00:00:00Z",
      endsAt: "2026-06-14T00:00:00Z",
      allDay: true,
      deepLinkPath: "/leaves/101",
      userIds: [ALICE_ID],
    });
    expect(second.created).toBe(false);
    expect(second.eventId).toBe(first.eventId);

    // 악성 deepLinkPath 차단
    await expect(
      service.upsertFromFoundation(leaveAppOAuth, "leave-bad", {
        title: "악성 링크",
        startsAt: "2026-06-12T00:00:00Z",
        endsAt: "2026-06-13T00:00:00Z",
        deepLinkPath: "//evil.example/phish",
      }),
    ).rejects.toThrow(DomainRuleViolation);

    // 코어 API에서 외부 일정 수정·삭제 차단
    await expect(
      service.updateEvent(adminPrincipal, first.eventId, { title: "강제 수정" }),
    ).rejects.toThrow(BusinessException);
    await expect(service.deleteEvent(adminPrincipal, first.eventId)).rejects.toThrow(
      BusinessException,
    );

    // userIds 지정 외부 일정은 대상 멤버에게만 노출
    const aliceEvents = await service.listEvents(alicePrincipal, {
      from: "2026-06-11T00:00:00Z",
      to: "2026-06-15T00:00:00Z",
      calendarIds: [],
      includeHolidays: false,
      overlayUserIds: [],
    });
    const bobEvents = await service.listEvents(bobPrincipal, {
      from: "2026-06-11T00:00:00Z",
      to: "2026-06-15T00:00:00Z",
      calendarIds: [],
      includeHolidays: false,
      overlayUserIds: [],
    });
    expect(aliceEvents.items.some((e) => e.eventId === first.eventId)).toBe(true);
    expect(bobEvents.items.some((e) => e.eventId === first.eventId)).toBe(false);

    // 타 앱 소유 이벤트 삭제 차단 (404)
    await expect(service.deleteFromFoundation(otherAppOAuth, "leave-101")).rejects.toThrow(
      BusinessException,
    );

    // 소유 앱은 정상 삭제 가능하며 재삭제 시 404
    await service.deleteFromFoundation(leaveAppOAuth, "leave-101");
    await expect(service.deleteFromFoundation(leaveAppOAuth, "leave-101")).rejects.toThrow(
      BusinessException,
    );

    // OAuthScopeGuard calendar:write 검증
    const makeGuard = (scopes: OAuthAccessContext["scopes"]) =>
      new OAuthScopeGuard(
        {
          verifyOAuthAccessToken: async () => makeOAuthContext("leave-app", scopes),
        } as unknown as IdentityFacade,
        new Reflector(),
      );
    const fakeExecCtx = {
      switchToHttp: () => ({
        getRequest: () => ({ headers: { authorization: "Bearer valid-tok" } }),
      }),
      getHandler: () => FoundationCalendarController.prototype.upsertEvent,
      getClass: () => FoundationCalendarController,
    } as never;

    await expect(makeGuard(["calendar:write"]).canActivate(fakeExecCtx)).resolves.toBe(true);
    await expect(makeGuard(["notifications:write"]).canActivate(fakeExecCtx)).rejects.toThrow(
      BusinessException,
    );
  });

  it("회귀 검증: calendarIds+includeHolidays 조합, layer_prefs 색상 유지/필터, PATCH calendarId/attendeeUserIds 동기화, 초대 RSVP, countExternalCalendars, teamId:null", async () => {
    const { service } = createHarness();
    const { items: aliceCals } = await service.listCalendars(alicePrincipal);
    const alicePersonal = aliceCals.find((c) => c.scopeType === "personal")!;
    const devTeamCal = await service.createCalendar(alicePrincipal, {
      scopeType: "team",
      teamId: TEAM_DEV_ID,
      name: "제품팀",
    });

    // teamId: null 허용 (개인/워크스페이스 생성 요청 DTO)
    const parsedCreate = CreateCalendarRequest.schema.parse({
      scopeType: "personal",
      name: "추가 개인 캘린더",
      teamId: null,
    });
    expect(parsedCreate.teamId).toBeNull();

    // calendarIds 지정 + includeHolidays=true이면 공휴일 반드시 포함
    const withHolidays = await service.listEvents(alicePrincipal, {
      from: "2026-02-15T00:00:00Z",
      to: "2026-03-05T00:00:00Z",
      calendarIds: [alicePersonal.id],
      includeHolidays: true,
      overlayUserIds: [],
    });
    expect(withHolidays.items.some((e) => e.scopeType === "holiday" && e.externalId === "2026-02-17")).toBe(true);

    // calendarIds 지정 + includeHolidays=false이면 공휴일 제외
    const withoutHolidays = await service.listEvents(alicePrincipal, {
      from: "2026-02-15T00:00:00Z",
      to: "2026-03-05T00:00:00Z",
      calendarIds: [alicePersonal.id],
      includeHolidays: false,
      overlayUserIds: [],
    });
    expect(withoutHolidays.items.some((e) => e.scopeType === "holiday")).toBe(false);

    // layer_prefs: colorToken 생략 시 기존 색상 유지, null 명시 시 초기화, visible=false 미필터 조회 반영
    await service.updateLayerPrefs(alicePrincipal, {
      prefs: [{ layerKey: KR_HOLIDAYS_LAYER_KEY, visible: true, colorToken: "warning" }],
    });
    const keptColor = await service.updateLayerPrefs(alicePrincipal, {
      prefs: [{ layerKey: KR_HOLIDAYS_LAYER_KEY, visible: false }],
    });
    const holidayAfterHide = keptColor.items.find((c) => c.layerKey === KR_HOLIDAYS_LAYER_KEY)!;
    expect(holidayAfterHide.visible).toBe(false);
    expect(holidayAfterHide.colorToken).toBe("warning");

    const clearedColor = await service.updateLayerPrefs(alicePrincipal, {
      prefs: [{ layerKey: KR_HOLIDAYS_LAYER_KEY, visible: true, colorToken: null }],
    });
    expect(clearedColor.items.find((c) => c.layerKey === KR_HOLIDAYS_LAYER_KEY)?.colorToken).toBe("danger");

    // PATCH calendarId 이동 + attendeeUserIds 동기화(기존 RSVP 유지)
    const createdEv = await service.createEvent(alicePrincipal, {
      calendarId: alicePersonal.id,
      title: "1:1 미팅",
      startsAt: "2026-06-18T02:00:00Z",
      endsAt: "2026-06-18T03:00:00Z",
      attendeeUserIds: [BOB_ID],
    });
    // 밥은 앨리스 개인 캘린더에 초대된 참석자이므로 RSVP 허용
    await service.updateRsvp(bobPrincipal, createdEv.eventId, { status: "accepted" });

    // 캘린더 이동 + 참석자에 ADMIN 추가 (밥의 accepted 유지)
    const movedEv = await service.updateEvent(alicePrincipal, createdEv.eventId, {
      calendarId: devTeamCal.id,
      attendeeUserIds: [BOB_ID, ADMIN_ID],
    });
    expect(movedEv.calendarId).toBe(devTeamCal.id);
    expect(movedEv.attendees.find((a) => a.userId === BOB_ID)?.status).toBe("accepted");
    expect(movedEv.attendees.find((a) => a.userId === ADMIN_ID)?.status).toBe("needs_action");

    // 일반 캘린더 숨김 시 calendarIds 미지정 조회에서도 제외
    await service.updateLayerPrefs(alicePrincipal, {
      prefs: [{ layerKey: devTeamCal.layerKey, visible: false }],
    });
    const hiddenFiltered = await service.listEvents(alicePrincipal, {
      from: "2026-06-17T00:00:00Z",
      to: "2026-06-20T00:00:00Z",
      calendarIds: [],
      includeHolidays: undefined,
      overlayUserIds: [],
    });
    expect(hiddenFiltered.items.some((e) => e.eventId === createdEv.eventId)).toBe(false);

    // 외부 캘린더 카운트(빈 userId 안전성)
    await service.upsertFromFoundation(makeOAuthContext("hr-app", ["calendar:write"]), "hr-1", {
      title: "전사 워크숍",
      startsAt: "2026-06-20T00:00:00Z",
      endsAt: "2026-06-21T00:00:00Z",
      allDay: true,
    });
    await expect(service.countExternalCalendars()).resolves.toBe(1);

    // 소프트 삭제된 캘린더의 일정은 overlay 조회에서도 제외
    await service.deleteCalendar(alicePrincipal, devTeamCal.id);
    const overlayAfterDelete = await service.listEvents(bobPrincipal, {
      from: "2026-06-17T00:00:00Z",
      to: "2026-06-20T00:00:00Z",
      calendarIds: [],
      includeHolidays: false,
      overlayUserIds: [ALICE_ID],
    });
    expect(overlayAfterDelete.items.some((e) => e.eventId === createdEv.eventId)).toBe(false);
  });
});
