import type { CSSProperties } from "react";
import { useNavigate } from "@tanstack/react-router";
import { isToday } from "date-fns";
import { Badge, Button } from "@haekii-studio/ui-react";
import type { CalendarEventOccurrenceView } from "@/shared/api/types";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { useResizablePanel, WorkspacePanelResizer } from "@/shared/ui/layout/panel-resizer";
import { WorkspaceAsideBackdrop } from "@/shared/ui/layout/workspace-aside-backdrop";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";
import { resolveCalendarPalette } from "./calendar-colors";
import {
  formatSelectedDateLabel,
  formatTimeShort,
  parseDateKey,
  resolveSafeDeepLink,
} from "./calendar-date";

interface CalendarInspectorProps {
  overlay?: boolean;
  selectedDateKey: string;
  selectedDayEvents: readonly CalendarEventOccurrenceView[];
  onClose: () => void;
  onSelectEvent: (event: CalendarEventOccurrenceView) => void;
  onCreateAtSelectedDate: () => void;
}

/**
 * 데스크톱 우측 ◨ 토글 인스펙터 (기본 560px · 리사이즈 320~640px, 와이드 L1 도킹 / 태블릿 오버레이).
 * 알림함·채팅 우측 패널과 동일한 너비 및 리사이즈 규격을 따릅니다.
 */
export function CalendarInspector({
  overlay = false,
  selectedDateKey,
  selectedDayEvents,
  onClose,
  onSelectEvent,
  onCreateAtSelectedDate,
}: CalendarInspectorProps) {
  const navigate = useNavigate();
  const { setPanelResizing } = useWorkspaceShell();
  const { setPanelNode, width, resizerProps } = useResizablePanel({
    storageKey: "cowork:ws:aside-calendar-width:v2",
    defaultWidth: 560,
    minWidth: 320,
    maxWidth: 640,
    edge: "start",
    overlay,
    maxViewportRatio: 0.5,
    onResizingChange: setPanelResizing,
  });

  const parsedDate = parseDateKey(selectedDateKey) ?? new Date();
  const today = isToday(parsedDate);

  return (
    <>
      {overlay ? (
        <WorkspaceAsideBackdrop
          open={overlay}
          label="선택 날짜 일정 패널 닫기"
          onClose={onClose}
        />
      ) : null}
      <aside
        ref={setPanelNode}
        data-overlay={overlay ? "true" : undefined}
        className={
          overlay
            ? "cowork-ws-aside hidden md:flex flex-col shrink-0 bg-surface"
            : "cowork-ws-aside hidden md:flex flex-col shrink-0 h-full bg-surface md:border-l border-surface"
        }
        style={{ "--cowork-aside-width": `${width}px` } as CSSProperties}
        aria-label="선택 날짜 일정 패널"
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
      <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 flex flex-col">
        {/* 이날의 항목 */}
        <section className="flex-1 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="m-0 text-[12px] font-semibold text-quiet">
              이날의 항목 ({selectedDayEvents.length})
            </h3>
          </div>

          {selectedDayEvents.length === 0 ? (
            <div className="flex-1 min-h-[260px] flex items-center justify-center">
              <CoworkEmptyState
                kind="empty"
                layout="compact"
                title="등록된 일정이 없어요"
                description="이 날짜에 새 일정을 추가해 보세요."
              />
            </div>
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
                      <Button
                        variant="plain"
                        size="xs"
                        aria-label={`${ev.sourceAppSlug ?? "관련 앱"}에서 열기`}
                        title={`${ev.sourceAppSlug ?? "관련 앱"}에서 열기`}
                        className="!w-6 !h-6 !p-0 text-quiet hover:text-normal shrink-0"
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
                      </Button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 하단 보조 버튼 */}
      <div className="px-5 py-3.5 border-t border-surface shrink-0">
        <Button
          variant="outlined"
          size="m"
          className="w-full"
          start={<Icon name="plus" size={14} />}
          onClick={onCreateAtSelectedDate}
        >
          이 날짜에 일정 추가
        </Button>
      </div>
    </aside>
    </>
  );
}
