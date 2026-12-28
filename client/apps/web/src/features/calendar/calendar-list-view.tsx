import { useMemo } from "react";
import { format, isToday } from "date-fns";
import { ko } from "date-fns/locale";
import { Badge, Button } from "@haekii-studio/ui-react";
import type { CalendarEventOccurrenceView } from "@/shared/api/types";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { CALENDAR_SCOPE_LABELS, resolveCalendarPalette } from "./calendar-colors";
import { formatTimeShort, getEventDaySpan, safeParseIso } from "./calendar-date";

interface CalendarListViewProps {
  events: readonly CalendarEventOccurrenceView[];
  onSelectDate: (dateKey: string) => void;
  onSelectEvent: (event: CalendarEventOccurrenceView) => void;
  onCreateEvent: () => void;
}

/**
 * 목록(Agenda) 뷰: 기간 내 날짜별 그룹 오픈 리스트.
 */
export function CalendarListView({
  events,
  onSelectDate,
  onSelectEvent,
  onCreateEvent,
}: CalendarListViewProps) {
  const groups = useMemo(() => {
    const map = new Map<string, { date: Date; items: CalendarEventOccurrenceView[] }>();
    const sorted = [...events].sort(
      (a, b) => safeParseIso(a.startsAt).getTime() - safeParseIso(b.startsAt).getTime(),
    );
    for (const event of sorted) {
      const span = getEventDaySpan(event);
      const key = span.startKey;
      const existing = map.get(key);
      if (existing) {
        existing.items.push(event);
      } else {
        map.set(key, { date: span.startDate, items: [event] });
      }
    }
    return Array.from(map.entries()).map(([dateKey, group]) => ({
      dateKey,
      ...group,
    }));
  }, [events]);

  if (groups.length === 0) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-6">
        <CoworkEmptyState
          kind="empty"
          size="m"
          title="표시할 일정이 없어요"
          description="새 일정을 추가하거나 레이어 필터를 조정해 보세요."
          actions={
            <Button color="brand" size="s" start={<Icon name="plus" size={14} />} onClick={onCreateEvent}>
              새 일정 만들기
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 md:px-6 py-5">
      <div className="w-full max-w-[720px] mx-auto flex flex-col gap-6">
        {groups.map((group) => {
          const today = isToday(group.date);
          return (
            <section key={group.dateKey} className="flex flex-col gap-1">
              <button
                type="button"
                onClick={() => onSelectDate(group.dateKey)}
                className="flex items-center gap-2 pb-1.5 border-b border-surface text-left cursor-pointer"
              >
                <span
                  className={`text-[13px] font-semibold ${
                    today ? "text-normal" : "text-normal"
                  }`}
                >
                  {format(group.date, "M월 d일 (EEE)", { locale: ko })}
                </span>
                {today ? (
                  <Badge color="brand" size="s">
                    오늘
                  </Badge>
                ) : null}
                <span className="text-[11.5px] text-quiet ml-auto tabular-nums">
                  {group.items.length}건
                </span>
              </button>

              <div className="flex flex-col divide-y divide-surface/60">
                {group.items.map((ev) => {
                  const palette = resolveCalendarPalette(ev.colorToken);
                  return (
                    <button
                      key={ev.occurrenceId}
                      type="button"
                      onClick={() => onSelectEvent(ev)}
                      className="w-full py-2.5 px-2 -mx-2 rounded-field flex items-center gap-3 text-left hover:bg-surface-hover transition-colors cursor-pointer"
                    >
                      <span
                        className="w-1 h-8 rounded-full shrink-0"
                        style={{ backgroundColor: palette.bar }}
                        aria-hidden="true"
                      />
                      <span className="w-[86px] shrink-0 text-[12px] text-quiet tabular-nums">
                        {ev.allDay
                          ? "종일"
                          : `${formatTimeShort(ev.startsAt)}–${formatTimeShort(ev.endsAt)}`}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="m-0 text-[13.5px] font-medium text-normal truncate flex items-center gap-1.5">
                          <span className="truncate">
                            {ev.overlayUserName ? `[${ev.overlayUserName}] ${ev.title}` : ev.title}
                          </span>
                          {ev.isRecurring ? (
                            <Icon name="refresh" size={12} className="text-quiet shrink-0" />
                          ) : null}
                          {ev.sourceAppSlug ? (
                            <Icon name="external-link" size={12} className="text-quiet shrink-0" />
                          ) : null}
                        </p>
                        {ev.location ? (
                          <p className="m-0 mt-0.5 text-[11.5px] text-quiet truncate">
                            {ev.location}
                          </p>
                        ) : null}
                      </div>
                      <Badge color={palette.badgeColor} size="s" className="shrink-0 hidden sm:inline-flex">
                        {ev.calendarName || CALENDAR_SCOPE_LABELS[ev.scopeType]}
                      </Badge>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
