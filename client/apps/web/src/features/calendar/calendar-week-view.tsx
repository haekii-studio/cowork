import { useEffect, useMemo, useRef, useState } from "react";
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
  formatHourLabel,
  formatTimeShort,
  getWeekDays,
  groupEventsByDateKey,
  isEventDraggable,
  layoutOverlappingEvents,
  pad2,
  toDateKey,
  WEEKDAY_LABELS_KO,
} from "./calendar-date";

interface CalendarWeekViewProps {
  anchorDate: Date;
  selectedDateKey: string;
  events: readonly CalendarEventOccurrenceView[];
  onSelectDate: (dateKey: string) => void;
  onCreateAtSlot: (dateKey: string, hour: number) => void;
  onSelectEvent: (event: CalendarEventOccurrenceView) => void;
  onMoveEventToSlot: (
    event: CalendarEventOccurrenceView,
    targetDateKey: string,
    targetMinutes: number,
  ) => void;
}

const HOUR_HEIGHT = 56;
const HALF_HOUR_HEIGHT = HOUR_HEIGHT / 2;
const HOURS = Array.from({ length: 24 }, (_, i) => i);

/**
 * CAL-2 주간 타임 그리드 뷰.
 * - 요일 헤더 + 종일 행 + 00:00~23:00 스크롤 타임 그리드(초기 08:00 자동 스크롤)
 * - 현재 시각 라인(점 + 실선) · 겹침 컬럼 분할 · @dnd-kit/core 시간대 드롭 이동
 */
export function CalendarWeekView({
  anchorDate,
  selectedDateKey,
  events,
  onSelectDate,
  onCreateAtSlot,
  onSelectEvent,
  onMoveEventToSlot,
}: CalendarWeekViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [activeEvent, setActiveEvent] = useState<CalendarEventOccurrenceView | null>(null);
  const [nowMinutes, setNowMinutes] = useState(() => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const days = useMemo(() => getWeekDays(anchorDate), [anchorDate]);
  const eventsByDate = useMemo(() => groupEventsByDateKey(events, days), [events, days]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 8 * HOUR_HEIGHT - 16;
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = new Date();
      setNowMinutes(now.getHours() * 60 + now.getMinutes());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const handleDragStart = (event: DragStartEvent) => {
    const item = event.active.data.current?.calendarEvent as CalendarEventOccurrenceView | undefined;
    setActiveEvent(item ?? null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveEvent(null);
    const dragged = event.active.data.current?.calendarEvent as CalendarEventOccurrenceView | undefined;
    const dropDateKey = event.over?.data.current?.dateKey as string | undefined;
    const dropMinutes = event.over?.data.current?.minutes as number | undefined;
    if (!dragged || !dropDateKey || dropMinutes === undefined) return;
    onMoveEventToSlot(dragged, dropDateKey, dropMinutes);
  };

  return (
    <DndContext
      sensors={sensors}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveEvent(null)}
    >
      {/* 단일 스크롤 컨테이너 + sticky 헤더/종일 행으로 스크롤바 너비 오차 0px 보장 */}
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-y-auto relative bg-surface select-none"
      >
        <div className="sticky top-0 z-30 bg-surface">
          {/* 상단 요일 헤더 */}
          <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b border-surface">
            <div className="border-e border-surface flex items-end justify-end pr-2 pb-1.5 text-[10.5px] text-quiet">
              GMT+9
            </div>
            {days.map((day, idx) => {
              const dateKey = toDateKey(day);
              const today = isToday(day);
              const selected = dateKey === selectedDateKey;
              const dayEvents = eventsByDate.get(dateKey) ?? [];
              const hasHoliday = dayEvents.some((ev) => ev.scopeType === "holiday");

              return (
                <button
                  key={dateKey}
                  type="button"
                  onClick={() => onSelectDate(dateKey)}
                  className={`py-2 px-1 flex flex-col items-center gap-1 cursor-pointer transition-colors ${
                    idx < 6 ? "border-e border-surface" : ""
                  } ${selected ? "bg-surface-raised" : "hover:bg-surface-hover/50"}`}
                >
                  <span
                    className={`text-[11px] font-medium ${
                      hasHoliday || idx === 0
                        ? "text-danger-on-quiet"
                        : idx === 6
                          ? "text-info-on-quiet"
                          : "text-quiet"
                    }`}
                  >
                    {WEEKDAY_LABELS_KO[idx]}
                  </span>
                  <span
                    className={`w-7 h-7 rounded-full inline-flex items-center justify-center text-[13.5px] tabular-nums ${
                      today
                        ? "bg-brand text-brand-on-loud font-semibold"
                        : hasHoliday || idx === 0
                          ? "text-danger-on-quiet font-medium"
                          : "text-normal font-medium"
                    }`}
                  >
                    {day.getDate()}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 종일 / 공휴일 행 (스크롤 시 아래 블록이 비치지 않도록 불투명 합성 배경) */}
          <div
            className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b border-surface"
            style={{
              backgroundColor:
                "color-mix(in oklch, var(--hkui-sys-color-surface-lowered) 45%, var(--hkui-sys-color-surface-default))",
            }}
          >
            <div className="border-e border-surface px-1.5 py-1.5 flex items-start justify-end text-[10.5px] text-quiet">
              종일
            </div>
            {days.map((day, idx) => {
              const dateKey = toDateKey(day);
              const allDayItems = (eventsByDate.get(dateKey) ?? []).filter(
                (ev) => ev.allDay || ev.scopeType === "holiday",
              );
              return (
                <div
                  key={`allday:${dateKey}`}
                  className={`min-w-0 min-h-[28px] p-1 flex flex-col gap-1 ${
                    idx < 6 ? "border-e border-surface" : ""
                  }`}
                >
                  {allDayItems.map((ev) => {
                    const palette = resolveCalendarPalette(ev.colorToken);
                    const isHoliday = ev.scopeType === "holiday";
                    return (
                      <button
                        key={`ad:${dateKey}:${ev.occurrenceId}`}
                        type="button"
                        onClick={() => onSelectEvent(ev)}
                        className="w-full min-w-0 h-[20px] px-1.5 rounded-[4px] flex items-center text-[11px] font-medium truncate cursor-pointer hover:opacity-85"
                        style={{
                          backgroundColor: isHoliday
                            ? "var(--hkui-sys-color-danger-fill-quiet)"
                            : palette.bg,
                          color: isHoliday
                            ? "var(--hkui-sys-color-danger-on-quiet)"
                            : palette.text,
                          borderInlineStart: `2px solid ${
                            isHoliday ? "var(--hkui-sys-color-danger-fill-loud)" : palette.bar
                          }`,
                        }}
                      >
                        <span className="truncate">{ev.title}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>

        {/* 타임 그리드 (00:00 ~ 23:00) */}
        <div
          className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))] relative"
          style={{ height: `${24 * HOUR_HEIGHT}px` }}
        >
            {/* 시각 축 */}
            <div className="border-e border-surface relative">
              {HOURS.map((hour) => (
                <div
                  key={hour}
                  className="absolute left-0 right-0 pr-2 text-right text-[10.5px] text-quiet tabular-nums"
                  style={{ top: `${hour * HOUR_HEIGHT - 7}px` }}
                >
                  {hour > 0 ? formatHourLabel(hour) : ""}
                </div>
              ))}
            </div>

            {/* 7일 컬럼 */}
            {days.map((day, idx) => {
              const dateKey = toDateKey(day);
              const today = isToday(day);
              const dayEvents = eventsByDate.get(dateKey) ?? [];
              const placed = layoutOverlappingEvents(dayEvents, day);

              return (
                <div
                  key={`col:${dateKey}`}
                  className={`relative min-w-0 ${idx < 6 ? "border-e border-surface" : ""}`}
                >
                  {/* 30분 드롭 슬롯 */}
                  {HOURS.map((hour) => (
                    <div key={`h:${dateKey}:${hour}`} className="relative" style={{ height: `${HOUR_HEIGHT}px` }}>
                      <WeekDropSlot
                        dateKey={dateKey}
                        minutes={hour * 60}
                        top={0}
                        isHourLine
                        onSelectDate={onSelectDate}
                        onCreateAtSlot={() => onCreateAtSlot(dateKey, hour)}
                      />
                      <WeekDropSlot
                        dateKey={dateKey}
                        minutes={hour * 60 + 30}
                        top={HALF_HOUR_HEIGHT}
                        isHourLine={false}
                        onSelectDate={onSelectDate}
                        onCreateAtSlot={() => onCreateAtSlot(dateKey, hour)}
                      />
                    </div>
                  ))}

                  {/* 빨간 현재 시각 라인 */}
                  {today ? (
                    <div
                      className="pointer-events-none absolute left-0 right-0 z-20 flex items-center"
                      style={{ top: `${(nowMinutes / 60) * HOUR_HEIGHT}px` }}
                    >
                      <span
                        className="w-2 h-2 rounded-full -ml-1 shrink-0"
                        style={{ backgroundColor: "var(--hkui-sys-color-danger-fill-loud)" }}
                      />
                      <span
                        className="flex-1 h-[1.5px]"
                        style={{ backgroundColor: "var(--hkui-sys-color-danger-fill-loud)" }}
                      />
                    </div>
                  ) : null}

                  {/* 일정 블록 (겹침 가로 컬럼 분할) */}
                  {placed.map((item) => (
                    <DraggableWeekEventBlock
                      key={`wk:${dateKey}:${item.event.occurrenceId}`}
                      dateKey={dateKey}
                      event={item.event}
                      top={(item.startMinutes / 60) * HOUR_HEIGHT}
                      height={Math.max(22, ((item.endMinutes - item.startMinutes) / 60) * HOUR_HEIGHT - 2)}
                      column={item.column}
                      totalColumns={item.totalColumns}
                      onSelectEvent={onSelectEvent}
                    />
                  ))}
                </div>
              );
            })}
        </div>
      </div>

      <DragOverlay dropAnimation={null}>
        {activeEvent ? <WeekEventPreview event={activeEvent} /> : null}
      </DragOverlay>
    </DndContext>
  );
}

function WeekDropSlot({
  dateKey,
  minutes,
  top,
  isHourLine,
  onSelectDate,
  onCreateAtSlot,
}: {
  dateKey: string;
  minutes: number;
  top: number;
  isHourLine: boolean;
  onSelectDate: (dateKey: string) => void;
  onCreateAtSlot: () => void;
}) {
  const hh = pad2(Math.floor(minutes / 60));
  const mm = pad2(minutes % 60);
  const { setNodeRef, isOver } = useDroppable({
    id: `week-slot:${dateKey}|${hh}:${mm}`,
    data: { dateKey, minutes },
  });

  return (
    <div
      ref={setNodeRef}
      style={{ top: `${top}px`, height: `${HALF_HOUR_HEIGHT}px` }}
      onClick={() => onSelectDate(dateKey)}
      onDoubleClick={onCreateAtSlot}
      className={`absolute left-0 right-0 transition-colors ${
        isHourLine ? "border-t border-surface" : "border-t border-surface/40 border-dashed"
      } ${isOver ? "bg-brand-quiet/65" : "hover:bg-surface-hover/35"}`}
    />
  );
}

function DraggableWeekEventBlock({
  dateKey,
  event,
  top,
  height,
  column,
  totalColumns,
  onSelectEvent,
}: {
  dateKey: string;
  event: CalendarEventOccurrenceView;
  top: number;
  height: number;
  column: number;
  totalColumns: number;
  onSelectEvent: (event: CalendarEventOccurrenceView) => void;
}) {
  const draggable = isEventDraggable(event);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `week-ev:${dateKey}:${event.occurrenceId}`,
    data: { calendarEvent: event },
    disabled: !draggable,
  });

  const palette = resolveCalendarPalette(event.colorToken);
  const widthPct = 100 / totalColumns;
  const leftPct = column * widthPct;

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
      style={{
        top: `${top + 1}px`,
        height: `${height}px`,
        left: `calc(${leftPct}% + 2px)`,
        width: `calc(${widthPct}% - 4px)`,
        backgroundColor: palette.bg,
        color: palette.text,
        borderInlineStart: `2.5px solid ${palette.bar}`,
        outline: event.overlayUserId ? `1px dashed ${palette.border}` : undefined,
      }}
      className={`absolute z-10 rounded-[6px] px-1.5 py-1 flex flex-col items-start text-left overflow-hidden transition-opacity ${
        draggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
      } ${isDragging ? "opacity-35" : "hover:opacity-90"}`}
      title={event.title}
    >
      <span className="text-[11.5px] font-semibold leading-[1.25] w-full truncate flex items-center gap-1">
        {event.sourceAppSlug ? (
          <Icon name="external-link" size={10} className="shrink-0 opacity-75" />
        ) : null}
        <span className="truncate">
          {event.overlayUserName ? `[${event.overlayUserName}] ${event.title}` : event.title}
        </span>
      </span>
      {height >= 36 ? (
        <span className="text-[10.5px] opacity-80 tabular-nums truncate w-full">
          {formatTimeShort(event.startsAt)}–{formatTimeShort(event.endsAt)}
        </span>
      ) : null}
    </button>
  );
}

function WeekEventPreview({ event }: { event: CalendarEventOccurrenceView }) {
  const palette = resolveCalendarPalette(event.colorToken);
  return (
    <div
      className="px-2.5 py-1.5 rounded-[6px] max-w-[180px] text-[12px] font-semibold truncate"
      style={{
        backgroundColor: palette.bg,
        color: palette.text,
        borderInlineStart: `2.5px solid ${palette.bar}`,
      }}
    >
      {event.title}
    </div>
  );
}
