import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Button, useToast } from "@haekii-studio/ui-react";
import { ProfileCard, type ProfileCardProfile } from "@/features/profile-card";
import { useMyPresence } from "@/features/workspace";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import type {
  AvatarArtStyle,
  ChatApprovalView,
  ChatMessageView,
} from "@/shared/api/types";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import {
  formatHumanDateRange,
  formatHumanDateTime,
  formatIsoDatesInText,
} from "@/shared/lib/format-date";
import { UserAvatar } from "@/shared/ui/user-avatar";
import { Icon, type IconName } from "@/shared/ui/icon";
import { AttachmentCardList, type OnPreviewImage } from "@/shared/ui/rich-editor/attachment-components";
import { CoworkRichMessageView } from "@/shared/ui/rich-editor/cowork-rich-message-view";
import { MessageContextMenu } from "./message-context-menu";

const REACTION_DEFS: ReadonlyArray<{
  key: string;
  label: string;
  icon: IconName;
  activeColor: string;
}> = [
  { key: "check", label: "확인", icon: "check-circle", activeColor: "var(--hkui-sys-color-success-on-quiet)" },
  { key: "like", label: "좋아요", icon: "like", activeColor: "var(--hkui-sys-color-info-on-quiet)" },
  { key: "heart", label: "공감", icon: "heart", activeColor: "var(--hkui-sys-color-danger-on-quiet)" },
];

function resolveReactionMeta(raw: string): {
  label: string;
  icon: IconName;
  activeColor: string;
} {
  if (raw === "check" || raw === "✅") {
    return { label: "확인", icon: "check-circle", activeColor: "var(--hkui-sys-color-success-on-quiet)" };
  }
  if (raw === "like" || raw === "👍") {
    return { label: "좋아요", icon: "like", activeColor: "var(--hkui-sys-color-info-on-quiet)" };
  }
  if (raw === "heart" || raw === "❤️") {
    return { label: "공감", icon: "heart", activeColor: "var(--hkui-sys-color-danger-on-quiet)" };
  }
  if (raw === "sparkles" || raw === "👀") {
    return { label: "주목", icon: "sparkles", activeColor: "var(--hkui-sys-color-warning-on-quiet)" };
  }
  return { label: raw, icon: "smile", activeColor: "var(--hkui-sys-color-text-quiet)" };
}

const APPROVAL_TOOL_LABELS: Readonly<Record<string, string>> = {
  calendar_create_event: "캘린더 일정 등록",
  ontology_create: "지식 항목 등록",
  ontology_propose_change: "지식 항목 수정 제안",
  ontology_supersede: "지식 항목 교체",
  feed_publish_post: "피드 게시",
  workspace_update_branding: "워크스페이스 정보 변경",
  agent_update_profile: "에이전트 설정 변경",
  channel_create: "채널 생성",
  channel_invite_members: "채널 멤버 초대",
  channel_update_info: "채널 정보 변경",
};

const APPROVAL_ARG_LABELS: Readonly<Record<string, string>> = {
  title: "제목",
  name: "이름",
  startsAt: "시작",
  endsAt: "종료",
  allDay: "종일",
  location: "장소",
  description: "설명",
  summary: "요약",
  body: "내용",
  entityKey: "항목 키",
  domainGroup: "분류",
  reason: "사유",
  tagline: "소개",
  model: "모델",
  visibility: "공개 범위",
  attendeeUserIds: "참석자",
  memberUserIds: "초대 멤버",
  botIds: "에이전트",
  validFrom: "적용 시작",
  validTo: "만료일",
};

const HIDDEN_APPROVAL_ARG_KEYS = new Set([
  "calendarId",
  "roomId",
  "botId",
  "threadId",
  "targetUserIds",
  "targetTeamIds",
]);

const ISO_DATE_STRING_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

function formatApprovalArgRows(
  toolName: string,
  toolArgs: Record<string, unknown> | null | undefined,
): Array<{ key: string; label: string; value: string; mono?: boolean }> {
  if (!toolArgs) return [];
  const rows: Array<{ key: string; label: string; value: string; mono?: boolean }> = [];
  const handledKeys = new Set<string>();

  if (
    toolName === "calendar_create_event" &&
    typeof toolArgs.startsAt === "string" &&
    typeof toolArgs.endsAt === "string"
  ) {
    rows.push({
      key: "__schedule__",
      label: "일시",
      value: formatHumanDateRange(toolArgs.startsAt, toolArgs.endsAt, Boolean(toolArgs.allDay)),
    });
    handledKeys.add("startsAt");
    handledKeys.add("endsAt");
    handledKeys.add("allDay");
  }

  for (const [k, raw] of Object.entries(toolArgs)) {
    if (handledKeys.has(k) || HIDDEN_APPROVAL_ARG_KEYS.has(k)) continue;
    if (raw === undefined || raw === null) continue;
    if (typeof raw === "string" && raw.trim() === "") continue;
    if (Array.isArray(raw) && raw.length === 0) continue;

    const label = APPROVAL_ARG_LABELS[k] ?? k;
    if (typeof raw === "boolean") {
      rows.push({ key: k, label, value: raw ? "예" : "아니오" });
      continue;
    }
    if (typeof raw === "string") {
      const formatted = ISO_DATE_STRING_RE.test(raw.trim())
        ? formatHumanDateTime(raw.trim())
        : formatIsoDatesInText(raw);
      rows.push({ key: k, label, value: formatted, mono: k === "entityKey" });
      continue;
    }
    if (Array.isArray(raw)) {
      if (k.endsWith("Ids")) {
        rows.push({ key: k, label, value: `${raw.length}명` });
      } else {
        rows.push({
          key: k,
          label,
          value: raw.map((item) => (typeof item === "string" ? item : JSON.stringify(item))).join(", "),
        });
      }
      continue;
    }
    rows.push({
      key: k,
      label,
      value: JSON.stringify(raw),
      mono: true,
    });
  }

  return rows;
}

const APPROVAL_STATUS_META: Record<
  ChatApprovalView["status"],
  { label: string; bg: string; fg: string; dot: string }
> = {
  pending: {
    label: "승인 대기",
    bg: "var(--hkui-sys-color-warning-fill-quiet)",
    fg: "var(--hkui-sys-color-warning-on-quiet)",
    dot: "var(--hkui-sys-color-warning-fill-loud)",
  },
  executed: {
    label: "실행 완료",
    bg: "var(--hkui-sys-color-success-fill-quiet)",
    fg: "var(--hkui-sys-color-success-on-quiet)",
    dot: "var(--hkui-sys-color-success-fill-loud)",
  },
  rejected: {
    label: "거절됨",
    bg: "var(--hkui-sys-color-neutral-fill-quiet)",
    fg: "var(--hkui-sys-color-text-quiet)",
    dot: "var(--hkui-sys-color-text-quiet)",
  },
  failed: {
    label: "실행 실패",
    bg: "var(--hkui-sys-color-danger-fill-quiet)",
    fg: "var(--hkui-sys-color-danger-on-quiet)",
    dot: "var(--hkui-sys-color-danger-fill-loud)",
  },
};

function formatClockTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

function formatFullDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

interface MessageItemRowProps {
  message: ChatMessageView;
  currentUserId: string;
  grouped: boolean;
  dateDividerLabel: string | null;
  showUnreadDivider: boolean;
  optimistic?: boolean;
  bookmarked?: boolean;
  replyCount?: number;
  lastReplyAt?: string;
  replyParticipants?: ReadonlyArray<{
    name: string;
    seed: string;
    isBot: boolean;
    avatarShape?: string | null;
    avatarColor?: string | null;
    avatarStyle?: AvatarArtStyle | string | null;
    avatarUrl?: string | null;
    avatarDominantColor?: string | null;
  }>;
  touchActionsOpen?: boolean;
  onToggleTouchActions?: (messageId: string) => void;
  approvalBusyId?: string | null;
  pendingReactionKeys?: ReadonlySet<string>;
  onReply: (message: ChatMessageView) => void;
  onOpenThread: (message: ChatMessageView) => void;
  onToggleBookmark: (message: ChatMessageView) => void;
  onOpenArtifact?: (message: ChatMessageView) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onEdit: (messageId: string, bodyText: string) => Promise<ChatMessageView>;
  onDelete: (messageId: string) => void;
  onDecideApproval: (approvalId: string, decision: "approve" | "reject") => void;
  onPreviewImage: OnPreviewImage;
}

export const MessageItemRow = memo(function MessageItemRow({
  message,
  currentUserId,
  grouped,
  dateDividerLabel,
  showUnreadDivider,
  optimistic = false,
  bookmarked = false,
  replyCount = 0,
  lastReplyAt,
  replyParticipants = [],
  touchActionsOpen = false,
  onToggleTouchActions,
  approvalBusyId,
  pendingReactionKeys,
  onReply,
  onOpenThread,
  onToggleBookmark,
  onOpenArtifact,
  onToggleReaction,
  onEdit,
  onDelete,
  onDecideApproval,
  onPreviewImage,
}: MessageItemRowProps) {
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [startingDm, setStartingDm] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [contextMenuPos, setContextMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const editTextareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!confirmingDelete) return;
    const timer = window.setTimeout(() => setConfirmingDelete(false), 3500);
    return () => window.clearTimeout(timer);
  }, [confirmingDelete]);

  useLayoutEffect(() => {
    if (!editing) return;
    const el = editTextareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 320)}px`;
  }, [editing, editDraft]);

  useEffect(() => {
    if (!editing) return;
    const el = editTextareaRef.current;
    if (!el) return;
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
  }, [editing]);

  const isMine = message.senderType === "user" && message.senderUserId === currentUserId;
  const myPresence = useMyPresence();
  const isAgent = message.senderType === "bot";
  const isSystem =
    message.senderType === "system" ||
    message.messageKind === "system" ||
    message.messageKind === "context_reset";
  const canEdit = isMine && !message.deleted && !optimistic && message.messageKind === "text";

  const isReactionPending = (emoji: string) =>
    Boolean(pendingReactionKeys?.has(`${message.roomId}:${message.id}:${emoji}`));

  const startEdit = useCallback(() => {
    if (!canEdit) return;
    setConfirmingDelete(false);
    setContextMenuPos(null);
    setEditDraft(message.bodyText);
    setEditError(null);
    setEditing(true);
  }, [canEdit, message.bodyText]);

  const cancelEdit = useCallback(() => {
    if (savingEdit) return;
    setEditing(false);
    setEditError(null);
  }, [savingEdit]);

  const submitEdit = useCallback(async () => {
    if (savingEdit) return;
    const trimmed = editDraft.trim();
    if (!trimmed && message.attachments.length === 0) {
      setEditError("메시지 내용을 입력해 주세요.");
      editTextareaRef.current?.focus();
      return;
    }
    if (trimmed === message.bodyText.trim()) {
      setEditing(false);
      setEditError(null);
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    try {
      await onEdit(message.id, trimmed);
      setEditing(false);
    } catch {
      // 오류 토스트는 상위에서 표시하고 작성 중인 초안은 유지합니다.
      requestAnimationFrame(() => editTextareaRef.current?.focus());
    } finally {
      setSavingEdit(false);
    }
  }, [editDraft, message.attachments.length, message.bodyText, message.id, onEdit, savingEdit]);

  const handleCopyText = useCallback(
    (text: string) => {
      if (!navigator.clipboard?.writeText) {
        toast.show({ title: "클립보드 복사를 지원하지 않는 환경이에요.", color: "warning" });
        return;
      }
      void navigator.clipboard
        .writeText(text)
        .then(() => {
          toast.show({ title: "메시지 텍스트를 복사했어요.", color: "neutral" });
        })
        .catch(() => {
          toast.show({ title: "텍스트를 복사하지 못했어요.", color: "danger" });
        });
    },
    [toast],
  );

  const speakerProfile: ProfileCardProfile = isAgent
    ? {
        kind: "agent",
        id: message.senderBotId ?? message.senderName,
        name: message.senderName,
        roleLabel: "에이전트",
        teamLabel: message.modelUsed
          ? message.modelUsed.startsWith("local:")
            ? `로컬 · ${message.modelUsed.slice("local:".length)}`
            : message.modelUsed
          : undefined,
        status: "active",
        avatarShape: message.senderAvatarShape,
        avatarColor: message.senderAvatarColor,
        avatarStyle: message.senderAvatarStyle,
        avatarUrl: message.senderAvatarUrl,
        avatarDominantColor: message.senderAvatarDominantColor,
      }
    : {
        kind: "member",
        id: message.senderUserId ?? message.senderName,
        name: message.senderName,
        isSelf: isMine,
        status: isMine ? myPresence.status : (message.senderPresenceStatus ?? "offline"),
        avatarShape: message.senderAvatarShape,
        avatarColor: message.senderAvatarColor,
        avatarStyle: message.senderAvatarStyle,
        avatarUrl: message.senderAvatarUrl,
        avatarDominantColor: message.senderAvatarDominantColor,
      };

  const canStartSpeakerDm =
    !isMine &&
    ((isAgent && Boolean(message.senderBotId)) ||
      (!isAgent && Boolean(message.senderUserId)));

  const handleStartSpeakerDm = useCallback(() => {
    if (startingDm || !canStartSpeakerDm) return;
    setStartingDm(true);
    const payload = isAgent
      ? { kind: "bot_dm" as const, targetBotId: message.senderBotId! }
      : { kind: "dm" as const, targetUserId: message.senderUserId! };
    void coworkApi.messaging
      .createOrOpenRoom(payload)
      .then(async (room) => {
        await queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
        await navigate({ to: "/messages/$roomId", params: { roomId: room.publicId ?? room.id } });
      })
      .catch((err) => {
        toast.show({
          title: "대화를 열지 못했어요",
          description: err instanceof Error ? err.message : undefined,
          color: "danger",
        });
      })
      .finally(() => {
        setStartingDm(false);
      });
  }, [
    canStartSpeakerDm,
    isAgent,
    message.senderBotId,
    message.senderUserId,
    navigate,
    queryClient,
    startingDm,
    toast,
  ]);

  return (
    <div className="cowork-msg-row-wrap">
      {dateDividerLabel ? (
        <div className="flex items-center gap-3 my-3 px-1" role="separator">
          <div className="h-px flex-1 bg-[color-mix(in_oklch,var(--hkui-sys-color-surface-border)_75%,transparent)]" />
          <span className="h-6 px-3 rounded-full bg-surface border border-surface/80 text-[11.5px] font-medium text-quiet inline-flex items-center shrink-0">
            {dateDividerLabel}
          </span>
          <div className="h-px flex-1 bg-[color-mix(in_oklch,var(--hkui-sys-color-surface-border)_75%,transparent)]" />
        </div>
      ) : null}

      {showUnreadDivider ? (
        <div className="flex items-center gap-3 my-2 px-1" role="separator">
          <div className="h-px flex-1 bg-danger/45" />
          <span className="text-[11px] font-semibold text-danger-on-quiet shrink-0">
            여기부터 새 메시지
          </span>
          <div className="h-px flex-1 bg-danger/45" />
        </div>
      ) : null}

      {isSystem ? (
        <div className="flex items-center gap-2.5 px-2 py-1.5 text-[12px] text-quiet" role="status">
          <span className="w-5 inline-flex items-center justify-center shrink-0 text-quiet/75">
            <Icon
              name={message.messageKind === "context_reset" ? "refresh" : "users"}
              size={13}
            />
          </span>
          <span className="truncate">{message.bodyText}</span>
          <span className="text-[11px] text-quiet/75 whitespace-nowrap shrink-0">
            {formatClockTime(message.createdAt)}
          </span>
        </div>
      ) : (
        <article
          className={`cowork-msg-row relative rounded-[10px] px-2 -mx-2 transition-colors ${
            grouped ? "py-1" : "py-2 mt-1"
          } ${optimistic ? "opacity-75" : ""}`}
          data-actions-open={touchActionsOpen && !editing ? "" : undefined}
          onClick={(e) => {
            if (message.deleted || optimistic || editing || !onToggleTouchActions) return;
            const target = e.target as HTMLElement | null;
            if (
              target?.closest(
                "button, a, input, textarea, summary, [role='toolbar'], [role='menu'], [data-msg-editor]",
              )
            ) {
              return;
            }
            onToggleTouchActions(message.id);
          }}
          onContextMenu={(e) => {
            if (message.deleted || optimistic || editing) return;
            const target = e.target as HTMLElement | null;
            if (target?.closest("input, textarea, [contenteditable='true'], a[href]")) return;
            e.preventDefault();
            setContextMenuPos({ x: e.clientX, y: e.clientY });
          }}
        >
          {/* 인용 답장 연결선 */}
          {message.replyTo ? (
            <div className="flex items-center gap-2 pl-[16px] mb-1 text-[12px] text-quiet">
              <span
                className="w-[20px] h-3 border-l-[1.5px] border-t-[1.5px] border-neutral-normal rounded-tl-[6px] inline-block shrink-0 mt-1"
                aria-hidden="true"
              />
              <span className="font-medium text-normal shrink-0">
                {message.replyTo.senderName}
              </span>
              <span className="truncate">
                {message.replyTo.deleted ? "삭제된 메시지예요." : message.replyTo.bodyText}
              </span>
            </div>
          ) : null}

          <div className="flex items-start gap-3">
            <div className="w-8 shrink-0 flex justify-center">
              {grouped ? (
                <time
                  className="cowork-msg-time-mini text-[10.5px] text-quiet/75 leading-[22px] whitespace-nowrap transition-opacity"
                  dateTime={message.createdAt}
                >
                  {formatClockTime(message.createdAt)}
                </time>
              ) : (
                <ProfileCard
                  profile={speakerProfile}
                  placement="end"
                  onMessage={canStartSpeakerDm ? handleStartSpeakerDm : undefined}
                  messageLoading={startingDm}
                  triggerClassName="rounded-[9px]"
                >
                  {isAgent ? (
                    <BotAvatar
                      shape={message.senderAvatarShape}
                      color={message.senderAvatarColor}
                      avatarStyle={message.senderAvatarStyle}
                      avatarUrl={message.senderAvatarUrl}
                      dominantColor={message.senderAvatarDominantColor}
                      size="s"
                      className="!w-8 !h-8 !rounded-[9px]"
                    />
                  ) : (
                    <UserAvatar
                      seed={message.senderUserId ?? message.senderName}
                      member={message.senderAvatarShape}
                      avatarStyle={message.senderAvatarStyle}
                      bgColor={message.senderAvatarColor}
                      avatarUrl={message.senderAvatarUrl}
                      dominantColor={message.senderAvatarDominantColor}
                      size={32}
                    />
                  )}
                </ProfileCard>
              )}
            </div>

            <div className="min-w-0 flex-1">
              {!grouped ? (
                <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                  <ProfileCard
                    profile={speakerProfile}
                    placement="bottom"
                    onMessage={canStartSpeakerDm ? handleStartSpeakerDm : undefined}
                    messageLoading={startingDm}
                    triggerClassName="hover:underline"
                  >
                    <span className="text-[14px] font-semibold text-normal">
                      {message.senderName}
                    </span>
                  </ProfileCard>
                  {isAgent ? (
                    <span className="cowork-ai-tag" aria-label="에이전트">
                      AI
                    </span>
                  ) : null}
                  {message.messageKind === "proactive" ? (
                    <span className="px-1.5 py-[1px] rounded-[4px] bg-success-quiet text-success-on-quiet text-[10.5px] font-medium">
                      예약 실행
                    </span>
                  ) : null}
                  <time className="text-[11.5px] text-quiet ml-0.5" dateTime={message.createdAt}>
                    {optimistic ? "전송 중..." : formatClockTime(message.createdAt)}
                  </time>
                  {message.editedAt && !message.deleted ? (
                    <span
                      className="text-[11px] text-quiet/75 whitespace-nowrap select-none"
                      title={`수정됨 · ${formatFullDateTime(message.editedAt)}`}
                    >
                      (수정됨)
                    </span>
                  ) : null}
                  {message.modelUsed ? (
                    message.modelUsed.startsWith("local:") ? (
                      <span className="inline-flex items-center gap-1 h-4 px-1.5 rounded-[4px] bg-surface-lowered text-[10.5px] font-mono text-quiet">
                        로컬 · {message.modelUsed.slice("local:".length)}
                      </span>
                    ) : (
                      <span className="text-[11px] text-quiet/75 font-mono">
                        {message.modelUsed}
                      </span>
                    )
                  ) : null}
                </div>
              ) : null}

              {message.deleted ? (
                <p className="text-[13.5px] text-quiet italic m-0">삭제된 메시지예요.</p>
              ) : (
                <>
                  {/* 통합 세로 타임라인 스텝퍼 (A-1: 중첩 박스 없음) */}
                  {message.toolCalls.length > 0 ? (
                    <details className="my-1.5 text-[12.5px] text-quiet group/steps">
                      <summary className="cursor-pointer select-none inline-flex items-center gap-1.5 py-0.5 hover:text-normal">
                        <Icon name="cpu-bolt" size={14} className="text-quiet" />
                        <span className="font-medium">도구 {message.toolCalls.length}개 실행</span>
                        <Icon
                          name="chevron-down"
                          size={12}
                          className="transition-transform group-open/steps:rotate-180"
                        />
                      </summary>
                      <div className="mt-2 ml-2 pl-4 border-l border-surface flex flex-col gap-2">
                        {message.toolCalls.map((tc) => (
                          <div key={tc.callId} className="relative flex flex-col gap-0.5">
                            <span
                              className="absolute -left-[20.5px] top-[5px] w-2 h-2 rounded-full border-2 border-[var(--hkui-sys-color-surface-default)]"
                              style={{
                                backgroundColor:
                                  tc.status === "error"
                                    ? "#DC2626"
                                    : tc.status === "approval_required"
                                      ? "#D97706"
                                      : "#16A34A",
                              }}
                              aria-hidden="true"
                            />
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[12px] text-normal">
                                {tc.toolName}
                              </span>
                              <span className="text-[11px] text-quiet">
                                {tc.status === "ok"
                                  ? "완료"
                                  : tc.status === "approval_required"
                                    ? "승인 필요"
                                    : "오류"}
                              </span>
                            </div>
                            {tc.resultPreview ? (
                              <span className="text-[11.5px] text-quiet truncate max-w-[520px]">
                                {tc.resultPreview}
                              </span>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </details>
                  ) : null}

                  {editing ? (
                    <div className="mt-1 flex flex-col gap-1.5" data-msg-editor="">
                      <textarea
                        ref={editTextareaRef}
                        value={editDraft}
                        disabled={savingEdit}
                        aria-label="메시지 수정"
                        rows={2}
                        className="w-full min-h-[56px] max-h-[320px] py-2 px-3 rounded-[8px] border border-[var(--hkui-sys-color-surface-border)] bg-surface-raised text-[14px] leading-[1.55] text-normal resize-y focus:outline-none focus:bg-surface focus:border-[var(--hkui-sys-color-brand-fill-loud)] disabled:opacity-60"
                        onChange={(e) => {
                          setEditDraft(e.target.value);
                          if (editError) setEditError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            e.preventDefault();
                            e.stopPropagation();
                            cancelEdit();
                            return;
                          }
                          if (
                            e.key === "Enter" &&
                            !e.shiftKey &&
                            !e.nativeEvent.isComposing &&
                            e.nativeEvent.keyCode !== 229
                          ) {
                            e.preventDefault();
                            void submitEdit();
                          }
                        }}
                      />
                      {editError ? (
                        <p className="m-0 text-[12px] text-danger-on-quiet">{editError}</p>
                      ) : null}
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[11px] text-quiet">
                          Enter 저장 · Shift+Enter 줄바꿈 · Esc 취소
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="outlined"
                            size="s"
                            disabled={savingEdit}
                            onClick={cancelEdit}
                          >
                            취소
                          </Button>
                          <Button
                            variant="accent"
                            color="brand"
                            size="s"
                            disabled={savingEdit}
                            onClick={() => void submitEdit()}
                          >
                            {savingEdit ? "저장 중..." : "저장"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <CoworkRichMessageView
                        bodyText={message.bodyText}
                        bodyDoc={message.bodyDoc}
                      />
                      {grouped && message.editedAt ? (
                        <span
                          className="inline-block text-[10.5px] text-quiet/75 mt-0.5 select-none"
                          title={`수정됨 · ${formatFullDateTime(message.editedAt)}`}
                        >
                          (수정됨)
                        </span>
                      ) : null}
                    </>
                  )}

                  <AttachmentCardList
                    attachments={message.attachments}
                    onPreviewImage={onPreviewImage}
                  />

                  {/* 쓰기 승인 카드 (A-2) */}
                  {message.approvals.length > 0 ? (
                    <div className="flex flex-col gap-2 mt-2 min-w-0 w-full">
                      {message.approvals.map((approval) => {
                        const meta = APPROVAL_STATUS_META[approval.status];
                        const canDecide =
                          approval.status === "pending" &&
                          approval.requestedByUserId === currentUserId;
                        const detailRows = formatApprovalArgRows(
                          approval.toolName,
                          approval.toolArgs,
                        );
                        const toolLabel =
                          APPROVAL_TOOL_LABELS[approval.toolName] ?? approval.toolName;
                        const formattedSummary = approval.summary
                          ? formatIsoDatesInText(approval.summary)
                          : "";
                        return (
                          <div
                            key={approval.id}
                            className="w-full max-w-[520px] min-w-0 overflow-hidden rounded-[12px] border border-surface/85 bg-surface p-3.5"
                            role="region"
                            aria-label={`${approval.title} 승인 요청`}
                          >
                            <div className="flex items-start justify-between gap-2 mb-1.5 min-w-0">
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                <span className="w-6 h-6 rounded-[6px] bg-brand-quiet text-normal inline-flex items-center justify-center shrink-0">
                                  <Icon name="shield-lock" variant="duotone" size={14} />
                                </span>
                                <span className="text-[13px] font-semibold text-normal break-words min-w-0">
                                  {formatIsoDatesInText(approval.title)}
                                </span>
                              </div>
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[11px] font-medium shrink-0"
                                style={{ backgroundColor: meta.bg, color: meta.fg }}
                              >
                                <span
                                  className="w-1.5 h-1.5 rounded-full"
                                  style={{ backgroundColor: meta.dot }}
                                />
                                {meta.label}
                              </span>
                            </div>

                            {formattedSummary ? (
                              <p className="text-[12.5px] text-quiet leading-[1.5] m-0 mb-2.5 break-words [overflow-wrap:anywhere]">
                                {formattedSummary}
                              </p>
                            ) : null}

                            {detailRows.length > 0 ? (
                              <div className="rounded-[8px] bg-surface-lowered/75 border border-surface/70 px-3 py-2.5 mb-2.5 flex flex-col gap-1.5 min-w-0 overflow-hidden">
                                <div className="text-[11px] font-medium text-quiet pb-1 border-b border-surface/60">
                                  {toolLabel}
                                </div>
                                <dl className="m-0 flex flex-col gap-1.5 min-w-0">
                                  {detailRows.map((row) => (
                                    <div
                                      key={row.key}
                                      className="grid grid-cols-[minmax(48px,auto)_minmax(0,1fr)] items-baseline gap-x-3 text-[12px] leading-[1.5] min-w-0"
                                    >
                                      <dt className="text-quiet font-medium shrink-0">
                                        {row.label}
                                      </dt>
                                      <dd
                                        className={`m-0 text-normal min-w-0 break-words [overflow-wrap:anywhere] whitespace-pre-wrap ${
                                          row.mono ? "font-mono text-[11.5px]" : ""
                                        }`}
                                      >
                                        {row.value}
                                      </dd>
                                    </div>
                                  ))}
                                </dl>
                              </div>
                            ) : null}

                            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-surface/65">
                              {canDecide ? (
                                <>
                                  <Button
                                    variant="accent"
                                    color="brand"
                                    disabled={approvalBusyId === approval.id}
                                    onClick={() => onDecideApproval(approval.id, "approve")}
                                  >
                                    승인 및 실행
                                  </Button>
                                  <Button
                                    variant="outlined"
                                    disabled={approvalBusyId === approval.id}
                                    onClick={() => onDecideApproval(approval.id, "reject")}
                                  >
                                    거절
                                  </Button>
                                </>
                              ) : (
                                <span className="text-[12px] text-quiet break-words">
                                  {approval.resultSummary
                                    ? formatIsoDatesInText(approval.resultSummary)
                                    : approval.status === "pending"
                                      ? "요청자 승인 대기 중이에요"
                                      : "처리가 완료되었어요"}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}

                  {/* Solar 아이콘 구조화 반응 필 (이모지 금지) */}
                  {message.reactions.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5 mt-2">
                      {message.reactions.map((r) => {
                        const meta = resolveReactionMeta(r.emoji);
                        const pending = isReactionPending(r.emoji);
                        return (
                          <button
                            key={r.emoji}
                            type="button"
                            aria-busy={pending || undefined}
                            disabled={pending}
                            className={`h-6 px-2 rounded-full inline-flex items-center gap-1 text-[11.5px] font-medium transition-all ${
                              r.reactedByMe
                                ? "bg-brand-quiet text-normal"
                                : "bg-surface-lowered hover:bg-surface-hover active:bg-surface-active text-normal"
                            } ${pending ? "opacity-65 cursor-wait" : "cursor-pointer"}`}
                            onClick={() => onToggleReaction(message.id, r.emoji)}
                          >
                            <Icon
                              name={meta.icon}
                              variant={r.reactedByMe ? "duotone" : "linear"}
                              size={12.5}
                              style={{ color: r.reactedByMe ? meta.activeColor : "var(--hkui-sys-color-text-quiet)" }}
                            />
                            <span>{meta.label}</span>
                            <span className="tabular-nums text-quiet">{r.count}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}

                  {/* 스레드 요약 행 */}
                  {replyCount > 0 ? (
                    <button
                      type="button"
                      className="mt-2 -ml-1.5 h-8 pl-1.5 pr-2.5 rounded-[8px] hover:bg-surface-hover active:bg-surface-active inline-flex items-center gap-2 text-[12px] transition-colors"
                      onClick={() => onOpenThread(message)}
                    >
                      <span className="flex items-center -space-x-1.5">
                        {replyParticipants.slice(0, 3).map((p, idx) =>
                          p.isBot ? (
                            <BotAvatar
                              key={`${p.seed}-${idx}`}
                              shape={p.avatarShape}
                              color={p.avatarColor}
                              avatarStyle={p.avatarStyle}
                              avatarUrl={p.avatarUrl}
                              dominantColor={p.avatarDominantColor}
                              size="xs"
                              className="!w-[18px] !h-[18px] !rounded-[5px] ring-1 ring-[var(--hkui-sys-color-surface-default)]"
                            />
                          ) : (
                            <UserAvatar
                              key={`${p.seed}-${idx}`}
                              seed={p.seed}
                              member={p.avatarShape}
                              avatarStyle={p.avatarStyle}
                              bgColor={p.avatarColor}
                              avatarUrl={p.avatarUrl}
                              dominantColor={p.avatarDominantColor}
                              size={18}
                              className="rounded-full ring-1 ring-[var(--hkui-sys-color-surface-default)]"
                            />
                          ),
                        )}
                      </span>
                      <span className="font-semibold text-info-on-quiet">답글 {replyCount}개</span>
                      {lastReplyAt ? (
                        <span className="text-quiet">
                          마지막 답글 {formatClockTime(lastReplyAt)}
                        </span>
                      ) : null}
                      <Icon name="chevron-right" size={12} className="text-quiet/75" />
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </div>

          {/* 우상단 L2 호버 액션 툴바 */}
          {!message.deleted && !optimistic && !editing ? (
            <div
              className="cowork-msg-toolbar absolute right-2 -top-3 z-10 h-8 px-1 rounded-[9px] cowork-l2-overlay inline-flex items-center gap-0.5 transition-opacity"
              role="toolbar"
              aria-label="메시지 동작"
            >
              {REACTION_DEFS.map((def) => {
                const pending = isReactionPending(def.key);
                return (
                  <button
                    key={def.key}
                    type="button"
                    aria-busy={pending || undefined}
                    disabled={pending}
                    className={`cowork-msg-action-btn w-7 h-7 rounded-[6px] hover:bg-surface-hover active:bg-surface-active text-quiet hover:text-normal inline-flex items-center justify-center ${
                      pending ? "opacity-55 cursor-wait" : ""
                    }`}
                    aria-label={`${def.label} 반응`}
                    title={def.label}
                    onClick={() => onToggleReaction(message.id, def.key)}
                  >
                    <Icon name={def.icon} size={14} />
                  </button>
                );
              })}
              <button
                type="button"
                className="cowork-msg-action-btn w-7 h-7 rounded-[6px] hover:bg-surface-hover active:bg-surface-active text-quiet hover:text-normal inline-flex items-center justify-center"
                aria-label="답장"
                title="답장"
                onClick={() => onReply(message)}
              >
                <Icon name="reply-msg" size={14} />
              </button>
              <button
                type="button"
                className="cowork-msg-action-btn w-7 h-7 rounded-[6px] hover:bg-surface-hover active:bg-surface-active text-quiet hover:text-normal inline-flex items-center justify-center"
                aria-label="스레드 열기"
                title="스레드"
                onClick={() => onOpenThread(message)}
              >
                <Icon name="reply" size={14} />
              </button>
              <button
                type="button"
                className={`cowork-msg-action-btn w-7 h-7 rounded-[6px] hover:bg-surface-hover active:bg-surface-active inline-flex items-center justify-center ${
                  bookmarked ? "text-normal" : "text-quiet hover:text-normal"
                }`}
                aria-label={bookmarked ? "북마크 해제" : "북마크 저장"}
                title={bookmarked ? "북마크 해제" : "저장"}
                onClick={() => onToggleBookmark(message)}
              >
                <Icon name="bookmark" variant={bookmarked ? "duotone" : "linear"} size={14} />
              </button>
              {isAgent && onOpenArtifact ? (
                <button
                  type="button"
                  className="cowork-msg-action-btn w-7 h-7 rounded-[6px] hover:bg-surface-hover active:bg-surface-active text-quiet hover:text-normal inline-flex items-center justify-center"
                  aria-label="아티팩트로 열기"
                  title="아티팩트"
                  onClick={() => onOpenArtifact(message)}
                >
                  <Icon name="document" size={14} />
                </button>
              ) : null}
              {canEdit ? (
                <button
                  type="button"
                  className="cowork-msg-action-btn w-7 h-7 rounded-[6px] hover:bg-surface-hover active:bg-surface-active text-quiet hover:text-normal inline-flex items-center justify-center"
                  aria-label="수정"
                  title="수정"
                  onClick={startEdit}
                >
                  <Icon name="edit" size={14} />
                </button>
              ) : null}
              {isMine ? (
                confirmingDelete ? (
                  <button
                    type="button"
                    className="h-6 px-2 rounded-[5px] bg-danger-quiet hover:opacity-85 active:opacity-75 text-danger-on-quiet text-[11px] font-medium transition-opacity cursor-pointer"
                    aria-label="삭제 확인"
                    onClick={() => {
                      setConfirmingDelete(false);
                      onDelete(message.id);
                    }}
                  >
                    확인
                  </button>
                ) : (
                  <button
                    type="button"
                    className="cowork-msg-action-btn-danger w-7 h-7 rounded-[6px] hover:bg-danger-quiet text-quiet hover:text-danger-on-quiet inline-flex items-center justify-center"
                    aria-label="삭제"
                    title="삭제"
                    onClick={() => setConfirmingDelete(true)}
                  >
                    <Icon name="trash" size={14} />
                  </button>
                )
              ) : null}
            </div>
          ) : null}

          {contextMenuPos && !message.deleted && !optimistic && !editing ? (
            <MessageContextMenu
              position={contextMenuPos}
              message={message}
              isMine={isMine}
              canEdit={canEdit}
              bookmarked={bookmarked}
              onClose={() => setContextMenuPos(null)}
              onCopyText={handleCopyText}
              onReply={() => onReply(message)}
              onOpenThread={() => onOpenThread(message)}
              onToggleBookmark={() => onToggleBookmark(message)}
              onStartEdit={startEdit}
              onDelete={() => onDelete(message.id)}
            />
          ) : null}
        </article>
      )}
    </div>
  );
});
