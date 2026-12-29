import { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { addDays, addMonths, addWeeks, differenceInCalendarDays, differenceInMilliseconds } from "date-fns";
import {
  Button,
  Checkbox,
  Divider,
  Popover,
  SegmentedControl,
  Spinner,
  useToast,
} from "@haekii-studio/ui-react";
import {
  CALENDAR_SCOPE_LABELS,
  CALENDAR_SCOPE_ORDER,
  CalendarEventDetailDialog,
  CalendarEventDialog,
  CalendarIcsDialog,
  CalendarInspector,
  CalendarListView,
  CalendarManageDialog,
  CalendarMobileView,
  CalendarMonthView,
  CalendarWeekView,
  addDaysToDateKey,
  formatToolbarHeading,
  getEventDaySpan,
  getQueryRange,
  isEventOnDate,
  parseDateKey,
  resolveCalendarPalette,
  safeParseIso,
  toDateKey,
  type CalendarDisplayView,
} from "@/features/calendar";
import type {
  CreateCalendarEventPayload,
  CreateCalendarPayload,
  UpdateCalendarEventPayload,
  UpdateCalendarPayload,
} from "@/shared/api/calendar-api";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  CalendarAttendeeStatus,
  CalendarEventOccurrenceView,
  CalendarIcsImportResultView,
  CalendarView,
} from "@/shared/api/types";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import { useIsWideDesktop } from "@/shared/lib/use-is-wide-desktop";
import { Icon } from "@/shared/ui/icon";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";

function parseView(value: unknown): CalendarDisplayView {
  if (value === "week" || value === "list" || value === "month") return value;
  return "month";
}

export const Route = createFileRoute("/_app/calendar/")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { view?: CalendarDisplayView; date?: string } => {
    const view =
      search.view === "week" || search.view === "list" || search.view === "month"
        ? search.view
        : undefined;
    const date =
      typeof search.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.date)
        ? search.date
        : undefined;
    return { view, date };
  },
  component: CalendarPage,
});

function CalendarPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const branding = useWorkspaceBranding();
  const isWideDesktop = useIsWideDesktop();
  const { setTopbarMeta } = useWorkspaceShell();
  const { data: user } = useSuspenseQuery(meQueryOptions());

  const activeView = parseView(search.view);
  const anchorDate = useMemo(
    () => parseDateKey(search.date) ?? new Date(),
    [search.date],
  );
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() =>
    toDateKey(parseDateKey(search.date) ?? new Date()),
  );
  const [wideInspectorOpen, setWideInspectorOpen] = useState<boolean>(true);
  const [tabletInspectorOpen, setTabletInspectorOpen] = useState<boolean>(false);
  const inspectorOpen = isWideDesktop ? wideInspectorOpen : tabletInspectorOpen;
  const [overlayUserIds, setOverlayUserIds] = useState<string[]>([]);

  // 모달 상태
  const [detailEvent, setDetailEvent] = useState<CalendarEventOccurrenceView | null>(null);
  const [eventDialogState, setEventDialogState] = useState<{
    open: boolean;
    editing: CalendarEventOccurrenceView | null;
    dateKey: string;
    startTime: string;
    endTime: string;
  }>({
    open: false,
    editing: null,
    dateKey: toDateKey(new Date()),
    startTime: "09:00",
    endTime: "10:00",
  });
  const [calendarDialogState, setCalendarDialogState] = useState<{
    open: boolean;
    editing: CalendarView | null;
  }>({ open: false, editing: null });
  const [icsDialogOpen, setIcsDialogOpen] = useState(false);
  const [icsImportResult, setIcsImportResult] = useState<CalendarIcsImportResultView | null>(null);

  const toggleInspector = useCallback(() => {
    if (isWideDesktop) {
      setWideInspectorOpen((prev) => !prev);
    } else {
      setTabletInspectorOpen((prev) => !prev);
    }
  }, [isWideDesktop]);

  useEffect(() => {
    setTopbarMeta({
      crumbs: [{ label: branding.name || "Cowork", to: "/" }, { label: "캘린더" }],
      rightPanelOpen: inspectorOpen,
      rightPanelLabel: inspectorOpen ? "날짜 패널 닫기" : "날짜 패널 열기",
      onToggleRightPanel: toggleInspector,
    });
    return () => setTopbarMeta(null);
  }, [branding.name, inspectorOpen, setTopbarMeta, toggleInspector]);

  const updateRouteSearch = useCallback(
    (nextView: CalendarDisplayView, nextDate: Date) => {
      void navigate({
        to: "/calendar",
        search: {
          view: nextView,
          date: toDateKey(nextDate),
        },
        replace: true,
      });
    },
    [navigate],
  );

  // 데이터 조회
  const calendarsQuery = useQuery({
    queryKey: coworkQueryKeys.calendars,
    queryFn: () => coworkApi.calendar.listCalendars(),
    staleTime: 30_000,
  });

  const directoryQuery = useQuery({
    queryKey: coworkQueryKeys.messagingDirectory,
    queryFn: () => coworkApi.messaging.directory(),
    staleTime: 60_000,
  });

  const teamsQuery = useQuery({
    queryKey: coworkQueryKeys.teams,
    queryFn: () => coworkApi.teams.list(),
    staleTime: 60_000,
    enabled: calendarDialogState.open,
  });

  const calendars = useMemo(() => calendarsQuery.data?.items ?? [], [calendarsQuery.data]);
  const visibleCalendarIds = useMemo(
    () => calendars.filter((c) => c.visible && c.scopeType !== "holiday").map((c) => c.id),
    [calendars],
  );
  const includeHolidays = useMemo(() => {
    const holidayLayer = calendars.find((c) => c.scopeType === "holiday");
    return holidayLayer ? holidayLayer.visible : true;
  }, [calendars]);

  const queryRange = useMemo(
    () => getQueryRange(activeView, anchorDate),
    [activeView, anchorDate],
  );

  const eventQueryParams = useMemo(() => {
    const calendarIds =
      calendars.length === 0
        ? undefined
        : visibleCalendarIds.length > 0
          ? visibleCalendarIds
          : includeHolidays
            ? ["builtin:kr-holidays"]
            : ["__none__"];

    return {
      from: queryRange.from,
      to: queryRange.to,
      calendarIds,
      includeHolidays,
      overlayUserIds: overlayUserIds.length > 0 ? overlayUserIds : undefined,
    };
  }, [calendars.length, includeHolidays, overlayUserIds, queryRange.from, queryRange.to, visibleCalendarIds]);

  const shouldFetchEvents =
    calendars.length === 0 ||
    visibleCalendarIds.length > 0 ||
    includeHolidays ||
    overlayUserIds.length > 0;

  const eventsQuery = useQuery({
    queryKey: coworkQueryKeys.calendarEvents(eventQueryParams as unknown as Record<string, unknown>),
    queryFn: () => coworkApi.calendar.listEvents(eventQueryParams),
    enabled: shouldFetchEvents,
    placeholderData: (prev) => prev,
  });

  const events = useMemo(
    () => (shouldFetchEvents ? (eventsQuery.data?.items ?? []) : []),
    [eventsQuery.data, shouldFetchEvents],
  );

  const selectedDateObj = useMemo(
    () => parseDateKey(selectedDateKey) ?? anchorDate,
    [anchorDate, selectedDateKey],
  );

  const selectedDayEvents = useMemo(
    () =>
      events
        .filter((ev) => isEventOnDate(ev, selectedDateObj))
        .sort((a, b) => {
          if (a.scopeType === "holiday" && b.scopeType !== "holiday") return -1;
          if (a.scopeType !== "holiday" && b.scopeType === "holiday") return 1;
          if (a.allDay && !b.allDay) return -1;
          if (!a.allDay && b.allDay) return 1;
          return safeParseIso(a.startsAt).getTime() - safeParseIso(b.startsAt).getTime();
        }),
    [events, selectedDateObj],
  );

  const invalidateCalendarEvents = () =>
    queryClient.invalidateQueries({ queryKey: ["calendar", "events"] });

  // 레이어 표시 여부 낙관적 저장
  const layerPrefsMutation = useMutation({
    mutationFn: (prefs: Array<{ layerKey: string; visible: boolean }>) =>
      coworkApi.calendar.saveLayerPrefs(prefs),
    onMutate: async (prefs) => {
      await queryClient.cancelQueries({ queryKey: coworkQueryKeys.calendars });
      const prev = queryClient.getQueryData<{ items: CalendarView[] }>(coworkQueryKeys.calendars);
      if (prev) {
        const map = new Map(prefs.map((p) => [p.layerKey, p.visible]));
        queryClient.setQueryData<{ items: CalendarView[] }>(coworkQueryKeys.calendars, {
          items: prev.items.map((item) =>
            map.has(item.layerKey) ? { ...item, visible: map.get(item.layerKey)! } : item,
          ),
        });
      }
      return { prev };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(coworkQueryKeys.calendars, ctx.prev);
      }
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "레이어 설정을 저장하지 못했어요.",
        color: "danger",
      });
    },
    onSuccess: (res) => {
      queryClient.setQueryData(coworkQueryKeys.calendars, res);
      void invalidateCalendarEvents();
    },
  });

  const createEventMutation = useMutation({
    mutationFn: (payload: CreateCalendarEventPayload) => coworkApi.calendar.createEvent(payload),
    onSuccess: () => {
      void invalidateCalendarEvents();
      setEventDialogState((prev) => ({ ...prev, open: false, editing: null }));
      toast.show({ title: "일정을 등록했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "일정을 등록하지 못했어요.",
        color: "danger",
      });
    },
  });

  const updateEventMutation = useMutation({
    mutationFn: ({ eventId, body }: { eventId: string; body: UpdateCalendarEventPayload }) =>
      coworkApi.calendar.updateEvent(eventId, body),
    onSuccess: () => {
      void invalidateCalendarEvents();
      setEventDialogState((prev) => ({ ...prev, open: false, editing: null }));
      toast.show({ title: "일정을 수정했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "일정을 수정하지 못했어요.",
        color: "danger",
      });
    },
  });

  const deleteEventMutation = useMutation({
    mutationFn: ({ eventId, excludeDate }: { eventId: string; excludeDate?: string }) =>
      coworkApi.calendar.deleteEvent(eventId, excludeDate),
    onSuccess: () => {
      void invalidateCalendarEvents();
      setDetailEvent(null);
      toast.show({ title: "일정을 삭제했어요.", color: "neutral" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "일정을 삭제하지 못했어요.",
        color: "danger",
      });
    },
  });

  const rsvpMutation = useMutation({
    mutationFn: ({
      eventId,
      status,
    }: {
      eventId: string;
      status: Exclude<CalendarAttendeeStatus, "needs_action">;
    }) => coworkApi.calendar.rsvpEvent(eventId, status),
    onSuccess: (updated) => {
      void invalidateCalendarEvents();
      setDetailEvent((prev) =>
        prev && prev.eventId === updated.eventId
          ? {
              ...updated,
              occurrenceId: prev.occurrenceId,
              startsAt: prev.startsAt,
              endsAt: prev.endsAt,
            }
          : updated,
      );
      toast.show({ title: "참석 응답을 저장했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "참석 응답을 저장하지 못했어요.",
        color: "danger",
      });
    },
  });

  const createCalendarMutation = useMutation({
    mutationFn: (payload: CreateCalendarPayload) => coworkApi.calendar.createCalendar(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.calendars });
      setCalendarDialogState({ open: false, editing: null });
      toast.show({ title: "새 캘린더를 만들었어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "캘린더를 만들지 못했어요.",
        color: "danger",
      });
    },
  });

  const updateCalendarMutation = useMutation({
    mutationFn: ({ calendarId, body }: { calendarId: string; body: UpdateCalendarPayload }) =>
      coworkApi.calendar.updateCalendar(calendarId, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.calendars });
      setCalendarDialogState({ open: false, editing: null });
      toast.show({ title: "캘린더 설정을 저장했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "캘린더를 수정하지 못했어요.",
        color: "danger",
      });
    },
  });

  const deleteCalendarMutation = useMutation({
    mutationFn: (calendarId: string) => coworkApi.calendar.deleteCalendar(calendarId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.calendars });
      void invalidateCalendarEvents();
      setCalendarDialogState({ open: false, editing: null });
      toast.show({ title: "캘린더를 삭제했어요.", color: "neutral" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "캘린더를 삭제하지 못했어요.",
        color: "danger",
      });
    },
  });

  const importIcsMutation = useMutation({
    mutationFn: (payload: { calendarId: string; icsText: string }) =>
      coworkApi.calendar.importIcs(payload),
    onSuccess: (res) => {
      setIcsImportResult(res);
      void invalidateCalendarEvents();
      toast.show({
        title: `일정 ${res.importedCount}건을 가져왔어요.`,
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : ".ics 가져오기에 실패했어요.",
        color: "danger",
      });
    },
  });

  // 기간 이동
  const handlePrev = () => {
    const next =
      activeView === "week" ? addWeeks(anchorDate, -1) : addMonths(anchorDate, -1);
    updateRouteSearch(activeView, next);
  };

  const handleNext = () => {
    const next =
      activeView === "week" ? addWeeks(anchorDate, 1) : addMonths(anchorDate, 1);
    updateRouteSearch(activeView, next);
  };

  const handleToday = () => {
    const today = new Date();
    setSelectedDateKey(toDateKey(today));
    updateRouteSearch(activeView, today);
  };

  const handleViewChange = (nextView: CalendarDisplayView) => {
    updateRouteSearch(nextView, anchorDate);
  };

  const openCreateEventModal = (dateKey: string, startHour = 9) => {
    const startH = String(Math.min(22, Math.max(0, startHour))).padStart(2, "0");
    const endH = String(Math.min(23, Math.max(1, startHour + 1))).padStart(2, "0");
    setEventDialogState({
      open: true,
      editing: null,
      dateKey,
      startTime: `${startH}:00`,
      endTime: `${endH}:00`,
    });
  };

  const handleToggleLayer = (calendar: CalendarView) => {
    layerPrefsMutation.mutate([{ layerKey: calendar.layerKey, visible: !calendar.visible }]);
  };

  const handleToggleOverlayUser = (userId: string) => {
    setOverlayUserIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  const handleMoveEventToDate = (
    event: CalendarEventOccurrenceView,
    targetDateKey: string,
  ) => {
    const targetDate = parseDateKey(targetDateKey);
    if (!targetDate) return;
    if (event.allDay) {
      const span = getEventDaySpan(event);
      const dayLength = Math.max(1, differenceInCalendarDays(span.endDate, span.startDate) + 1);
      updateEventMutation.mutate({
        eventId: event.eventId,
        body: {
          startsAt: `${targetDateKey}T00:00:00.000Z`,
          endsAt: `${addDaysToDateKey(targetDateKey, dayLength)}T00:00:00.000Z`,
        },
      });
      setSelectedDateKey(targetDateKey);
      return;
    }
    const oldStart = safeParseIso(event.startsAt);
    const oldEnd = safeParseIso(event.endsAt);
    const durationMs = Math.max(0, differenceInMilliseconds(oldEnd, oldStart));
    const nextStart = new Date(
      targetDate.getFullYear(),
      targetDate.getMonth(),
      targetDate.getDate(),
      oldStart.getHours(),
      oldStart.getMinutes(),
      0,
      0,
    );
    const nextEnd = new Date(nextStart.getTime() + durationMs);
    updateEventMutation.mutate({
      eventId: event.eventId,
      body: {
        startsAt: nextStart.toISOString(),
        endsAt: nextEnd.toISOString(),
      },
    });
    setSelectedDateKey(targetDateKey);
  };

  const handleMoveEventToSlot = (
    event: CalendarEventOccurrenceView,
    targetDateKey: string,
    targetMinutes: number,
  ) => {
    const targetDate = parseDateKey(targetDateKey);
    if (!targetDate) return;
    const oldStart = safeParseIso(event.startsAt);
    const oldEnd = safeParseIso(event.endsAt);
    const durationMs = Math.max(30 * 60_000, differenceInMilliseconds(oldEnd, oldStart));
    const nextStart = new Date(
      targetDate.getFullYear(),
      targetDate.getMonth(),
      targetDate.getDate(),
      Math.floor(targetMinutes / 60),
      targetMinutes % 60,
      0,
      0,
    );
    const nextEnd = new Date(nextStart.getTime() + durationMs);
    updateEventMutation.mutate({
      eventId: event.eventId,
      body: {
        startsAt: nextStart.toISOString(),
        endsAt: nextEnd.toISOString(),
      },
    });
    setSelectedDateKey(targetDateKey);
  };

  const activeLayers = calendars.filter((c) => c.visible);
  const dotStackColors = Array.from(
    new Set(activeLayers.map((c) => resolveCalendarPalette(c.colorToken).dot)),
  ).slice(0, 4);

  const groupedCalendars = CALENDAR_SCOPE_ORDER.map((scope) => ({
    scope,
    label: CALENDAR_SCOPE_LABELS[scope],
    items: calendars.filter((cal) => cal.scopeType === scope),
  })).filter((group) => group.items.length > 0);

  const directoryUsers = directoryQuery.data?.users ?? [];
  const otherUsers = directoryUsers.filter((u) => u.id !== user.id);

  const defaultExportFrom = toDateKey(addDays(anchorDate, -30));
  const defaultExportTo = toDateKey(addDays(anchorDate, 60));

  return (
    <div className="cowork-ws-split-view flex-1 min-h-0 flex w-full">
      {/* 메인 캘린더 카드 (Inset L1) */}
      <div className="cowork-ws-split-primary flex-1 min-w-0 min-h-0 flex flex-col bg-surface">
        {/* 모바일 뷰 (CAL-1M) */}
        <CalendarMobileView
          anchorDate={anchorDate}
          selectedDateKey={selectedDateKey}
          events={events}
          selectedDayEvents={selectedDayEvents}
          calendars={calendars}
          directoryUsers={directoryUsers}
          currentUserId={user.id}
          overlayUserIds={overlayUserIds}
          onPrevMonth={handlePrev}
          onNextMonth={handleNext}
          onGoToday={handleToday}
          onSelectDate={setSelectedDateKey}
          onSelectEvent={setDetailEvent}
          onCreateAtSelectedDate={() => openCreateEventModal(selectedDateKey)}
          onToggleLayer={handleToggleLayer}
          onToggleOverlayUser={handleToggleOverlayUser}
          onOpenCreateCalendar={() => setCalendarDialogState({ open: true, editing: null })}
          onOpenEditCalendar={(calendar) => setCalendarDialogState({ open: true, editing: calendar })}
          onOpenIcsDialog={() => {
            setIcsImportResult(null);
            setIcsDialogOpen(true);
          }}
        />

        {/* 데스크톱 상단 캘린더 툴바 */}
        <div className="hidden md:flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 min-h-[52px] py-2 border-b border-surface shrink-0">
          {/* 좌측: 월|주|목록(고정 위치) + 기간 이동 + 오늘 + 기간 제목 */}
          <div className="flex items-center gap-2 min-w-0">
            <SegmentedControl
              label="캘린더 보기 전환"
              size="m"
              fit="content"
              value={activeView}
              onValueChange={(value) => handleViewChange(value as CalendarDisplayView)}
              options={[
                {
                  value: "month",
                  label: "월",
                  icon: <Icon name="calendar" variant={activeView === "month" ? "duotone" : "linear"} size={14} />,
                },
                {
                  value: "week",
                  label: "주",
                  icon: <Icon name="grid" variant={activeView === "week" ? "duotone" : "linear"} size={14} />,
                },
                {
                  value: "list",
                  label: "목록",
                  icon: <Icon name="layout-list" variant={activeView === "list" ? "duotone" : "linear"} size={14} />,
                },
              ]}
            />

            <div className="flex items-center gap-0.5 shrink-0">
              <Button
                variant="plain"
                size="xs"
                aria-label="이전 기간"
                className="!w-7 !h-7 !p-0 text-quiet hover:text-normal"
                onClick={handlePrev}
              >
                <Icon name="chevron-left" size={16} />
              </Button>
              <Button
                variant="plain"
                size="xs"
                aria-label="다음 기간"
                className="!w-7 !h-7 !p-0 text-quiet hover:text-normal"
                onClick={handleNext}
              >
                <Icon name="chevron-right" size={16} />
              </Button>
            </div>

            <Button variant="outlined" size="m" onClick={handleToday} className="shrink-0">
              오늘
            </Button>

            <h1 className="m-0 text-[16px] leading-6 font-semibold tracking-[-0.02em] text-normal whitespace-nowrap tabular-nums">
              {formatToolbarHeading(activeView, anchorDate)}
            </h1>
          </div>

          {/* 우측: 팀원 겹쳐보기 + Amie식 레이어 N 도트 스택 필 + 새 일정 */}
          <div className="flex items-center gap-2 shrink-0">
            {/* 팀원 겹쳐보기 팝오버 */}
            <div>
              <Button
                variant="filled"
                size="m"
                popoverTarget="calendar-overlay-popover"
                className="!rounded-full"
                start={<Icon name="users" size={14} />}
              >
                {overlayUserIds.length > 0
                  ? `팀원 ${overlayUserIds.length}명`
                  : "팀원 겹쳐보기"}
              </Button>
              <Popover
                id="calendar-overlay-popover"
                label="팀원 겹쳐보기"
                placement="bottom"
                style={{ positionArea: "block-end span-inline-start" }}
              >
                <div className="w-[240px] flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-normal">팀원 일정 겹쳐보기</span>
                    {overlayUserIds.length > 0 ? (
                      <Button variant="plain" size="xs" onClick={() => setOverlayUserIds([])}>
                        해제
                      </Button>
                    ) : null}
                  </div>
                  <p className="m-0 text-[11.5px] text-quiet">
                    비공개 일정은 표시되지 않아요.
                  </p>
                  {otherUsers.length === 0 ? (
                    <p className="m-0 py-2 text-[12px] text-quiet">선택할 멤버가 없어요.</p>
                  ) : (
                    <div className="max-h-[220px] overflow-y-auto flex flex-col gap-1">
                      {otherUsers.map((member) => (
                        <label
                          key={member.id}
                          className="flex items-center gap-2 px-1.5 py-1 rounded-selector hover:bg-surface-hover text-[12.5px] text-normal cursor-pointer"
                        >
                          <Checkbox
                            size="s"
                            checked={overlayUserIds.includes(member.id)}
                            onChange={() => handleToggleOverlayUser(member.id)}
                          />
                          <span className="truncate font-medium">{member.displayName}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </Popover>
            </div>

            {/* Amie식 레이어 N 멀티 컬러 도트 스택 필 */}
            <div>
              <Button
                variant="filled"
                size="m"
                popoverTarget="calendar-layers-popover"
                className="!rounded-full"
              >
                <span className="inline-flex items-center -space-x-1 mr-1" aria-hidden="true">
                  {dotStackColors.length > 0 ? (
                    dotStackColors.map((color, idx) => (
                      <span
                        key={`${color}-${idx}`}
                        className="w-2.5 h-2.5 rounded-full ring-1 ring-[var(--hkui-sys-color-surface-default)]"
                        style={{ backgroundColor: color }}
                      />
                    ))
                  ) : (
                    <span className="w-2.5 h-2.5 rounded-full bg-neutral-loud" />
                  )}
                </span>
                <span>레이어 {activeLayers.length}</span>
              </Button>
              <Popover
                id="calendar-layers-popover"
                label="캘린더 레이어 관리"
                placement="bottom"
                style={{ positionArea: "block-end span-inline-start" }}
              >
                <div className="w-[260px] flex flex-col gap-3">
                  <div className="flex flex-col gap-2.5 max-h-[280px] overflow-y-auto">
                    {groupedCalendars.map((group) => (
                      <div key={group.scope} className="flex flex-col gap-1">
                        <span className="text-[11px] font-medium text-quiet">
                          {group.label}
                        </span>
                        {group.items.map((cal) => {
                          const palette = resolveCalendarPalette(cal.colorToken);
                          const canEditCalendar =
                            cal.canWrite &&
                            !cal.isReadOnly &&
                            cal.scopeType !== "external" &&
                            cal.scopeType !== "holiday";
                          return (
                            <div
                              key={cal.layerKey}
                              className="flex items-center gap-1.5 py-1 px-1 -mx-1 rounded-selector hover:bg-surface-hover group"
                            >
                              <label className="flex items-center gap-2 min-w-0 flex-1 text-[12.5px] text-normal cursor-pointer">
                                <Checkbox
                                  size="s"
                                  checked={cal.visible}
                                  onChange={() => handleToggleLayer(cal)}
                                />
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: palette.dot }}
                                />
                                <span className="truncate flex-1">{cal.name}</span>
                              </label>
                              {canEditCalendar ? (
                                <Button
                                  variant="plain"
                                  size="xs"
                                  aria-label={`${cal.name} 설정`}
                                  title={`${cal.name} 설정`}
                                  className="!w-6 !h-6 !p-0 text-quiet hover:text-normal shrink-0"
                                  onClick={() =>
                                    setCalendarDialogState({ open: true, editing: cal })
                                  }
                                >
                                  <Icon name="settings" size={13} />
                                </Button>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>

                  <Divider />

                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outlined"
                      size="xs"
                      className="flex-1"
                      start={<Icon name="plus" size={13} />}
                      onClick={() => setCalendarDialogState({ open: true, editing: null })}
                    >
                      새 캘린더
                    </Button>
                    <Button
                      variant="filled"
                      size="xs"
                      className="flex-1"
                      start={<Icon name="download" size={13} />}
                      onClick={() => {
                        setIcsImportResult(null);
                        setIcsDialogOpen(true);
                      }}
                    >
                      .ics
                    </Button>
                  </div>
                </div>
              </Popover>
            </div>

            <Button
              color="brand"
              size="m"
              className="!rounded-full"
              start={<Icon name="plus" size={14} />}
              onClick={() => openCreateEventModal(selectedDateKey)}
            >
              새 일정
            </Button>
          </div>
        </div>

        {/* 데스크톱 본문 뷰 */}
        <div className="hidden md:flex flex-1 min-h-0 flex-col relative">
          {calendarsQuery.isLoading ? (
            <div className="flex-1 flex items-center justify-center">
              <Spinner size="m" />
            </div>
          ) : activeView === "month" ? (
            <CalendarMonthView
              anchorDate={anchorDate}
              selectedDateKey={selectedDateKey}
              events={events}
              onSelectDate={setSelectedDateKey}
              onCreateAtDate={(dateKey) => openCreateEventModal(dateKey)}
              onSelectEvent={setDetailEvent}
              onMoveEventToDate={handleMoveEventToDate}
            />
          ) : activeView === "week" ? (
            <CalendarWeekView
              anchorDate={anchorDate}
              selectedDateKey={selectedDateKey}
              events={events}
              onSelectDate={setSelectedDateKey}
              onCreateAtSlot={(dateKey, hour) => openCreateEventModal(dateKey, hour)}
              onSelectEvent={setDetailEvent}
              onMoveEventToSlot={handleMoveEventToSlot}
            />
          ) : (
            <CalendarListView
              events={events}
              onSelectDate={setSelectedDateKey}
              onSelectEvent={setDetailEvent}
              onCreateEvent={() => openCreateEventModal(selectedDateKey)}
            />
          )}
        </div>
      </div>

      {/* 데스크톱/태블릿 우측 ◨ 토글 인스펙터 (와이드: L1 도킹 / 태블릿: 오버레이) */}
      {inspectorOpen ? (
        <CalendarInspector
          overlay={!isWideDesktop}
          selectedDateKey={selectedDateKey}
          selectedDayEvents={selectedDayEvents}
          onClose={() => {
            if (isWideDesktop) {
              setWideInspectorOpen(false);
            } else {
              setTabletInspectorOpen(false);
            }
          }}
          onSelectEvent={setDetailEvent}
          onCreateAtSelectedDate={() => openCreateEventModal(selectedDateKey)}
        />
      ) : null}

      {/* 일정 상세 모달 */}
      <CalendarEventDetailDialog
        event={detailEvent}
        currentUserId={user.id}
        rsvpPending={rsvpMutation.isPending}
        deletePending={deleteEventMutation.isPending}
        onClose={() => setDetailEvent(null)}
        onEdit={(event) => {
          setDetailEvent(null);
          setEventDialogState({
            open: true,
            editing: event,
            dateKey: toDateKey(safeParseIso(event.startsAt)),
            startTime: "09:00",
            endTime: "10:00",
          });
        }}
        onDelete={(event, excludeDate) =>
          deleteEventMutation.mutate({ eventId: event.eventId, excludeDate })
        }
        onRsvp={(eventId, status) => rsvpMutation.mutate({ eventId, status })}
      />

      {/* 일정 생성 · 수정 모달 */}
      <CalendarEventDialog
        open={eventDialogState.open}
        editingEvent={eventDialogState.editing}
        initialDateKey={eventDialogState.dateKey}
        initialStartTime={eventDialogState.startTime}
        initialEndTime={eventDialogState.endTime}
        calendars={calendars}
        directoryUsers={directoryUsers}
        currentUserId={user.id}
        busy={createEventMutation.isPending || updateEventMutation.isPending}
        onClose={() => setEventDialogState((prev) => ({ ...prev, open: false, editing: null }))}
        onCreate={(payload) => createEventMutation.mutate(payload)}
        onUpdate={(eventId, body) => updateEventMutation.mutate({ eventId, body })}
      />

      {/* 캘린더 생성 · 설정 모달 */}
      <CalendarManageDialog
        open={calendarDialogState.open}
        editingCalendar={calendarDialogState.editing}
        teams={teamsQuery.data?.items ?? []}
        busy={
          createCalendarMutation.isPending ||
          updateCalendarMutation.isPending ||
          deleteCalendarMutation.isPending
        }
        onClose={() => setCalendarDialogState({ open: false, editing: null })}
        onCreate={(payload) => createCalendarMutation.mutate(payload)}
        onUpdate={(calendarId, body) => updateCalendarMutation.mutate({ calendarId, body })}
        onDelete={(calendarId) => deleteCalendarMutation.mutate(calendarId)}
      />

      {/* .ics 가져오기 · 내보내기 모달 */}
      <CalendarIcsDialog
        open={icsDialogOpen}
        calendars={calendars}
        defaultFromDateKey={defaultExportFrom}
        defaultToDateKey={defaultExportTo}
        importing={importIcsMutation.isPending}
        importResult={icsImportResult}
        onClose={() => setIcsDialogOpen(false)}
        onImport={(payload) => importIcsMutation.mutate(payload)}
      />
    </div>
  );
}
