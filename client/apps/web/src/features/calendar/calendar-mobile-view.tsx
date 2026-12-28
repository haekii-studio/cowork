import { useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { format, isToday } from "date-fns";
import { Badge, Button, Checkbox, Divider } from "@haekii-studio/ui-react";
import type {
  CalendarEventOccurrenceView,
  CalendarView,
  DirectoryUserSummary,
} from "@/shared/api/types";
import { Icon } from "@/shared/ui/icon";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import {
  CALENDAR_SCOPE_LABELS,
  CALENDAR_SCOPE_ORDER,
  resolveCalendarPalette,
} from "./calendar-colors";
import {
  formatSelectedDateLabel,
  formatTimeShort,
  getMonthGridDays,
  groupEventsByDateKey,
  isSameCalendarMonth,
  parseDateKey,
  resolveSafeDeepLink,
  toDateKey,
  WEEKDAY_LABELS_KO,
} from "./calendar-date";

interface CalendarMobileViewProps {
  anchorDate: Date;
  selectedDateKey: string;
  events: readonly CalendarEventOccurrenceView[];
  selectedDayEvents: readonly CalendarEventOccurrenceView[];
  calendars: readonly CalendarView[];
  directoryUsers: readonly DirectoryUserSummary[];
  currentUserId: string;
  overlayUserIds: readonly string[];
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onGoToday: () => void;
  onSelectDate: (dateKey: string) => void;
  onSelectEvent: (event: CalendarEventOccurrenceView) => void;
  onCreateAtSelectedDate: () => void;
  onToggleLayer: (calendar: CalendarView) => void;
  onToggleOverlayUser: (userId: string) => void;
  onOpenCreateCalendar: () => void;
  onOpenEditCalendar: (calendar: CalendarView) => void;
  onOpenIcsDialog: () => void;
}

/**
 * CAL-1M 모바일 TimeTree식 2단 캘린더 뷰 (< md).
 * - cowork-mobile-bar Liquid Glass 상단 바 (홈 뒤로가기 · 월 이동 · 레이어 · +)
 * - 상단 컴팩트 7열 월간 달력(오늘 원형 강조 + 컬러 도트 1~3개)
 * - 하단 선택 날짜 풀블리드 오픈 리스트(px-5, 외곽 박스 금지, PhoneBar 여백 확보)
 */
export function CalendarMobileView({
  anchorDate,
  selectedDateKey,
  events,
  selectedDayEvents,
  calendars,
  directoryUsers,
  currentUserId,
  overlayUserIds,
  onPrevMonth,
  onNextMonth,
  onGoToday,
  onSelectDate,
  onSelectEvent,
  onCreateAtSelectedDate,
  onToggleLayer,
  onToggleOverlayUser,
  onOpenCreateCalendar,
  onOpenEditCalendar,
  onOpenIcsDialog,
}: CalendarMobileViewProps) {
  const navigate = useNavigate();
  const [layerSheetOpen, setLayerSheetOpen] = useState(false);

  const days = useMemo(() => getMonthGridDays(anchorDate), [anchorDate]);
  const eventsByDate = useMemo(() => groupEventsByDateKey(events, days), [events, days]);
  const selectedDate = parseDateKey(selectedDateKey) ?? anchorDate;
  const activeLayerCount = calendars.filter((c) => c.visible).length;

  const groupedCalendars = CALENDAR_SCOPE_ORDER.map((scope) => ({
    scope,
    label: CALENDAR_SCOPE_LABELS[scope],
    items: calendars.filter((cal) => cal.scopeType === scope),
  })).filter((group) => group.items.length > 0);

  const otherUsers = directoryUsers.filter((u) => u.id !== currentUserId);

  return (
    <div className="md:hidden flex-1 min-h-0 flex flex-col bg-surface">
      {/* Liquid Glass 상단 바 */}
      <header className="cowork-mobile-bar">
        <div className="cowork-mobile-bar-left gap-1.5 min-w-0">
          <Link
            to="/"
            className="cowork-liquid-glass-btn shrink-0"
            aria-label="홈으로 돌아가기"
          >
            <Icon name="arrow-left" size={17} />
          </Link>
          <div className="flex items-center gap-0.5 min-w-0">
            <Button
              variant="plain"
              size="xs"
              aria-label="이전 달"
              className="!w-7 !h-7 !p-0 text-quiet shrink-0"
              onClick={onPrevMonth}
            >
              <Icon name="chevron-left" size={16} />
            </Button>
            <button
              type="button"
              onClick={onGoToday}
              className="text-[16px] font-semibold tracking-[-0.02em] text-normal px-1 truncate cursor-pointer whitespace-nowrap"
            >
              {format(anchorDate, "yyyy년 M월")}
            </button>
            <Button
              variant="plain"
              size="xs"
              aria-label="다음 달"
              className="!w-7 !h-7 !p-0 text-quiet shrink-0"
              onClick={onNextMonth}
            >
              <Icon name="chevron-right" size={16} />
            </Button>
          </div>
        </div>

        <div className="cowork-mobile-bar-right gap-1.5 shrink-0">
          <button
            type="button"
            className="cowork-liquid-glass-btn !w-auto !px-2.5 gap-1 text-[12px] font-medium tabular-nums"
            aria-label="레이어 및 보기 설정"
            onClick={() => setLayerSheetOpen(true)}
          >
            <Icon name="layers" size={14} />
            <span>{activeLayerCount}</span>
          </button>
          <button
            type="button"
            className="cowork-liquid-primary-pill !w-9 !h-9 !p-0"
            aria-label="새 일정 추가"
            onClick={onCreateAtSelectedDate}
          >
            <Icon name="plus" size={18} />
          </button>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto pt-[calc(62px+env(safe-area-inset-top,0px))] pb-[calc(96px+env(safe-area-inset-bottom,0px))]">
        {/* 컴팩트 7열 월간 달력 */}
        <section className="px-3 pt-2.5 pb-3 border-b border-surface">
          <div className="grid grid-cols-7 mb-1">
            {WEEKDAY_LABELS_KO.map((label, idx) => (
              <div
                key={label}
                className={`text-center text-[11px] font-medium py-1 ${
                  idx === 0
                    ? "text-danger-on-quiet"
                    : idx === 6
                      ? "text-info-on-quiet"
                      : "text-quiet"
                }`}
              >
                {label}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-y-1">
            {days.map((day, idx) => {
              const dateKey = toDateKey(day);
              const inMonth = isSameCalendarMonth(day, anchorDate);
              const today = isToday(day);
              const selected = dateKey === selectedDateKey;
              const dayEvents = eventsByDate.get(dateKey) ?? [];
              const hasHoliday = dayEvents.some((ev) => ev.scopeType === "holiday");
              const colIdx = idx % 7;

              const dotColors = Array.from(
                new Set(dayEvents.map((ev) => resolveCalendarPalette(ev.colorToken).dot)),
              ).slice(0, 3);

              return (
                <button
                  key={dateKey}
                  type="button"
                  onClick={() => onSelectDate(dateKey)}
                  className="py-1 flex flex-col items-center gap-1 cursor-pointer"
                >
                  <span
                    className={`w-8 h-8 rounded-full inline-flex items-center justify-center text-[13px] tabular-nums transition-colors ${
                      today
                        ? "bg-brand text-brand-on-loud font-semibold"
                        : selected
                          ? "bg-surface-selected text-normal font-semibold"
                          : hasHoliday || colIdx === 0
                            ? inMonth
                              ? "text-danger-on-quiet font-medium"
                              : "text-danger-on-quiet/45"
                            : colIdx === 6
                              ? inMonth
                                ? "text-info-on-quiet font-medium"
                                : "text-info-on-quiet/45"
                              : inMonth
                                ? "text-normal font-medium"
                                : "text-quiet/45"
                    }`}
                  >
                    {day.getDate()}
                  </span>
                  <div className="h-[5px] flex items-center justify-center gap-[3px]">
                    {dotColors.map((color, dIdx) => (
                      <span
                        key={`${dateKey}:dot:${dIdx}`}
                        className="w-[4.5px] h-[4.5px] rounded-full"
                        style={{ backgroundColor: color }}
                        aria-hidden="true"
                      />
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 하단 선택 날짜 풀블리드 오픈 리스트 (px-5, 외곽 박스 없음) */}
        <section className="px-5 pt-4 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 pb-1">
            <div className="flex items-center gap-2">
              <h2 className="m-0 text-[15px] font-semibold tracking-[-0.02em] text-normal">
                {formatSelectedDateLabel(selectedDate)}
              </h2>
              {isToday(selectedDate) ? (
                <Badge color="brand" size="s">
                  오늘
                </Badge>
              ) : null}
            </div>
            <span className="text-[12px] text-quiet tabular-nums">
              {selectedDayEvents.length}건
            </span>
          </div>

          {selectedDayEvents.length === 0 ? (
            <div className="py-6">
              <CoworkEmptyState
                kind="empty"
                layout="compact"
                title="등록된 일정이 없어요"
                description="우측 상단 + 버튼으로 새 일정을 추가해 보세요."
              />
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-surface/70">
              {selectedDayEvents.map((ev) => {
                const palette = resolveCalendarPalette(ev.colorToken);
                const deepLink = resolveSafeDeepLink(ev.sourceAppSlug, ev.deepLinkPath);

                return (
                  <div key={`mob:${ev.occurrenceId}`} className="py-3 flex items-start gap-3">
                    <span
                      className="w-[3px] self-stretch min-h-[28px] rounded-full shrink-0 mt-0.5"
                      style={{ backgroundColor: palette.bar }}
                      aria-hidden="true"
                    />
                    <button
                      type="button"
                      onClick={() => onSelectEvent(ev)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <p className="m-0 text-[14px] font-medium text-normal leading-[1.35] truncate">
                        {ev.overlayUserName ? `[${ev.overlayUserName}] ${ev.title}` : ev.title}
                      </p>
                      <p className="m-0 mt-0.5 text-[12px] text-quiet tabular-nums truncate">
                        {ev.allDay
                          ? "종일"
                          : `${formatTimeShort(ev.startsAt)}–${formatTimeShort(ev.endsAt)}`}
                        {ev.location ? ` · ${ev.location}` : ""}
                        {ev.calendarName ? ` · ${ev.calendarName}` : ""}
                      </p>
                    </button>

                    {deepLink ? (
                      <Button
                        variant="plain"
                        size="xs"
                        aria-label="관련 앱 열기"
                        className="!w-8 !h-8 !p-0 text-quiet shrink-0"
                        onClick={() => {
                          if (deepLink.kind === "app") {
                            void navigate({
                              to: "/apps/$slug",
                              params: { slug: deepLink.slug },
                              search: { path: deepLink.path },
                            });
                            return;
                          }
                          void navigate({ to: deepLink.to as never });
                        }}
                      >
                        <Icon name="external-link" size={15} />
                      </Button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 모바일 레이어 · 팀원 겹쳐보기 풀페이지 시트 (고정 헤더 + 스크롤 본문 + 고정 푸터) */}
      <ResponsiveFormDialog
        id="calendar-mobile-layers-dialog"
        open={layerSheetOpen}
        label="캘린더 레이어 및 옵션"
        size="s"
        className="cowork-flush-dialog"
        onClose={() => setLayerSheetOpen(false)}
      >
        <div className="flex flex-col flex-1 min-h-0 w-full max-h-[85dvh] max-md:max-h-none max-md:h-full">
          <header className="shrink-0 px-5 pt-4 pb-3 border-b border-surface flex items-center justify-between gap-2 bg-surface">
            <h2 className="m-0 text-[18px] font-semibold text-normal">레이어 · 보기 설정</h2>
            <Button
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => setLayerSheetOpen(false)}
              className="!w-8 !h-8 !p-0 rounded-selector bg-surface-lowered text-quiet"
            >
              <Icon name="close" size={16} />
            </Button>
          </header>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 flex flex-col gap-5">
            <div className="flex flex-col gap-3">
              {groupedCalendars.map((group) => (
                <div key={group.scope} className="flex flex-col gap-1">
                  <span className="text-[11.5px] font-medium text-quiet">{group.label}</span>
                  {group.items.map((cal) => {
                    const palette = resolveCalendarPalette(cal.colorToken);
                    const canEditCalendar =
                      cal.canWrite &&
                      !cal.isReadOnly &&
                      cal.scopeType !== "external" &&
                      cal.scopeType !== "holiday";
                    return (
                      <div key={cal.layerKey} className="flex items-center gap-2">
                        <label className="flex items-center gap-2.5 py-1.5 min-w-0 flex-1 text-[13.5px] text-normal cursor-pointer">
                          <Checkbox
                            size="s"
                            checked={cal.visible}
                            onChange={() => onToggleLayer(cal)}
                          />
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: palette.dot }}
                          />
                          <span className="truncate">{cal.name}</span>
                        </label>
                        {canEditCalendar ? (
                          <Button
                            variant="plain"
                            size="xs"
                            aria-label={`${cal.name} 설정`}
                            className="!w-7 !h-7 !p-0 text-quiet hover:text-normal shrink-0"
                            onClick={() => {
                              setLayerSheetOpen(false);
                              onOpenEditCalendar(cal);
                            }}
                          >
                            <Icon name="settings" size={14} />
                          </Button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            {otherUsers.length > 0 ? (
              <>
                <Divider />
                <div className="flex flex-col gap-2">
                  <span className="text-[12px] font-semibold text-quiet">팀원 겹쳐보기</span>
                  <div className="flex flex-col gap-1">
                    {otherUsers.map((member) => (
                      <label
                        key={member.id}
                        className="flex items-center gap-2.5 py-1.5 text-[13px] text-normal cursor-pointer"
                      >
                        <Checkbox
                          size="s"
                          checked={overlayUserIds.includes(member.id)}
                          onChange={() => onToggleOverlayUser(member.id)}
                        />
                        <span className="truncate">{member.displayName}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </>
            ) : null}
          </div>

          <footer className="shrink-0 px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] md:py-3.5 border-t border-surface bg-surface flex items-center gap-2">
            <Button
              variant="outlined"
              size="s"
              className="flex-1"
              start={<Icon name="plus" size={14} />}
              onClick={() => {
                setLayerSheetOpen(false);
                onOpenCreateCalendar();
              }}
            >
              새 캘린더
            </Button>
            <Button
              variant="outlined"
              size="s"
              className="flex-1"
              start={<Icon name="download" size={14} />}
              onClick={() => {
                setLayerSheetOpen(false);
                onOpenIcsDialog();
              }}
            >
              .ics
            </Button>
          </footer>
        </div>
      </ResponsiveFormDialog>
    </div>
  );
}
