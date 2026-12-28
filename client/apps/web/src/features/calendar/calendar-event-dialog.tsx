import { useEffect, useMemo, useRef, useState } from "react";
import { format } from "date-fns";
import {
  Button,
  Callout,
  Checkbox,
  DatePicker,
  Field,
  Select,
  Switch,
  Tabs,
  TextField,
  TimePicker,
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
import { CoworkRichDocument } from "@/shared/ui/rich-editor/cowork-rich-document";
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

type EventFormStep = 1 | 2 | 3;

const EVENT_STEPS: ReadonlyArray<{ step: EventFormStep; label: string }> = [
  { step: 1, label: "기본 정보" },
  { step: 2, label: "상세 내용" },
  { step: 3, label: "반복 · 참석자" },
];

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
 * 일정 생성 · 수정 3단계 모달 (데스크톱 ModalDialog l / 모바일 풀페이지 <dialog>).
 * - Haekii UI DatePicker · TimePicker 적용
 * - Tiptap 3 공용 리치 문서 에디터(CoworkRichDocument) 연결
 * - 고정 헤더 + 스크롤 본문 + 하단 고정 푸터 3단 플렉스로 모바일 스크롤 보장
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
      size="l"
      placement="top"
      className="cowork-flush-dialog cowork-flush-dialog-popover-host"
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
        (cal) =>
          cal.canWrite &&
          !cal.isReadOnly &&
          cal.scopeType !== "external" &&
          cal.scopeType !== "holiday",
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

  const [step, setStep] = useState<EventFormStep>(1);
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
    initialStartDate ? format(initialStartDate, "HH:mm") : (initialStartTime ?? "09:00"),
  );
  const [endTime, setEndTime] = useState(
    initialEndDate ? format(initialEndDate, "HH:mm") : (initialEndTime ?? "10:00"),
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

  const validateBasicStep = (): string | null => {
    if (!title.trim()) {
      return "일정 제목을 입력해 주세요.";
    }
    if (!calendarId) {
      return "일정을 저장할 캘린더를 선택해 주세요.";
    }
    if (!startDate) {
      return "시작 날짜를 선택해 주세요.";
    }
    const safeEndDate = !endDate || endDate < startDate ? startDate : endDate;
    if (!allDay) {
      const startsAt = combineDateAndTimeToIso(startDate, startTime || "09:00");
      const endsAt = combineDateAndTimeToIso(safeEndDate, endTime || "10:00");
      if (new Date(endsAt).getTime() < new Date(startsAt).getTime()) {
        return "종료 시각은 시작 시각보다 빠를 수 없어요.";
      }
    }
    return null;
  };

  const goToStep = (nextStep: EventFormStep) => {
    if (nextStep > 1) {
      const err = validateBasicStep();
      if (err) {
        setFormError(err);
        setStep(1);
        return;
      }
    }
    setFormError(null);
    setStep(nextStep);
  };

  const handleSave = () => {
    const basicErr = validateBasicStep();
    if (basicErr) {
      setFormError(basicErr);
      setStep(1);
      return;
    }

    const trimmedTitle = title.trim();
    const safeEndDate = !endDate || endDate < startDate ? startDate : endDate;
    const startsAt = allDay
      ? `${startDate}T00:00:00.000Z`
      : combineDateAndTimeToIso(startDate, startTime || "09:00");
    const endsAt = allDay
      ? `${addDaysToDateKey(safeEndDate, 1)}T00:00:00.000Z`
      : combineDateAndTimeToIso(safeEndDate, endTime || "10:00");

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
  const saveLabel = editingEvent ? "변경 저장" : "일정 등록";
  const formRef = useRef<HTMLFormElement>(null);

  // TODO(@haekii-studio/ui >=0.14.3): ModalDialog 내장 높이 전환 반영 시 제거
  useEffect(() => {
    const dialog = formRef.current?.closest("dialog");
    if (
      !dialog ||
      typeof ResizeObserver === "undefined" ||
      typeof dialog.animate !== "function" ||
      !window.matchMedia("(min-width: 768px)").matches ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    let ready = false;
    let lastHeight = 0;
    let lastWidth = 0;
    let animating = false;
    let activeAnim: Animation | null = null;
    const rafId = requestAnimationFrame(() => {
      if (!dialog.open) return;
      const rect = dialog.getBoundingClientRect();
      lastHeight = rect.height;
      lastWidth = rect.width;
      ready = true;
    });

    const animateHeight = (from: number, to: number) => {
      if (Math.abs(to - from) < 2) {
        lastHeight = to;
        return;
      }
      animating = true;
      const anim = dialog.animate(
        [
          { height: `${from}px`, overflow: "hidden" },
          { height: `${to}px`, overflow: "hidden" },
        ],
        { duration: 220, easing: "cubic-bezier(0.2, 0, 0, 1)" },
      );
      activeAnim = anim;
      const finish = () => {
        if (activeAnim !== anim) return;
        activeAnim = null;
        animating = false;
        if (dialog.open) {
          const rect = dialog.getBoundingClientRect();
          lastHeight = rect.height;
          lastWidth = rect.width;
        }
      };
      anim.onfinish = finish;
      anim.oncancel = finish;
    };

    const ro = new ResizeObserver(() => {
      if (!dialog.open || !ready || animating) return;
      const rect = dialog.getBoundingClientRect();
      if (Math.abs(rect.width - lastWidth) >= 2) {
        lastHeight = rect.height;
        lastWidth = rect.width;
        return;
      }
      if (Math.abs(rect.height - lastHeight) >= 2) {
        const prev = lastHeight;
        lastHeight = rect.height;
        animateHeight(prev, rect.height);
      }
    });
    ro.observe(dialog);

    const mo = new MutationObserver(() => {
      if (!animating || !activeAnim || !dialog.open) return;
      const currentH = dialog.getBoundingClientRect().height;
      activeAnim.cancel();
      activeAnim = null;
      animating = false;
      const nextH = dialog.getBoundingClientRect().height;
      lastHeight = nextH;
      animateHeight(currentH, nextH);
    });
    mo.observe(dialog, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["hidden", "open", "style", "class"],
    });

    return () => {
      cancelAnimationFrame(rafId);
      activeAnim?.cancel();
      ro.disconnect();
      mo.disconnect();
    };
  }, []);

  return (
    <form
      ref={formRef}
      onSubmit={(e) => e.preventDefault()}
      className="flex flex-col flex-1 min-h-0 w-full max-h-[85dvh] max-md:max-h-none max-md:h-full"
    >
      {/* 상단 고정 헤더 + 3단계 스텝 바 */}
      <header className="shrink-0 px-5 pt-4 pb-3 border-b border-surface flex flex-col gap-3 bg-surface">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal m-0">
              {editingEvent ? "일정 수정" : "새 일정"}
            </h2>
            <p className="text-[12.5px] text-quiet m-0 mt-0.5">
              워크스페이스 · 팀 · 내 캘린더에 차근차근 일정을 등록해요.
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

        <Tabs
          variant="filled"
          size="m"
          label="일정 작성 단계"
          value={String(step)}
          onValueChange={(value) => goToStep(Number(value) as EventFormStep)}
          className="cowork-dialog-step-tabs"
          items={EVENT_STEPS.map((item) => {
            const active = step === item.step;
            const completed = step > item.step;
            return {
              value: String(item.step),
              label: item.label,
              icon: (
                <span
                  aria-hidden="true"
                  className={`w-4 h-4 rounded-full text-[10.5px] leading-none inline-flex items-center justify-center shrink-0 tabular-nums ${
                    active
                      ? "bg-brand text-brand-on-loud font-semibold"
                      : completed
                        ? "bg-success-quiet text-success-on-quiet"
                        : "bg-surface-lowered text-quiet"
                  }`}
                >
                  {completed ? <Icon name="check" size={10} /> : item.step}
                </span>
              ),
            };
          })}
        />
      </header>

      {/* 중간 스크롤 본문 */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 flex flex-col gap-4">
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

        {/* Step 1: 기본 정보 */}
        {step === 1 ? (
          <div className="flex flex-col gap-4">
            <Field label="제목" required>
              <TextField
                type="text"
                variant="filled"
                size="m"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (formError) setFormError(null);
                }}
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
                <DatePicker
                  variant="filled"
                  size="m"
                  label="시작 날짜"
                  placeholder="시작 날짜 선택"
                  value={startDate || null}
                  onValueChange={(next) => {
                    setStartDate(next);
                    if (!endDate || endDate < next) {
                      setEndDate(next);
                    }
                  }}
                />
              </Field>

              {!allDay ? (
                <Field label="시작 시각" required>
                  <TimePicker
                    variant="filled"
                    size="m"
                    step={5}
                    label="시작 시각"
                    placeholder="시작 시각 선택"
                    value={startTime || null}
                    onValueChange={setStartTime}
                  />
                </Field>
              ) : (
                <Field label="종료 날짜" required>
                  <DatePicker
                    variant="filled"
                    size="m"
                    label="종료 날짜"
                    placeholder="종료 날짜 선택"
                    min={startDate}
                    value={endDate || null}
                    onValueChange={setEndDate}
                  />
                </Field>
              )}
            </div>

            {!allDay ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="종료 날짜" required>
                  <DatePicker
                    variant="filled"
                    size="m"
                    label="종료 날짜"
                    placeholder="종료 날짜 선택"
                    min={startDate}
                    value={endDate || null}
                    onValueChange={setEndDate}
                  />
                </Field>

                <Field label="종료 시각" required>
                  <TimePicker
                    variant="filled"
                    size="m"
                    step={5}
                    label="종료 시각"
                    placeholder="종료 시각 선택"
                    value={endTime || null}
                    onValueChange={setEndTime}
                  />
                </Field>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Step 2: 상세 내용 (장소 + 리치 에디터) */}
        {step === 2 ? (
          <div className="flex flex-col gap-4">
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

            <div className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-normal">설명 (선택)</span>
              <CoworkRichDocument
                value={description}
                editable={true}
                onChangeMarkdown={setDescription}
                minHeight={200}
                placeholder="안건이나 메모를 적어 주세요. '/'를 입력해 제목·체크리스트·표·코드를 삽입할 수 있어요."
              />
            </div>
          </div>
        ) : null}

        {/* Step 3: 반복 · 참석자 · 색상 */}
        {step === 3 ? (
          <div className="flex flex-col gap-4">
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
                  <div className="flex items-center gap-1.5">
                    <div className="flex-1 min-w-0">
                      <DatePicker
                        variant="filled"
                        size="m"
                        label="반복 종료일"
                        placeholder="종료일 없음"
                        min={startDate}
                        value={recurrenceUntil || null}
                        onValueChange={setRecurrenceUntil}
                      />
                    </div>
                    {recurrenceUntil ? (
                      <Button
                        variant="plain"
                        size="xs"
                        onClick={() => setRecurrenceUntil("")}
                        className="shrink-0"
                      >
                        초기화
                      </Button>
                    ) : null}
                  </div>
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

            <div className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-normal">색상 덮어쓰기 (선택)</span>
              <div className="flex items-center flex-wrap gap-1.5">
                <Button
                  size="xs"
                  className="!rounded-full"
                  variant={colorToken === "" ? "accent" : "filled"}
                  color={colorToken === "" ? "brand" : "neutral"}
                  aria-pressed={colorToken === ""}
                  start={colorToken === "" ? <Icon name="check" size={12} /> : undefined}
                  onClick={() => setColorToken("")}
                >
                  캘린더 기본
                </Button>
                {CALENDAR_COLOR_ORDER.map((token) => {
                  const palette = CALENDAR_COLORS[token];
                  const active = colorToken === token;
                  return (
                    <Button
                      key={token}
                      size="xs"
                      className="!rounded-full"
                      color={active ? palette.badgeColor : "neutral"}
                      variant={active ? "accent" : "filled"}
                      aria-pressed={active}
                      onClick={() => setColorToken(token)}
                      start={
                        active ? (
                          <Icon name="check" size={12} />
                        ) : (
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: palette.dot }}
                            aria-hidden="true"
                          />
                        )
                      }
                    >
                      {palette.label}
                    </Button>
                  );
                })}
              </div>
            </div>

            {otherUsers.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <span className="text-[12.5px] font-medium text-normal">
                  참석자 초대 ({attendeeIds.length}명 선택)
                </span>
                <div className="max-h-[220px] overflow-y-auto rounded-field bg-surface-lowered p-2 flex flex-col gap-1">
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
          </div>
        ) : null}
      </div>

      {/* 하단 고정 푸터 */}
      <footer className="shrink-0 px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] md:py-3.5 border-t border-surface bg-surface flex items-center justify-between gap-2">
        <div>
          {step === 1 ? (
            <Button variant="outlined" size="m" onClick={onClose}>
              취소
            </Button>
          ) : (
            <Button
              variant="outlined"
              size="m"
              start={<Icon name="chevron-left" size={14} />}
              onClick={() => goToStep((step - 1) as EventFormStep)}
            >
              이전
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {step < 3 ? (
            <>
              <Button
                variant="outlined"
                size="m"
                loading={busy}
                disabled={writableCalendars.length === 0}
                onClick={handleSave}
              >
                {editingEvent ? saveLabel : "바로 등록"}
              </Button>
              <Button
                color="brand"
                size="m"
                end={<Icon name="chevron-right" size={14} />}
                onClick={() => goToStep((step + 1) as EventFormStep)}
              >
                다음
              </Button>
            </>
          ) : (
            <Button
              color="brand"
              size="m"
              loading={busy}
              disabled={writableCalendars.length === 0}
              onClick={handleSave}
            >
              {saveLabel}
            </Button>
          )}
        </div>
      </footer>
    </form>
  );
}
