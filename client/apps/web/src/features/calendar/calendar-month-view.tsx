import { useMemo, useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { isToday } from "date-fns";
import type { CalendarEventOccurrenceView } from "@/shared/api/types";
import { Icon } from "@/shared/ui/icon";
import { resolveCalendarPalette } from "./calendar-colors";
import {
  formatTimeShort,
  getEventDaySpan,
  getMonthGridDays,
  groupEventsByDateKey,
  isEventDraggable,
  isSameCalendarMonth,
  toDateKey,
  WEEKDAY_LABELS_KO,
} from "./calendar-date";

interface CalendarMonthViewProps {
  anchorDate: Date;
  selectedDateKey: string;
  events: readonly CalendarEventOccurrenceView[];
  onSelectDate: (dateKey: string) => void;
  onCreateAtDate: (dateKey: string) => void;
  onSelectEvent: (event: CalendarEventOccurrenceView) => void;
  onMoveEventToDate: (event: CalendarEventOccurrenceView, targetDateKey: string) => void;
}

const MAX_PILLS_PER_CELL = 3;

/**
 * CAL-1 월간 7열 그리드 뷰.
 * 순백 캔버스 + 1px 구분선, Amie식 좌측 2px 컬러 바 + 파스텔 틴트 필, @dnd-kit/core 날짜 이동.
 */
export function CalendarMonthView({
  anchorDate,
  selectedDateKey,
  events,
  onSelectDate,
  onCreateAtDate,
  onSelectEvent,
  onMoveEventToDate,
}: CalendarMonthViewProps) {
  const [activeEvent, setActiveEvent] = useState<CalendarEventOccurrenceView | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const days = useMemo(() => getMonthGridDays(anchorDate), [anchorDate]);
  const eventsByDate = useMemo(() => groupEventsByDateKey(events, days), [events, days]);
  const rowCount = Math.ceil(days.length / 7);

  const handleDragStart = (event: DragStartEvent) => {
    const item = event.active.data.current?.calendarEvent as CalendarEventOccurrenceView | undefined;
    setActiveEvent(item ?? null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveEvent(null);
    const dragged = event.active.data.current?.calendarEvent as CalendarEventOccurrenceView | undefined;
    const targetDateKey = event.over?.data.current?.dateKey as string | undefined;
    if (!dragged || !targetDateKey) return;
    const sourceDateKey = getEventDaySpan(dragged).startKey;
    if (sourceDateKey === targetDateKey) return;
    onMoveEventToDate(dragged, targetDateKey);
  };

  return (
    <DndContext
      sensors={sensors}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveEvent(null)}
    >
      <div className="flex-1 min-h-0 flex flex-col bg-surface select-none">
        {/* 요일 헤더 */}
        <div className="grid grid-cols-7 border-b border-surface shrink-0">
          {WEEKDAY_LABELS_KO.map((label, idx) => (
            <div
              key={label}
              className={`h-8 px-2.5 flex items-center text-[11.5px] font-medium ${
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

        {/* 5~6주 순백 그리드 */}
        <div
          className="flex-1 min-h-0 grid grid-cols-7"
          style={{ gridTemplateRows: `repeat(${rowCount}, minmax(96px, 1fr))` }}
        >
          {days.map((day, idx) => {
            const dateKey = toDateKey(day);
            const inMonth = isSameCalendarMonth(day, anchorDate);
            const today = isToday(day);
            const selected = dateKey === selectedDateKey;
            const dayEvents = eventsByDate.get(dateKey) ?? [];
            const hasHoliday = dayEvents.some((ev) => ev.scopeType === "holiday");
            const visibleEvents = dayEvents.slice(0, MAX_PILLS_PER_CELL);
            const hiddenCount = Math.max(0, dayEvents.length - MAX_PILLS_PER_CELL);

            return (
              <MonthDayCell
                key={dateKey}
                day={day}
                dateKey={dateKey}
                colIndex={idx % 7}
                isLastRow={Math.floor(idx / 7) === rowCount - 1}
                inMonth={inMonth}
                today={today}
                selected={selected}
                hasHoliday={hasHoliday}
                visibleEvents={visibleEvents}
                hiddenCount={hiddenCount}
                onSelectDate={onSelectDate}
                onCreateAtDate={onCreateAtDate}
                onSelectEvent={onSelectEvent}
              />
            );
          })}
        </div>
      </div>

      <DragOverlay dropAnimation={null}>
        {activeEvent ? <MonthEventPillPreview event={activeEvent} /> : null}
      </DragOverlay>
    </DndContext>
  );
}

interface MonthDayCellProps {
  day: Date;
  dateKey: string;
  colIndex: number;
  isLastRow: boolean;
  inMonth: boolean;
  today: boolean;
  selected: boolean;
  hasHoliday: boolean;
  visibleEvents: readonly CalendarEventOccurrenceView[];
  hiddenCount: number;
  onSelectDate: (dateKey: string) => void;
  onCreateAtDate: (dateKey: string) => void;
  onSelectEvent: (event: CalendarEventOccurrenceView) => void;
}

function MonthDayCell({
  day,
  dateKey,
  colIndex,
  isLastRow,
  inMonth,
  today,
  selected,
  hasHoliday,
  visibleEvents,
  hiddenCount,
  onSelectDate,
  onCreateAtDate,
  onSelectEvent,
}: MonthDayCellProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: `month-cell:${dateKey}`,
    data: { dateKey },
  });

  const dayNumberColor = today
    ? "bg-brand text-brand-on-loud"
    : hasHoliday || colIndex === 0
      ? inMonth
        ? "text-danger-on-quiet"
        : "text-danger-on-quiet/50"
      : colIndex === 6
        ? inMonth
          ? "text-info-on-quiet"
          : "text-info-on-quiet/50"
        : inMonth
          ? "text-normal"
          : "text-quiet/55";

  return (
    <div
      ref={setNodeRef}
      data-date-key={dateKey}
      onClick={() => onSelectDate(dateKey)}
      onDoubleClick={() => onCreateAtDate(dateKey)}
      className={`min-w-0 min-h-0 p-1.5 flex flex-col gap-1 transition-colors cursor-pointer ${
        !isLastRow ? "border-b border-surface" : ""
      } ${colIndex < 6 ? "border-e border-surface" : ""} ${
        isOver
          ? "bg-brand-quiet/60"
          : selected
            ? "bg-surface-raised"
            : inMonth
              ? "bg-surface hover:bg-surface-hover/50"
              : "bg-surface-lowered/35 hover:bg-surface-lowered/60"
      }`}
    >
      <div className="flex items-center justify-between gap-1 px-0.5">
        <span
          className={`inline-flex items-center justify-center min-w-[22px] h-[22px] px-1 rounded-full text-[12px] leading-none tabular-nums ${
            today ? "font-semibold" : "font-medium"
          } ${dayNumberColor}`}
        >
          {day.getDate()}
        </span>
      </div>

      <div className="flex-1 min-h-0 flex flex-col gap-1 overflow-hidden">
        {visibleEvents.map((ev) => (
          <DraggableMonthEventPill
            key={`${dateKey}:${ev.occurrenceId}`}
            dateKey={dateKey}
            event={ev}
            onSelectEvent={onSelectEvent}
          />
        ))}
        {hiddenCount > 0 ? (
          <button
            type="button"
            className="text-left px-1.5 text-[11px] font-medium text-quiet hover:text-normal cursor-pointer truncate"
            onClick={(e) => {
              e.stopPropagation();
              onSelectDate(dateKey);
            }}
          >
            +{hiddenCount} 더보기
          </button>
        ) : null}
      </div>
    </div>
  );
}

function DraggableMonthEventPill({
  dateKey,
  event,
  onSelectEvent,
}: {
  dateKey: string;
  event: CalendarEventOccurrenceView;
  onSelectEvent: (event: CalendarEventOccurrenceView) => void;
}) {
  const draggable = isEventDraggable(event);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `month-ev:${dateKey}:${event.occurrenceId}`,
    data: { calendarEvent: event },
    disabled: !draggable,
  });

  const palette = resolveCalendarPalette(event.colorToken);
  const isHoliday = event.scopeType === "holiday";

  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      onClick={(e) => {
        e.stopPropagation();
        onSelectEvent(event);
      }}
      title={event.title}
      className={`w-full min-w-0 h-[21px] px-1.5 rounded-[5px] flex items-center gap-1 text-[11.5px] leading-none text-left transition-opacity ${
        draggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
      } ${isDragging ? "opacity-35" : "hover:opacity-85"}`}
      style={{
        backgroundColor: isHoliday
          ? "var(--hkui-sys-color-danger-fill-quiet)"
          : palette.bg,
        color: isHoliday
          ? "var(--hkui-sys-color-danger-on-quiet)"
          : palette.text,
        borderInlineStart: isHoliday ? `2px solid var(--hkui-sys-color-danger-fill-loud)` : `2px solid ${palette.bar}`,
        outline: event.overlayUserId ? `1px dashed ${palette.border}` : undefined,
      }}
    >
      {event.sourceAppSlug ? (
        <Icon name="external-link" size={10} className="shrink-0 opacity-75" />
      ) : null}
      {!event.allDay && !isHoliday ? (
        <span className="tabular-nums opacity-75 shrink-0 text-[10.5px]">
          {formatTimeShort(event.startsAt)}
        </span>
      ) : null}
      <span className="truncate font-medium">
        {event.overlayUserName ? `[${event.overlayUserName}] ${event.title}` : event.title}
      </span>
    </button>
  );
}

function MonthEventPillPreview({ event }: { event: CalendarEventOccurrenceView }) {
  const palette = resolveCalendarPalette(event.colorToken);
  return (
    <div
      className="h-[22px] max-w-[180px] px-2 rounded-[5px] flex items-center gap-1 text-[11.5px] font-medium"
      style={{
        backgroundColor: palette.bg,
        color: palette.text,
        borderInlineStart: `2px solid ${palette.bar}`,
      }}
    >
      <span className="truncate">{event.title}</span>
    </div>
  );
}
