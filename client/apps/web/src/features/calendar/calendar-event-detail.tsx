import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Badge, Button, Divider, Spinner } from "@haekii-studio/ui-react";
import type {
  CalendarAttendeeStatus,
  CalendarEventOccurrenceView,
} from "@/shared/api/types";
import { Icon } from "@/shared/ui/icon";
import { CoworkRichDocument } from "@/shared/ui/rich-editor/cowork-rich-document";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import { CALENDAR_SCOPE_LABELS, resolveCalendarPalette } from "./calendar-colors";
import {
  describeRrule,
  formatEventTimeSummary,
  getEventDaySpan,
  resolveSafeDeepLink,
} from "./calendar-date";

interface CalendarEventDetailDialogProps {
  event: CalendarEventOccurrenceView | null;
  currentUserId: string;
  rsvpPending: boolean;
  deletePending: boolean;
  onClose: () => void;
  onEdit: (event: CalendarEventOccurrenceView) => void;
  onDelete: (event: CalendarEventOccurrenceView, excludeDate?: string) => void;
  onRsvp: (
    eventId: string,
    status: Exclude<CalendarAttendeeStatus, "needs_action">,
  ) => void;
}

const RSVP_LABELS: ReadonlyArray<{
  status: Exclude<CalendarAttendeeStatus, "needs_action">;
  label: string;
}> = [
  { status: "accepted", label: "수락" },
  { status: "tentative", label: "미정" },
  { status: "declined", label: "거절" },
];

const ATTENDEE_STATUS_TEXT: Readonly<Record<CalendarAttendeeStatus, string>> = {
  accepted: "수락",
  tentative: "미정",
  declined: "거절",
  needs_action: "응답 대기",
};

/**
 * 일정 클릭 시 열리는 L2 상세 카드(모바일 풀페이지 / 데스크톱 모달).
 * 고정 헤더 + 스크롤 본문(리치 문서 렌더링) + 하단 고정 푸터 3단 구조입니다.
 */
export function CalendarEventDetailDialog({
  event,
  currentUserId,
  rsvpPending,
  deletePending,
  onClose,
  onEdit,
  onDelete,
  onRsvp,
}: CalendarEventDetailDialogProps) {
  const navigate = useNavigate();
  const [confirmDeleteMode, setConfirmDeleteMode] = useState<"none" | "choose">("none");

  const handleClose = () => {
    setConfirmDeleteMode("none");
    onClose();
  };

  if (!event) {
    return (
      <ResponsiveFormDialog
        id="calendar-event-detail-dialog"
        open={false}
        label="일정 상세"
        size="m"
        className="cowork-flush-dialog"
        onClose={handleClose}
      >
        <div />
      </ResponsiveFormDialog>
    );
  }

  const palette = resolveCalendarPalette(event.colorToken);
  const recurrenceText = describeRrule(event.rrule);
  const deepLink = resolveSafeDeepLink(event.sourceAppSlug, event.deepLinkPath);
  const isReadOnlyExternal =
    event.scopeType === "external" || (event.isReadOnly && Boolean(event.sourceAppSlug));
  const myAttendee = event.attendees.find((att) => att.userId === currentUserId) ?? null;
  const occurrenceDateKey = getEventDaySpan(event).startKey;
  const canDeleteOrEdit =
    event.canEdit &&
    !event.isReadOnly &&
    event.scopeType !== "external" &&
    event.scopeType !== "holiday" &&
    !event.overlayUserId;

  const handleOpenDeepLink = () => {
    if (!deepLink) return;
    handleClose();
    if (deepLink.kind === "app") {
      void navigate({
        to: "/apps/$slug",
        params: { slug: deepLink.slug },
        search: { path: deepLink.path },
      });
      return;
    }
    void navigate({ to: deepLink.to as never });
  };

  return (
    <ResponsiveFormDialog
      id="calendar-event-detail-dialog"
      open={true}
      label="일정 상세"
      size="m"
      className="cowork-flush-dialog"
      onClose={handleClose}
    >
      <div className="flex flex-col flex-1 min-h-0 w-full max-h-[85dvh] max-md:max-h-none max-md:h-full">
        {/* 상단 고정 헤더 */}
        <header className="shrink-0 px-5 pt-4 pb-3 border-b border-surface flex items-start justify-between gap-3 bg-surface">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <span
              className="w-1 self-stretch min-h-[24px] rounded-full shrink-0 mt-0.5"
              style={{ backgroundColor: palette.bar }}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center flex-wrap gap-1.5 mb-1">
                <Badge color={palette.badgeColor} size="s">
                  {event.calendarName || CALENDAR_SCOPE_LABELS[event.scopeType]}
                </Badge>
                {isReadOnlyExternal ? (
                  <Badge color="neutral" size="s">
                    {event.sourceAppSlug ?? "외부 앱"} · 읽기 전용
                  </Badge>
                ) : event.isReadOnly ? (
                  <Badge color="neutral" size="s">
                    읽기 전용
                  </Badge>
                ) : null}
                {event.overlayUserName ? (
                  <Badge color="info" size="s">
                    {event.overlayUserName} 일정
                  </Badge>
                ) : null}
                {event.visibility === "private" ? (
                  <Badge color="neutral" size="s" start={<Icon name="lock" size={11} />}>
                    비공개
                  </Badge>
                ) : null}
              </div>
              <h2 className="text-[17px] leading-[23px] font-semibold tracking-[-0.02em] text-normal m-0 break-words">
                {event.title}
              </h2>
            </div>
          </div>

          <Button
            variant="plain"
            size="xs"
            aria-label="닫기"
            onClick={handleClose}
            className="!w-8 !h-8 !p-0 rounded-selector bg-surface-lowered text-quiet hover:text-normal shrink-0"
          >
            <Icon name="close" size={15} />
          </Button>
        </header>

        {/* 중간 스크롤 본문 */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 flex flex-col gap-4">
          <div className="flex flex-col gap-2.5 text-[13px] text-normal">
            <div className="flex items-start gap-2.5">
              <Icon name="clock" size={15} className="text-quiet mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="m-0 font-medium">{formatEventTimeSummary(event)}</p>
                {recurrenceText ? (
                  <p className="m-0 mt-0.5 text-[12px] text-quiet inline-flex items-center gap-1">
                    <Icon name="refresh" size={12} />
                    <span>{recurrenceText}</span>
                  </p>
                ) : null}
              </div>
            </div>

            {event.location ? (
              <div className="flex items-start gap-2.5">
                <Icon name="compass" size={15} className="text-quiet mt-0.5 shrink-0" />
                <span className="break-words">{event.location}</span>
              </div>
            ) : null}
          </div>

          {event.description ? (
            <div className="rounded-field bg-surface-lowered/55 px-3 py-2.5">
              <CoworkRichDocument value={event.description} editable={false} minHeight={0} />
            </div>
          ) : null}

          {deepLink ? (
            <div>
              <Button
                variant="outlined"
                size="s"
                end={<Icon name="external-link" size={14} />}
                onClick={handleOpenDeepLink}
              >
                {event.sourceAppSlug ? `${event.sourceAppSlug}에서 열기` : "관련 화면 열기"}
              </Button>
            </div>
          ) : null}

          {event.attendees.length > 0 && !event.overlayUserId ? (
            <>
              <Divider />
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-normal">
                    참석자 ({event.attendees.length})
                  </span>
                  {myAttendee ? (
                    <span className="text-[11.5px] text-quiet">
                      내 응답: {ATTENDEE_STATUS_TEXT[myAttendee.status]}
                    </span>
                  ) : null}
                </div>

                {myAttendee ? (
                  <div className="flex items-center gap-1.5">
                    {RSVP_LABELS.map((item) => {
                      const active = myAttendee.status === item.status;
                      return (
                        <Button
                          key={item.status}
                          size="xs"
                          color={active ? "brand" : "neutral"}
                          variant={active ? "accent" : "filled"}
                          disabled={rsvpPending}
                          onClick={() => onRsvp(event.eventId, item.status)}
                        >
                          {item.label}
                        </Button>
                      );
                    })}
                    {rsvpPending ? <Spinner size="s" /> : null}
                  </div>
                ) : null}

                <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
                  {event.attendees.map((attendee) => (
                    <li
                      key={attendee.userId}
                      className="flex items-center justify-between gap-2 text-[12.5px]"
                    >
                      <span className="truncate text-normal">{attendee.displayName}</span>
                      <span className="text-[11.5px] text-quiet shrink-0">
                        {ATTENDEE_STATUS_TEXT[attendee.status]}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          ) : null}
        </div>

        {/* 하단 고정 액션 푸터 */}
        {canDeleteOrEdit ? (
          <footer className="shrink-0 px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] md:py-3.5 border-t border-surface bg-surface">
            {confirmDeleteMode === "choose" ? (
              <div className="flex flex-col gap-2">
                <p className="m-0 text-[12.5px] text-normal font-medium">
                  {event.isRecurring
                    ? "반복 일정의 어느 범위를 삭제할까요?"
                    : "이 일정을 삭제할까요?"}
                </p>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    variant="plain"
                    size="m"
                    disabled={deletePending}
                    onClick={() => setConfirmDeleteMode("none")}
                  >
                    취소
                  </Button>
                  {event.isRecurring ? (
                    <Button
                      variant="outlined"
                      size="m"
                      disabled={deletePending}
                      onClick={() => onDelete(event, occurrenceDateKey)}
                    >
                      이 날짜만 삭제
                    </Button>
                  ) : null}
                  <Button
                    color="danger"
                    size="m"
                    loading={deletePending}
                    onClick={() => onDelete(event)}
                  >
                    {event.isRecurring ? "전체 삭제" : "삭제"}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <Button
                  variant="plain"
                  color="danger"
                  size="m"
                  start={<Icon name="trash" size={14} />}
                  onClick={() => setConfirmDeleteMode("choose")}
                >
                  삭제
                </Button>
                <Button
                  color="brand"
                  size="m"
                  start={<Icon name="edit" size={14} />}
                  onClick={() => {
                    setConfirmDeleteMode("none");
                    onEdit(event);
                  }}
                >
                  수정
                </Button>
              </div>
            )}
          </footer>
        ) : (
          <footer className="shrink-0 px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] md:py-3.5 border-t border-surface bg-surface flex justify-end">
            <Button variant="outlined" size="m" onClick={handleClose}>
              닫기
            </Button>
          </footer>
        )}
      </div>
    </ResponsiveFormDialog>
  );
}
