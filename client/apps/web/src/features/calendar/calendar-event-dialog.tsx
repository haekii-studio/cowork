import { useMemo, useState, type FormEvent } from "react";
import { format } from "date-fns";
import {
  Button,
  Callout,
  Checkbox,
  Field,
  Select,
  Switch,
  Textarea,
  TextField,
} from "@haekii-studio/ui-react";
import type {
  CreateCalendarEventPayload,
  UpdateCalendarEventPayload,
} from "@/shared/api/calendar-api";
import type {
  CalendarColorToken,
  CalendarEventOccurrenceView,
  CalendarEventVisibility,
  CalendarView,
  DirectoryUserSummary,
} from "@/shared/api/types";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import { CALENDAR_COLOR_ORDER, CALENDAR_COLORS } from "./calendar-colors";
import {
  addDaysToDateKey,
  buildRruleString,
  combineDateAndTimeToIso,
  getEventDaySpan,
  parseRruleToForm,
  RECURRENCE_PRESET_OPTIONS,
  safeParseIso,
  type RecurrencePreset,
} from "./calendar-date";

interface CalendarEventDialogProps {
  open: boolean;
  editingEvent: CalendarEventOccurrenceView | null;
  initialDateKey: string;
  initialStartTime?: string;
  initialEndTime?: string;
  calendars: readonly CalendarView[];
  directoryUsers: readonly DirectoryUserSummary[];
  currentUserId: string;
  busy: boolean;
  onClose: () => void;
  onCreate: (payload: CreateCalendarEventPayload) => void;
  onUpdate: (eventId: string, payload: UpdateCalendarEventPayload) => void;
}

/**
 * 일정 생성 · 수정 모달 (데스크톱 ModalDialog / 모바일 풀페이지 <dialog>).
 * ESLint Haekii UI 엄격 게이트를 준수합니다.
 */
export function CalendarEventDialog({
  open,
  editingEvent,
  initialDateKey,
  initialStartTime = "09:00",
  initialEndTime = "10:00",
  calendars,
  directoryUsers,
  currentUserId,
  busy,
  onClose,
  onCreate,
  onUpdate,
}: CalendarEventDialogProps) {
  const formKey = editingEvent
    ? `edit:${editingEvent.eventId}:${editingEvent.occurrenceId}`
    : `new:${initialDateKey}:${initialStartTime}:${open ? "1" : "0"}`;

  return (
    <ResponsiveFormDialog
      id="calendar-event-form-dialog"
      open={open}
      label={editingEvent ? "일정 수정" : "새 일정 만들기"}
      size="m"
      onClose={onClose}
    >
      {open ? (
        <CalendarEventFormInner
          key={formKey}
          editingEvent={editingEvent}
          initialDateKey={initialDateKey}
          initialStartTime={initialStartTime}
          initialEndTime={initialEndTime}
          calendars={calendars}
          directoryUsers={directoryUsers}
          currentUserId={currentUserId}
          busy={busy}
          onClose={onClose}
          onCreate={onCreate}
          onUpdate={onUpdate}
        />
      ) : null}
    </ResponsiveFormDialog>
  );
}

function CalendarEventFormInner({
  editingEvent,
  initialDateKey,
  initialStartTime,
  initialEndTime,
  calendars,
  directoryUsers,
  currentUserId,
  busy,
  onClose,
  onCreate,
  onUpdate,
}: Omit<CalendarEventDialogProps, "open">) {
  const writableCalendars = useMemo(
    () =>
      calendars.filter(
        (cal) => cal.canWrite && !cal.isReadOnly && cal.scopeType !== "external" && cal.scopeType !== "holiday",
      ),
    [calendars],
  );

  const initialRecurrence = parseRruleToForm(editingEvent?.rrule);
  const initialSpan = editingEvent ? getEventDaySpan(editingEvent) : null;
  const initialStartDate = editingEvent ? safeParseIso(editingEvent.startsAt) : null;
  const initialEndDate = editingEvent ? safeParseIso(editingEvent.endsAt) : null;

  const defaultCalendarId =
    editingEvent?.calendarId ??
    writableCalendars.find((c) => c.scopeType === "personal" && c.isDefault)?.id ??
    writableCalendars[0]?.id ??
    "";

  const [title, setTitle] = useState(editingEvent?.title ?? "");
  const [calendarId, setCalendarId] = useState(defaultCalendarId);
  const [allDay, setAllDay] = useState(editingEvent?.allDay ?? false);
  const [startDate, setStartDate] = useState(
    initialSpan ? initialSpan.startKey : initialDateKey,
  );
  const [endDate, setEndDate] = useState(
    initialSpan ? initialSpan.endKey : initialDateKey,
  );
  const [startTime, setStartTime] = useState(
    initialStartDate ? format(initialStartDate, "HH:mm") : initialStartTime ?? "09:00",
  );
  const [endTime, setEndTime] = useState(
    initialEndDate ? format(initialEndDate, "HH:mm") : initialEndTime ?? "10:00",
  );
  const [location, setLocation] = useState(editingEvent?.location ?? "");
  const [description, setDescription] = useState(editingEvent?.description ?? "");
  const [visibility, setVisibility] = useState<CalendarEventVisibility>(
    editingEvent?.visibility ?? "default",
  );
  const [colorToken, setColorToken] = useState<CalendarColorToken | "">(
    editingEvent?.colorToken ?? "",
  );
  const [recurrencePreset, setRecurrencePreset] = useState<RecurrencePreset>(
    initialRecurrence.preset,
  );
  const [recurrenceUntil, setRecurrenceUntil] = useState(initialRecurrence.untilDateKey);
  const [attendeeIds, setAttendeeIds] = useState<string[]>(
    editingEvent ? editingEvent.attendees.map((a) => a.userId) : [],
  );
  const [formError, setFormError] = useState<string | null>(null);

  const toggleAttendee = (userId: string) => {
    setAttendeeIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError("일정 제목을 입력해 주세요.");
      return;
    }
    if (!calendarId) {
      setFormError("일정을 저장할 캘린더를 선택해 주세요.");
      return;
    }

    const safeEndDate = endDate < startDate ? startDate : endDate;
    const startsAt = allDay
      ? `${startDate}T00:00:00.000Z`
      : combineDateAndTimeToIso(startDate, startTime);
    const endsAt = allDay
      ? `${addDaysToDateKey(safeEndDate, 1)}T00:00:00.000Z`
      : combineDateAndTimeToIso(safeEndDate, endTime);

    if (new Date(endsAt).getTime() < new Date(startsAt).getTime()) {
      setFormError("종료 시각은 시작 시각보다 빠를 수 없어요.");
      return;
    }

    const rrule = buildRruleString(recurrencePreset, recurrenceUntil);
    setFormError(null);

    if (editingEvent) {
      onUpdate(editingEvent.eventId, {
        calendarId,
        title: trimmedTitle,
        description: description.trim(),
        location: location.trim(),
        startsAt,
        endsAt,
        allDay,
        timezone: "Asia/Seoul",
        rrule,
        colorToken: colorToken || null,
        visibility,
        attendeeUserIds: attendeeIds,
      });
      return;
    }

    onCreate({
      calendarId,
      title: trimmedTitle,
      description: description.trim(),
      location: location.trim(),
      startsAt,
      endsAt,
      allDay,
      timezone: "Asia/Seoul",
      rrule,
      colorToken: colorToken || null,
      visibility,
      attendeeUserIds: attendeeIds,
    });
  };

  const otherUsers = directoryUsers.filter((u) => u.id !== currentUserId);

  return (
    <form onSubmit={handleSubmit} className="p-5 md:p-6 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal m-0">
            {editingEvent ? "일정 수정" : "새 일정"}
          </h2>
          <p className="text-[12.5px] text-quiet m-0 mt-1">
            워크스페이스 · 팀 · 내 캘린더에 일정을 등록합니다.
          </p>
        </div>
        <Button
          variant="plain"
          size="xs"
          aria-label="닫기"
          onClick={onClose}
          className="!w-8 !h-8 !p-0 rounded-selector bg-surface-lowered text-quiet hover:text-normal shrink-0"
        >
          <Icon name="close" size={16} />
        </Button>
      </div>

      {writableCalendars.length === 0 ? (
        <Callout color="warning" size="s">
          <p className="m-0 text-[12.5px]">
            일정을 저장할 수 있는 쓰기 가능 캘린더가 없어요. 먼저 캘린더를 만들어 주세요.
          </p>
        </Callout>
      ) : null}

      {formError ? (
        <Callout color="danger" size="s" role="alert">
          <p className="m-0 text-[12.5px]">{formError}</p>
        </Callout>
      ) : null}

      <Field label="제목" required>
        <TextField
          type="text"
          variant="filled"
          size="m"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="예: 주간 스프린트 회의"
          autoFocus
        />
      </Field>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
        <Field label="캘린더" required>
          <Select
            variant="filled"
            size="m"
            value={calendarId}
            onChange={(e) => setCalendarId(e.target.value)}
          >
            {writableCalendars.map((cal) => (
              <option key={cal.id} value={cal.id}>
                {cal.name}
              </option>
            ))}
          </Select>
        </Field>

        <label className="inline-flex items-center justify-between gap-2 h-10 px-3 rounded-field bg-surface-lowered text-[13px] text-normal cursor-pointer">
          <span>종일 일정</span>
          <Switch
            size="s"
            checked={allDay}
            onChange={(e) => setAllDay(e.target.checked)}
            aria-label="종일 일정"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="시작 날짜" required>
          <TextField
            type="date"
            variant="filled"
            size="m"
            value={startDate}
            onChange={(e) => {
              const next = e.target.value;
              setStartDate(next);
              if (endDate < next) setEndDate(next);
            }}
          />
        </Field>

        {!allDay ? (
          <Field label="시작 시각" required>
            <TextField
              type="time"
              variant="filled"
              size="m"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
            />
          </Field>
        ) : (
          <Field label="종료 날짜" required>
            <TextField
              type="date"
              variant="filled"
              size="m"
              value={endDate}
              min={startDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </Field>
        )}
      </div>

      {!allDay ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="종료 날짜" required>
            <TextField
              type="date"
              variant="filled"
              size="m"
              value={endDate}
              min={startDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </Field>
          <Field label="종료 시각" required>
            <TextField
              type="time"
              variant="filled"
              size="m"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
            />
          </Field>
        </div>
      ) : null}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="반복">
          <Select
            variant="filled"
            size="m"
            value={recurrencePreset}
            onChange={(e) => setRecurrencePreset(e.target.value as RecurrencePreset)}
          >
            {RECURRENCE_PRESET_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        </Field>

        {recurrencePreset !== "none" ? (
          <Field label="반복 종료일 (선택)">
            <TextField
              type="date"
              variant="filled"
              size="m"
              value={recurrenceUntil}
              min={startDate}
              onChange={(e) => setRecurrenceUntil(e.target.value)}
            />
          </Field>
        ) : (
          <Field label="공개 범위">
            <Select
              variant="filled"
              size="m"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as CalendarEventVisibility)}
            >
              <option value="default">기본</option>
              <option value="public">전체 공개</option>
              <option value="private">비공개</option>
            </Select>
          </Field>
        )}
      </div>

      {recurrencePreset !== "none" ? (
        <Field label="공개 범위">
          <Select
            variant="filled"
            size="m"
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as CalendarEventVisibility)}
          >
            <option value="default">기본</option>
            <option value="public">전체 공개</option>
            <option value="private">비공개</option>
          </Select>
        </Field>
      ) : null}

      <Field label="장소 (선택)">
        <TextField
          type="text"
          variant="filled"
          size="m"
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          placeholder="예: 회의실 B 또는 화상 링크"
        />
      </Field>

      <Field label="설명 (선택)">
        <Textarea
          variant="filled"
          size="m"
          resize="vertical"
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="안건이나 참고 메모를 적어 주세요."
        />
      </Field>

      <div className="flex flex-col gap-1.5">
        <span className="text-[12.5px] font-medium text-normal">색상 덮어쓰기 (선택)</span>
        <div className="flex items-center flex-wrap gap-1.5">
          <Button
            size="xs"
            variant={colorToken === "" ? "accent" : "filled"}
            color={colorToken === "" ? "brand" : "neutral"}
            onClick={() => setColorToken("")}
          >
            캘린더 기본
          </Button>
          {CALENDAR_COLOR_ORDER.map((token) => {
            const palette = CALENDAR_COLORS[token];
            const active = colorToken === token;
            return (
              <button
                key={token}
                type="button"
                className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[12px] font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-surface-selected text-normal ring-1 ring-[var(--hkui-sys-color-brand-fill-loud)]"
                    : "bg-surface-lowered text-quiet hover:text-normal"
                }`}
                onClick={() => setColorToken(token)}
                aria-pressed={active}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: palette.dot }}
                  aria-hidden="true"
                />
                <span>{palette.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {otherUsers.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-medium text-normal">
            참석자 초대 ({attendeeIds.length}명 선택)
          </span>
          <div className="max-h-[144px] overflow-y-auto rounded-field bg-surface-lowered p-2 flex flex-col gap-1">
            {otherUsers.map((member) => {
              const checked = attendeeIds.includes(member.id);
              return (
                <label
                  key={member.id}
                  className="flex items-center gap-2.5 px-2 py-1.5 rounded-selector hover:bg-surface-hover text-[12.5px] text-normal cursor-pointer"
                >
                  <Checkbox
                    size="s"
                    checked={checked}
                    onChange={() => toggleAttendee(member.id)}
                  />
                  <span className="truncate font-medium">{member.displayName}</span>
                  <span className="truncate text-[11.5px] text-quiet ml-auto">
                    {member.email}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2 pt-2">
        <Button variant="outlined" size="s" onClick={onClose}>
          취소
        </Button>
        <Button
          type="submit"
          color="brand"
          size="s"
          loading={busy}
          disabled={writableCalendars.length === 0}
        >
          {editingEvent ? "변경 저장" : "일정 등록"}
        </Button>
      </div>
    </form>
  );
}
