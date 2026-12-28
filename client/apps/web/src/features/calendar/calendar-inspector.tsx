import type { CSSProperties } from "react";
import { useNavigate } from "@tanstack/react-router";
import { isToday } from "date-fns";
import { Badge, Button, Checkbox, Divider } from "@haekii-studio/ui-react";
import type { CalendarEventOccurrenceView, CalendarView } from "@/shared/api/types";
import { Icon } from "@/shared/ui/icon";
import { useResizablePanel, WorkspacePanelResizer } from "@/shared/ui/layout/panel-resizer";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";
import {
  CALENDAR_SCOPE_LABELS,
  CALENDAR_SCOPE_ORDER,
  resolveCalendarPalette,
} from "./calendar-colors";
import {
  formatSelectedDateLabel,
  formatTimeShort,
  parseDateKey,
  resolveSafeDeepLink,
} from "./calendar-date";

interface CalendarInspectorProps {
  selectedDateKey: string;
  selectedDayEvents: readonly CalendarEventOccurrenceView[];
  calendars: readonly CalendarView[];
  onClose: () => void;
  onSelectEvent: (event: CalendarEventOccurrenceView) => void;
  onCreateAtSelectedDate: () => void;
  onToggleLayer: (calendar: CalendarView) => void;
  onOpenCreateCalendar: () => void;
  onOpenEditCalendar: (calendar: CalendarView) => void;
  onOpenIcsDialog: () => void;
}

/**
 * 데스크톱 우측 ◨ 토글 인스펙터 (기본 560px · 리사이즈 320~640px, L1 도킹 카드).
 * 알림함·채팅 우측 패널과 동일한 너비 및 리사이즈 규격을 따릅니다.
 */
export function CalendarInspector({
  selectedDateKey,
  selectedDayEvents,
  calendars,
  onClose,
  onSelectEvent,
  onCreateAtSelectedDate,
  onToggleLayer,
  onOpenCreateCalendar,
  onOpenEditCalendar,
  onOpenIcsDialog,
}: CalendarInspectorProps) {
  const navigate = useNavigate();
  const { setPanelResizing } = useWorkspaceShell();
  const { setPanelNode, width, resizerProps } = useResizablePanel({
    storageKey: "cowork:ws:aside-calendar-width:v2",
    defaultWidth: 560,
    minWidth: 320,
    maxWidth: 640,
    edge: "start",
    maxViewportRatio: 0.5,
    onResizingChange: setPanelResizing,
  });

  const parsedDate = parseDateKey(selectedDateKey) ?? new Date();
  const today = isToday(parsedDate);

  const groupedCalendars = CALENDAR_SCOPE_ORDER.map((scope) => ({
    scope,
    label: CALENDAR_SCOPE_LABELS[scope],
    items: calendars.filter((cal) => cal.scopeType === scope),
  })).filter((group) => group.items.length > 0);

  return (
    <aside
      ref={setPanelNode}
      className="cowork-ws-aside hidden md:flex flex-col shrink-0 h-full bg-surface md:border-l border-surface"
      style={{ "--cowork-aside-width": `${width}px` } as CSSProperties}
      aria-label="선택 날짜 및 레이어 패널"
    >
      <WorkspacePanelResizer {...resizerProps} label="캘린더 패널 너비 조절" />

      {/* 선택 날짜 헤더 */}
      <div className="px-5 py-3.5 border-b border-surface flex items-start justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h2 className="m-0 text-[15px] leading-5 font-semibold tracking-[-0.02em] text-normal truncate">
              {formatSelectedDateLabel(parsedDate)}
            </h2>
            {today ? (
              <Badge color="brand" size="s">
                오늘
              </Badge>
            ) : null}
          </div>
          <p className="m-0 mt-1 text-[12px] text-quiet tabular-nums">
            일정 {selectedDayEvents.length}건
          </p>
        </div>

        <Button
          variant="plain"
          size="xs"
          aria-label="우측 패널 닫기"
          onClick={onClose}
          className="!w-7 !h-7 !p-0 rounded-selector bg-surface-lowered text-quiet hover:text-normal shrink-0"
        >
          <Icon name="close" size={14} />
        </Button>
      </div>

      {/* 본문 스크롤 */}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 flex flex-col gap-5">
        {/* 이날의 항목 */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="m-0 text-[12px] font-semibold text-quiet">
              이날의 항목 ({selectedDayEvents.length})
            </h3>
          </div>

          {selectedDayEvents.length === 0 ? (
            <p className="m-0 py-6 text-[12.5px] text-quiet text-center rounded-field bg-surface-lowered/60">
              등록된 일정이 없어요.
            </p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {selectedDayEvents.map((ev) => {
                const palette = resolveCalendarPalette(ev.colorToken);
                const deepLink = resolveSafeDeepLink(ev.sourceAppSlug, ev.deepLinkPath);

                return (
                  <div
                    key={`insp:${ev.occurrenceId}`}
                    className="group rounded-field px-3 py-2.5 flex items-start gap-2 hover:bg-surface-hover transition-colors"
                    style={{
                      backgroundColor: "var(--hkui-sys-color-surface-raised)",
                      borderInlineStart: `2.5px solid ${palette.bar}`,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectEvent(ev)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <p className="m-0 text-[13px] font-semibold text-normal leading-[1.35] truncate">
                        {ev.overlayUserName ? `[${ev.overlayUserName}] ${ev.title}` : ev.title}
                      </p>
                      <p className="m-0 mt-0.5 text-[11.5px] text-quiet tabular-nums truncate">
                        {ev.allDay
                          ? "종일"
                          : `${formatTimeShort(ev.startsAt)}–${formatTimeShort(ev.endsAt)}`}
                        {ev.calendarName ? ` · ${ev.calendarName}` : ""}
                      </p>
                    </button>

                    {deepLink ? (
                      <button
                        type="button"
                        aria-label={`${ev.sourceAppSlug ?? "관련 앱"}에서 열기`}
                        title={`${ev.sourceAppSlug ?? "관련 앱"}에서 열기`}
                        className="w-6 h-6 rounded-selector inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-surface-active shrink-0 cursor-pointer"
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
                        <Icon name="external-link" size={13} />
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <Divider />

        {/* 표시 중인 레이어 */}
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="m-0 text-[12px] font-semibold text-quiet">표시 중인 레이어</h3>
            <div className="flex items-center gap-1">
              <Button
                variant="plain"
                size="xs"
                aria-label=".ics 가져오기 및 내보내기"
                title=".ics 가져오기 · 내보내기"
                className="!w-6 !h-6 !p-0 text-quiet hover:text-normal"
                onClick={onOpenIcsDialog}
              >
                <Icon name="download" size={13} />
              </Button>
              <Button
                variant="plain"
                size="xs"
                aria-label="새 캘린더 만들기"
                title="새 캘린더"
                className="!w-6 !h-6 !p-0 text-quiet hover:text-normal"
                onClick={onOpenCreateCalendar}
              >
                <Icon name="plus" size={14} />
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            {groupedCalendars.map((group) => (
              <div key={group.scope} className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-quiet px-0.5">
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
                      className="flex items-center gap-2 py-1 px-1 -mx-1 rounded-selector hover:bg-surface-hover group"
                    >
                      <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                        <Checkbox
                          size="s"
                          checked={cal.visible}
                          onChange={() => onToggleLayer(cal)}
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: palette.dot }}
                          aria-hidden="true"
                        />
                        <span className="text-[12.5px] text-normal truncate">
                          {cal.name}
                        </span>
                      </label>
                      {canEditCalendar ? (
                        <button
                          type="button"
                          aria-label={`${cal.name} 설정`}
                          className="w-5 h-5 rounded-[4px] inline-flex items-center justify-center text-quiet opacity-0 group-hover:opacity-100 hover:text-normal transition-opacity cursor-pointer"
                          onClick={() => onOpenEditCalendar(cal)}
                        >
                          <Icon name="settings" size={12} />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* 하단 보조 버튼 */}
      <div className="px-5 py-3.5 border-t border-surface shrink-0">
        <Button
          variant="outlined"
          size="s"
          className="w-full"
          start={<Icon name="plus" size={14} />}
          onClick={onCreateAtSelectedDate}
        >
          이 날짜에 일정 추가
        </Button>
      </div>
    </aside>
  );
}
