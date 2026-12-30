import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BottomSheet,
  DatePicker,
  Select,
  Spinner,
  Textarea,
  TimePicker,
  useToast,
} from "@haekii-studio/ui-react";
import { ProfileCard } from "@/features/profile-card";
import { ChatMarkdown } from "@/shared/ui/markdown/chat-markdown";
import {
  useRemoveMessageBookmark,
  useSavedBookmarks,
} from "@/features/workspace";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import type {
  BotScheduleKind,
  ChatMention,
  ChatMessageView,
  ChatRoomDetailView,
  DirectoryBotSummary,
  DirectoryUserSummary,
} from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { useIsWideDesktop } from "@/shared/lib/use-is-wide-desktop";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { UserAvatar } from "@/shared/ui/user-avatar";
import { Icon } from "@/shared/ui/icon";
import { useResizablePanel, WorkspacePanelResizer } from "@/shared/ui/layout/panel-resizer";
import { WorkspaceAsideBackdrop } from "@/shared/ui/layout/workspace-aside-backdrop";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";
import type { OnPreviewImage } from "@/shared/ui/rich-editor/attachment-components";
import { formatFileSize } from "@/shared/ui/rich-editor/file-utils";

export interface ArtifactViewerData {
  title: string;
  content: string;
  language?: string;
  createdAt?: string;
}

const CRON_PRESETS = [
  { label: "평일 오전 9시 (월~금)", value: "0 9 * * 1-5" },
  { label: "매일 오전 9시", value: "0 9 * * *" },
  { label: "매일 오후 6시", value: "0 18 * * *" },
  { label: "매주 월요일 오전 9시", value: "0 9 * * 1" },
  { label: "매시간 정각", value: "0 * * * *" },
];

function formatShortTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

/** YYYY-MM-DDTHH:mm 로컬 일시 문자열을 날짜와 시간으로 분리합니다. */
function splitLocalDateTime(value: string): { date: string; time: string } {
  if (!value) return { date: "", time: "" };
  const [date = "", timePart = ""] = value.split("T");
  return { date, time: timePart.slice(0, 5) };
}

/** 날짜(YYYY-MM-DD)와 시간(HH:mm)을 로컬 일시 문자열(YYYY-MM-DDTHH:mm)로 합칩니다. */
function joinLocalDateTime(date: string, time: string): string {
  if (!date) return "";
  const normalizedTime = /^\d{2}:\d{2}$/.test(time) ? time : "09:00";
  return `${date}T${normalizedTime}`;
}

/** 로컬 일시 문자열(YYYY-MM-DDTHH:mm)을 현재 타임존 기준 ISO 문자열로 변환합니다. */
function localDateTimeToIso(value: string): string | null {
  const { date, time } = splitLocalDateTime(value);
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!dateMatch) return null;
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(time);
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = timeMatch ? Number(timeMatch[1]) : 0;
  const minute = timeMatch ? Number(timeMatch[2]) : 0;
  const localDate = new Date(year, month - 1, day, hour, minute, 0, 0);
  return Number.isNaN(localDate.getTime()) ? null : localDate.toISOString();
}

/* ============================================================================
 * 1. 참여자 패널 (W-1 데스크톱 260px L1 도킹 / W-1PM 모바일 바텀 시트)
 *    - 에이전트(N) · 멤버(N) 섹션 분리 -> 개별 행 중복 AI 태그 생략 (DESIGN.md §3)
 *    - 상태 점은 w-7 h-7 래퍼로 상단 닫기(w-7 h-7) 버튼 중심선과 0px 정렬
 * ============================================================================ */

interface ParticipantsPanelProps {
  open: boolean;
  room: ChatRoomDetailView;
  currentUserId: string;
  directoryUsers: ReadonlyArray<DirectoryUserSummary>;
  directoryBots: ReadonlyArray<DirectoryBotSummary>;
  onClose: () => void;
}

export function ParticipantsPanel({
  open,
  room,
  currentUserId,
  directoryUsers,
  directoryBots,
  onClose,
}: ParticipantsPanelProps) {
  const isMobile = useIsMobile();
  const isWideDesktop = useIsWideDesktop();
  const isTabletOverlay = !isMobile && !isWideDesktop;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { setPanelResizing } = useWorkspaceShell();
  const { setPanelNode, width, resizerProps } = useResizablePanel({
    storageKey: "cowork:ws:aside-participants-width:v2",
    defaultWidth: 560,
    minWidth: 320,
    maxWidth: 640,
    edge: "start",
    overlay: isTabletOverlay,
    maxViewportRatio: 0.5,
    onResizingChange: setPanelResizing,
  });
  const sheetRef = useRef<HTMLDialogElement>(null);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteUserId, setInviteUserId] = useState("");
  const [inviteBotId, setInviteBotId] = useState("");

  useEffect(() => {
    const el = sheetRef.current;
    if (!el || !isMobile) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open, isMobile]);

  const addMembersMutation = useMutation({
    mutationFn: (payload: { userIds?: string[]; botIds?: string[] }) =>
      coworkApi.messaging.addMembers(room.id, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRoom(room.id) });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
      setInviteUserId("");
      setInviteBotId("");
      setInviteOpen(false);
      toast.show({ title: "초대를 완료했어요.", color: "success" });
    },
  });

  const startDmMutation = useMutation({
    mutationFn: (payload: { kind: "dm" | "bot_dm"; targetUserId?: string; targetBotId?: string }) =>
      coworkApi.messaging.createOrOpenRoom(payload),
    onSuccess: async (targetRoom) => {
      await queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
      if (isMobile) onClose();
      await navigate({ to: "/messages/$roomId", params: { roomId: targetRoom.publicId ?? targetRoom.id } });
    },
    onError: (err) => {
      toast.show({
        title: "대화를 열지 못했어요",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  if (!open) return null;

  const agents = room.members.filter((m) => m.memberType === "bot");
  const humans = room.members.filter((m) => m.memberType === "user");
  const directoryUserMap = new Map(directoryUsers.map((u) => [u.id, u]));
  const directoryBotMap = new Map(directoryBots.map((b) => [b.id, b]));
  const existingUserIds = new Set(humans.map((m) => m.userId).filter(Boolean));
  const existingBotIds = new Set(agents.map((m) => m.botId).filter(Boolean));
  const invitableUsers = directoryUsers.filter((u) => !existingUserIds.has(u.id));
  const invitableBots = directoryBots.filter((b) => !existingBotIds.has(b.id));

  const body = (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="h-14 px-4 border-b border-surface flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[13.5px] font-semibold text-normal">참여자</span>
          <span className="text-[12px] text-quiet tabular-nums">{room.members.length}</span>
        </div>
        <button
          type="button"
          className="w-7 h-7 rounded-[6px] bg-surface-lowered hover:bg-surface-hover active:bg-surface-active text-quiet inline-flex items-center justify-center shrink-0"
          aria-label="참여자 패널 닫기"
          onClick={onClose}
        >
          <Icon name="close" size={14} />
        </button>
      </div>

      <div className="flex-1 min-h-0 cowork-sb-scroll px-4 py-4 flex flex-col gap-5">
        {room.kind === "group" && (invitableUsers.length > 0 || invitableBots.length > 0) ? (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              className="cowork-btn-secondary h-8 w-full"
              onClick={() => setInviteOpen((v) => !v)}
            >
              <Icon name="user-plus" size={14} className="text-quiet" />
              <span>멤버 · 에이전트 초대</span>
            </button>
            {inviteOpen ? (
              <div className="flex flex-col gap-2 p-2.5 rounded-[8px] bg-surface-raised border border-surface/80">
                {invitableUsers.length > 0 ? (
                  <div className="flex gap-1.5">
                    <Select
                      size="m"
                      className="flex-1"
                      value={inviteUserId}
                      onChange={(e) => setInviteUserId(e.target.value)}
                      aria-label="추가할 멤버 선택"
                    >
                      <option value="">멤버 선택</option>
                      {invitableUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.displayName}
                        </option>
                      ))}
                    </Select>
                    <button
                      type="button"
                      disabled={!inviteUserId || addMembersMutation.isPending}
                      className="h-8 px-2.5 rounded-[7px] bg-brand hover:opacity-90 active:opacity-80 text-brand-on-loud text-[12px] font-medium transition-opacity cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
                      onClick={() => addMembersMutation.mutate({ userIds: [inviteUserId] })}
                    >
                      추가
                    </button>
                  </div>
                ) : null}
                {invitableBots.length > 0 ? (
                  <div className="flex gap-1.5">
                    <Select
                      size="m"
                      className="flex-1"
                      value={inviteBotId}
                      onChange={(e) => setInviteBotId(e.target.value)}
                      aria-label="추가할 에이전트 선택"
                    >
                      <option value="">에이전트 선택</option>
                      {invitableBots.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </Select>
                    <button
                      type="button"
                      disabled={!inviteBotId || addMembersMutation.isPending}
                      className="h-8 px-2.5 rounded-[7px] bg-brand hover:opacity-90 active:opacity-80 text-brand-on-loud text-[12px] font-medium transition-opacity cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
                      onClick={() => addMembersMutation.mutate({ botIds: [inviteBotId] })}
                    >
                      추가
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {agents.length > 0 ? (
          <section className="flex flex-col gap-1.5" aria-label="에이전트">
            <h3 className="text-[11px] font-semibold tracking-[0.02em] text-quiet m-0 px-1">
              에이전트 ({agents.length})
            </h3>
            <div className="flex flex-col gap-0.5">
              {agents.map((m) => {
                const botDetail = m.botId ? directoryBotMap.get(m.botId) : undefined;
                const responseRule = room.kind === "group" ? "@멘션 시 응답" : "상시 대화";
                return (
                  <div
                    key={m.id}
                    className="flex items-center gap-2.5 py-1.5 pl-1 pr-0 rounded-[7px] hover:bg-surface-hover transition-colors"
                  >
                    <ProfileCard
                      placement="start"
                      triggerClassName="flex-1 min-w-0 gap-2.5"
                      profile={{
                        kind: "agent",
                        id: m.botId ?? m.id,
                        name: m.displayName,
                        handle: botDetail?.handle ?? m.botHandle ?? undefined,
                        roleLabel: "에이전트",
                        description: botDetail?.description || undefined,
                        teamLabel: responseRule,
                        status: "active",
                        avatarShape: m.avatarShape ?? botDetail?.avatarShape,
                        avatarColor: m.avatarColor ?? botDetail?.avatarColor,
                        avatarStyle: m.avatarStyle ?? botDetail?.avatarStyle,
                        avatarUrl: m.avatarUrl ?? botDetail?.avatarUrl,
                        avatarDominantColor:
                          m.avatarDominantColor ?? botDetail?.avatarDominantColor,
                      }}
                      onMessage={
                        m.botId
                          ? () =>
                              startDmMutation.mutate({
                                kind: "bot_dm",
                                targetBotId: m.botId!,
                              })
                          : undefined
                      }
                      messageLoading={startDmMutation.isPending}
                    >
                      <BotAvatar
                        shape={m.avatarShape}
                        color={m.avatarColor}
                        avatarStyle={m.avatarStyle}
                        avatarUrl={m.avatarUrl}
                        dominantColor={m.avatarDominantColor}
                        size="xs"
                        className="!w-7 !h-7 !rounded-[8px]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium text-normal truncate">
                          {m.displayName}
                        </div>
                        <div className="text-[11px] text-quiet truncate">
                          {responseRule}
                        </div>
                      </div>
                    </ProfileCard>
                    <span className="w-7 h-7 inline-flex items-center justify-center shrink-0">
                      <span className="w-2 h-2 rounded-full bg-success" aria-label="활성" />
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        <section className="flex flex-col gap-1.5" aria-label="멤버">
          <h3 className="text-[11px] font-semibold tracking-[0.02em] text-quiet m-0 px-1">
            멤버 ({humans.length})
          </h3>
          <div className="flex flex-col gap-0.5">
            {humans.map((m) => {
              const userDetail = m.userId ? directoryUserMap.get(m.userId) : undefined;
              const isSelf = m.userId === currentUserId;
              const roleLabel = m.role === "owner" ? "소유자" : "멤버";
              return (
                <div
                  key={m.id}
                  className="flex items-center gap-2.5 py-1.5 pl-1 pr-0 rounded-[7px] hover:bg-surface-hover transition-colors"
                >
                  <ProfileCard
                    placement="start"
                    triggerClassName="flex-1 min-w-0 gap-2.5"
                    profile={{
                      kind: "member",
                      id: m.userId ?? m.id,
                      name: m.displayName,
                      email: m.email ?? userDetail?.email ?? undefined,
                      title: userDetail?.title || undefined,
                      roleLabel,
                      roleColor: m.role === "owner" ? "brand" : "neutral",
                      status: m.presenceStatus ?? userDetail?.presenceStatus ?? "offline",
                      statusMessage: userDetail?.statusMessage || undefined,
                      isSelf,
                      avatarShape: m.avatarShape ?? userDetail?.avatarMember,
                      avatarColor: m.avatarColor ?? userDetail?.avatarBgColor,
                      avatarStyle: m.avatarStyle ?? userDetail?.avatarStyle,
                      avatarUrl: m.avatarUrl ?? userDetail?.avatarUrl,
                      avatarDominantColor:
                        m.avatarDominantColor ?? userDetail?.avatarDominantColor,
                    }}
                    onMessage={
                      !isSelf && m.userId
                        ? () =>
                            startDmMutation.mutate({
                              kind: "dm",
                              targetUserId: m.userId!,
                            })
                        : undefined
                    }
                    messageLoading={startDmMutation.isPending}
                  >
                    <UserAvatar
                      seed={m.userId ?? m.displayName}
                      member={m.avatarShape}
                      avatarStyle={m.avatarStyle}
                      bgColor={m.avatarColor}
                      avatarUrl={m.avatarUrl}
                      dominantColor={m.avatarDominantColor}
                      size={28}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium text-normal truncate">
                        {m.displayName}
                        {isSelf ? " (나)" : ""}
                      </div>
                      <div className="text-[11px] text-quiet truncate">
                        {roleLabel}
                      </div>
                    </div>
                  </ProfileCard>
                  <span className="w-7 h-7 inline-flex items-center justify-center shrink-0">
                    <span className="w-2 h-2 rounded-full bg-success" aria-label="온라인" />
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <BottomSheet
        id="cowork-participants-sheet"
        ref={sheetRef}
        label="참여자 목록"
        onClose={onClose}
      >
        <div className="flex flex-col max-h-[72dvh] min-h-0 overflow-hidden">{body}</div>
      </BottomSheet>
    );
  }

  return (
    <>
      {isTabletOverlay ? (
        <WorkspaceAsideBackdrop open label="참여자 패널 닫기" onClose={onClose} />
      ) : null}
      <aside
        ref={setPanelNode}
        data-overlay={isTabletOverlay ? "true" : undefined}
        className={
          isTabletOverlay
            ? "hidden md:flex cowork-ws-aside shrink-0 bg-surface flex-col"
            : "hidden md:flex cowork-ws-aside shrink-0 h-full bg-surface border-l border-surface flex-col"
        }
        style={{ "--cowork-aside-width": `${width}px` } as CSSProperties}
        aria-label="참여자"
      >
        <WorkspacePanelResizer
          {...resizerProps}
          label="참여자 패널 너비 조절"
        />
        {body}
      </aside>
    </>
  );
}

/* ============================================================================
 * 2. 스레드 패널 (C-1 데스크톱 L1 도킹 / C-1M 모바일 풀스크린 오버레이)
 * ============================================================================ */

interface ThreadPanelProps {
  rootMessage: ChatMessageView;
  replies: ReadonlyArray<ChatMessageView>;
  onClose: () => void;
  onSendReply: (bodyText: string, root: ChatMessageView) => Promise<void>;
}

export function ThreadPanel({
  rootMessage,
  replies,
  onClose,
  onSendReply,
}: ThreadPanelProps) {
  const isMobile = useIsMobile();
  const isWideDesktop = useIsWideDesktop();
  const isTabletOverlay = !isMobile && !isWideDesktop;
  const { setPanelResizing } = useWorkspaceShell();
  const { setPanelNode, width, resizerProps } = useResizablePanel({
    storageKey: "cowork:ws:aside-thread-width:v2",
    defaultWidth: 560,
    minWidth: 320,
    maxWidth: 640,
    edge: "start",
    overlay: isTabletOverlay,
    maxViewportRatio: 0.5,
    onResizingChange: setPanelResizing,
  });
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      await onSendReply(text, rootMessage);
      setDraft("");
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      {isTabletOverlay ? (
        <WorkspaceAsideBackdrop open label="스레드 닫기" onClose={onClose} />
      ) : null}
      <aside
        ref={setPanelNode}
        data-overlay={isTabletOverlay ? "true" : undefined}
        className={
          isMobile
            ? "fixed inset-0 z-40 cowork-ws-aside shrink-0 h-full bg-surface flex flex-col"
            : isTabletOverlay
              ? "cowork-ws-aside shrink-0 bg-surface flex flex-col"
              : "relative cowork-ws-aside shrink-0 h-full bg-surface border-l border-surface flex flex-col"
        }
        style={{ "--cowork-aside-width": `${width}px` } as CSSProperties}
        aria-label="스레드"
      >
      <WorkspacePanelResizer
        {...resizerProps}
        label="스레드 패널 너비 조절"
      />
      <div className="h-14 px-4 border-b border-surface flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <Icon name="reply" variant="duotone" size={16} className="text-normal" />
          <span className="text-[13.5px] font-semibold text-normal">스레드</span>
          <span className="text-[12px] text-quiet tabular-nums">
            답글 {replies.length}개
          </span>
        </div>
        <button
          type="button"
          className="w-7 h-7 rounded-[6px] bg-surface-lowered hover:bg-surface-hover active:bg-surface-active text-quiet inline-flex items-center justify-center"
          aria-label="스레드 닫기"
          onClick={onClose}
        >
          <Icon name="close" size={14} />
        </button>
      </div>

      <div className="flex-1 min-h-0 cowork-sb-scroll px-4 py-4 flex flex-col gap-4">
        {/* 원글 */}
        <div className="flex items-start gap-2.5 pb-4 border-b border-surface">
          {rootMessage.senderType === "bot" ? (
            <BotAvatar
              shape={rootMessage.senderAvatarShape}
              color={rootMessage.senderAvatarColor}
              avatarStyle={rootMessage.senderAvatarStyle}
              avatarUrl={rootMessage.senderAvatarUrl}
              dominantColor={rootMessage.senderAvatarDominantColor}
              size="xs"
              className="!w-7 !h-7 !rounded-[8px]"
            />
          ) : (
            <UserAvatar
              seed={rootMessage.senderUserId ?? rootMessage.senderName}
              member={rootMessage.senderAvatarShape}
              avatarStyle={rootMessage.senderAvatarStyle}
              bgColor={rootMessage.senderAvatarColor}
              avatarUrl={rootMessage.senderAvatarUrl}
              dominantColor={rootMessage.senderAvatarDominantColor}
              size={28}
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 mb-0.5">
              <span className="text-[13px] font-semibold text-normal">
                {rootMessage.senderName}
              </span>
              {rootMessage.senderType === "bot" ? (
                <span className="cowork-ai-tag" aria-label="에이전트">
                  AI
                </span>
              ) : null}
              <span className="text-[11px] text-quiet">
                {formatShortTime(rootMessage.createdAt)}
              </span>
            </div>
            <p className="text-[13px] leading-[1.55] text-normal m-0 whitespace-pre-wrap">
              {rootMessage.bodyText}
            </p>
          </div>
        </div>

        {/* 답글 목록 */}
        {replies.length === 0 ? (
          <p className="text-[12.5px] text-quiet m-0 py-6 text-center">
            아직 답글이 없어요. 첫 답글을 남겨 보세요.
          </p>
        ) : (
          <div className="flex flex-col gap-3.5">
            {replies.map((reply) => (
              <div key={reply.id} className="flex items-start gap-2.5">
                {reply.senderType === "bot" ? (
                  <BotAvatar
                    shape={reply.senderAvatarShape}
                    color={reply.senderAvatarColor}
                    avatarStyle={reply.senderAvatarStyle}
                    avatarUrl={reply.senderAvatarUrl}
                    dominantColor={reply.senderAvatarDominantColor}
                    size="xs"
                  />
                ) : (
                  <UserAvatar
                    seed={reply.senderUserId ?? reply.senderName}
                    member={reply.senderAvatarShape}
                    avatarStyle={reply.senderAvatarStyle}
                    bgColor={reply.senderAvatarColor}
                    avatarUrl={reply.senderAvatarUrl}
                    dominantColor={reply.senderAvatarDominantColor}
                    size={24}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <span className="text-[12.5px] font-semibold text-normal">
                      {reply.senderName}
                    </span>
                    {reply.senderType === "bot" ? (
                      <span className="cowork-ai-tag" aria-label="에이전트">
                        AI
                      </span>
                    ) : null}
                    <span className="text-[11px] text-quiet">
                      {formatShortTime(reply.createdAt)}
                    </span>
                  </div>
                  <p className="text-[13px] leading-[1.55] text-normal m-0 whitespace-pre-wrap">
                    {reply.deleted ? "삭제된 메시지예요." : reply.bodyText}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="p-3 border-t border-surface flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="스레드에 답글 쓰기"
          className="cowork-input !h-9 flex-1 text-[13px]"
        />
        <button
          type="submit"
          disabled={!draft.trim() || sending}
          className="w-9 h-9 rounded-[8px] bg-brand hover:opacity-90 text-brand-on-loud inline-flex items-center justify-center shrink-0 disabled:opacity-45"
          aria-label="답글 전송"
        >
          <Icon name="send" size={15} />
        </button>
      </form>
    </aside>
    </>
  );
}

/* ============================================================================
 * 3. 검색 · 고정 · 파일 · 예약 작업 패널 (C-2)
 * ============================================================================ */

type SearchPinsTab = "search" | "pins" | "files" | "schedules";

interface SearchPinsPanelProps {
  room: ChatRoomDetailView;
  messages: ReadonlyArray<ChatMessageView>;
  initialTab?: SearchPinsTab;
  onClose: () => void;
  onPreviewImage: OnPreviewImage;
}

export function SearchPinsPanel({
  room,
  messages,
  initialTab = "search",
  onClose,
  onPreviewImage,
}: SearchPinsPanelProps) {
  const isMobile = useIsMobile();
  const isWideDesktop = useIsWideDesktop();
  const isTabletOverlay = !isMobile && !isWideDesktop;
  const queryClient = useQueryClient();
  const toast = useToast();
  const { setPanelResizing } = useWorkspaceShell();
  const { setPanelNode, width, resizerProps } = useResizablePanel({
    storageKey: "cowork:ws:aside-search-width:v2",
    defaultWidth: 560,
    minWidth: 320,
    maxWidth: 640,
    edge: "start",
    overlay: isTabletOverlay,
    maxViewportRatio: 0.5,
    onResizingChange: setPanelResizing,
  });
  const bookmarks = useSavedBookmarks();
  const removeMessageBookmark = useRemoveMessageBookmark();
  const [tab, setTab] = useState<SearchPinsTab>(initialTab);
  const [q, setQ] = useState("");
  const [schedFormOpen, setSchedFormOpen] = useState(false);
  const [schedTitle, setSchedTitle] = useState("");
  const [schedPrompt, setSchedPrompt] = useState("");
  const [schedKind, setSchedKind] = useState<BotScheduleKind>("cron");
  const [schedCron, setSchedCron] = useState("0 9 * * 1-5");
  const [schedRunAt, setSchedRunAt] = useState("");
  const [schedRunTimeDraft, setSchedRunTimeDraft] = useState("");
  const schedRunParts = splitLocalDateTime(schedRunAt);

  const roomBotMembers = room.members.filter((m) => m.memberType === "bot" && m.botId);

  const searchResults = useMemo(() => {
    const trimmed = q.trim().toLowerCase();
    if (!trimmed) return messages.slice(-10).reverse();
    return messages
      .filter(
        (m) =>
          !m.deleted &&
          (m.bodyText.toLowerCase().includes(trimmed) ||
            m.senderName.toLowerCase().includes(trimmed)),
      )
      .reverse();
  }, [messages, q]);

  const roomBookmarks = useMemo(
    () => bookmarks.filter((b) => b.roomId === room.id),
    [bookmarks, room.id],
  );

  const filesQuery = useQuery({
    queryKey: coworkQueryKeys.messagingAttachments(room.id),
    queryFn: () => coworkApi.messaging.listAttachments(room.id, 50),
    enabled: tab === "files",
  });
  const imageFiles = useMemo(
    () => (filesQuery.data ?? []).filter((file) => file.isImage),
    [filesQuery.data],
  );

  const schedulesQuery = useQuery({
    queryKey: coworkQueryKeys.messagingSchedules(room.id),
    queryFn: () => coworkApi.messaging.listSchedules(room.id),
    enabled: tab === "schedules",
  });

  const createScheduleMutation = useMutation({
    mutationFn: () =>
      coworkApi.messaging.createSchedule(room.id, {
        botId: roomBotMembers[0]?.botId ?? undefined,
        title: schedTitle.trim(),
        prompt: schedPrompt.trim(),
        scheduleKind: schedKind,
        cronExpr: schedKind === "cron" ? schedCron.trim() : null,
        runAt: schedKind === "once" ? localDateTimeToIso(schedRunAt) : null,
        timezone: "Asia/Seoul",
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingSchedules(room.id) });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRoom(room.id) });
      setSchedTitle("");
      setSchedPrompt("");
      setSchedFormOpen(false);
      toast.show({ title: "예약 작업을 등록했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: "등록하지 못했어요",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const toggleScheduleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      coworkApi.messaging.updateSchedule(room.id, id, { enabled }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingSchedules(room.id) });
    },
  });

  const deleteScheduleMutation = useMutation({
    mutationFn: (id: string) => coworkApi.messaging.deleteSchedule(room.id, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingSchedules(room.id) });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRoom(room.id) });
      toast.show({ title: "예약 작업을 삭제했어요.", color: "neutral" });
    },
  });

  const runScheduleNowMutation = useMutation({
    mutationFn: (id: string) => coworkApi.messaging.runScheduleNow(room.id, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingSchedules(room.id) });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingMessages(room.id) });
      toast.show({ title: "예약 작업을 실행했어요.", color: "success" });
    },
  });

  return (
    <>
      {isTabletOverlay ? (
        <WorkspaceAsideBackdrop open label="대화 도구 패널 닫기" onClose={onClose} />
      ) : null}
      <aside
        ref={setPanelNode}
        data-overlay={isTabletOverlay ? "true" : undefined}
        className={
          isMobile
            ? "fixed inset-0 z-40 cowork-ws-aside shrink-0 h-full bg-surface flex flex-col"
            : isTabletOverlay
              ? "cowork-ws-aside shrink-0 bg-surface flex flex-col"
              : "relative cowork-ws-aside shrink-0 h-full bg-surface border-l border-surface flex flex-col"
        }
        style={{ "--cowork-aside-width": `${width}px` } as CSSProperties}
        aria-label="검색 및 고정 메시지"
      >
      <WorkspacePanelResizer
        {...resizerProps}
        label="대화 도구 패널 너비 조절"
      />
      <div className="h-14 px-4 border-b border-surface flex items-center justify-between shrink-0">
        <span className="text-[13.5px] font-semibold text-normal">대화 도구</span>
        <button
          type="button"
          className="w-7 h-7 rounded-[6px] bg-surface-lowered hover:bg-surface-hover active:bg-surface-active text-quiet inline-flex items-center justify-center"
          aria-label="패널 닫기"
          onClick={onClose}
        >
          <Icon name="close" size={14} />
        </button>
      </div>

      <div
        className="px-4 h-10 border-b border-surface flex items-center gap-4 text-[12px] shrink-0"
        role="tablist"
        aria-label="대화 도구 탭"
      >
        {(
          [
            { id: "search", label: "검색" },
            { id: "pins", label: `고정 ${roomBookmarks.length > 0 ? roomBookmarks.length : ""}` },
            { id: "files", label: "파일" },
            { id: "schedules", label: `예약 ${room.scheduleCount > 0 ? room.scheduleCount : ""}` },
          ] as const
        ).map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`h-full border-b-2 transition-colors whitespace-nowrap ${
                active
                  ? "border-brand font-semibold text-normal"
                  : "border-transparent text-quiet hover:text-normal"
              }`}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 min-h-0 cowork-sb-scroll px-4 py-3 flex flex-col gap-3">
        {tab === "search" ? (
          <>
            <div className="relative">
              <Icon
                name="search"
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-quiet"
              />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="대화 내용 · 작성자 검색"
                className="cowork-input !h-9 pl-8 text-[13px]"
              />
            </div>
            <div className="flex flex-col divide-y divide-surface/70">
              {searchResults.length === 0 ? (
                <p className="text-[12.5px] text-quiet text-center py-8 m-0">
                  일치하는 메시지가 없어요.
                </p>
              ) : (
                searchResults.map((m) => (
                  <div key={m.id} className="py-2.5 flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[11.5px]">
                      <span className="font-medium text-normal">{m.senderName}</span>
                      <span className="text-quiet">{formatShortTime(m.createdAt)}</span>
                    </div>
                    <p className="text-[12.5px] text-quiet leading-[1.5] m-0 line-clamp-3">
                      {m.bodyText}
                    </p>
                  </div>
                ))
              )}
            </div>
          </>
        ) : null}

        {tab === "pins" ? (
          roomBookmarks.length === 0 ? (
            <p className="text-[12.5px] text-quiet text-center py-8 m-0">
              저장한 고정 메시지가 아직 없어요. 메시지 위에 마우스를 올려 저장해 보세요.
            </p>
          ) : (
            <div className="flex flex-col divide-y divide-surface/70">
              {roomBookmarks.map((bm) => (
                <div key={bm.messageId} className="py-3 flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11.5px]">
                    <span className="font-semibold text-normal">{bm.senderName}</span>
                    <button
                      type="button"
                      className="text-quiet hover:text-normal"
                      onClick={() => removeMessageBookmark(bm.messageId)}
                    >
                      해제
                    </button>
                  </div>
                  <p className="text-[12.5px] text-normal leading-[1.5] m-0">
                    {bm.bodyText}
                  </p>
                </div>
              ))}
            </div>
          )
        ) : null}

        {tab === "files" ? (
          filesQuery.isLoading ? (
            <div className="py-8 flex justify-center">
              <Spinner size="s" label="파일 불러오는 중" />
            </div>
          ) : (filesQuery.data ?? []).length === 0 ? (
            <p className="text-[12.5px] text-quiet text-center py-8 m-0">
              공유된 파일이 아직 없어요.
            </p>
          ) : (
            <div className="flex flex-col divide-y divide-surface/70">
              {(filesQuery.data ?? []).map((file) => (
                <div key={file.id} className="py-2.5 flex items-center gap-2.5">
                  {file.isImage ? (
                    <button
                      type="button"
                      className="w-9 h-9 rounded-[6px] overflow-hidden border border-surface hover:opacity-85 active:opacity-75 transition-opacity cursor-pointer shrink-0"
                      aria-label={`${file.fileName} 크게 보기`}
                      onClick={() =>
                        onPreviewImage({ images: imageFiles, index: imageFiles.indexOf(file) })
                      }
                    >
                      <img src={file.url} alt={file.fileName} className="w-full h-full object-cover" />
                    </button>
                  ) : (
                    <span className="w-9 h-9 rounded-[6px] bg-surface-lowered inline-flex items-center justify-center shrink-0 text-quiet">
                      <Icon name="file-text" size={16} />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <a
                      href={file.url}
                      download={file.fileName}
                      className="block text-[12.5px] font-medium text-normal truncate hover:underline"
                    >
                      {file.fileName}
                    </a>
                    <span className="text-[11px] text-quiet">
                      {formatFileSize(file.sizeBytes)} · {formatRelativeDate(file.createdAt)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : null}

        {tab === "schedules" ? (
          <div className="flex flex-col gap-3">
            {roomBotMembers.length === 0 ? (
              <p className="text-[12.5px] text-quiet m-0 py-6 text-center">
                예약 작업을 등록하려면 먼저 대화방에 에이전트를 초대해 주세요.
              </p>
            ) : (
              <>
                <button
                  type="button"
                  className="cowork-btn-secondary h-8 w-full"
                  onClick={() => setSchedFormOpen((v) => !v)}
                >
                  <Icon name="clock" size={14} className="text-quiet" />
                  <span>{schedFormOpen ? "입력 닫기" : "새 예약 작업 등록"}</span>
                </button>
                {schedFormOpen ? (
                  <form
                    className="flex flex-col gap-2.5 p-3 rounded-[9px] bg-surface-raised border border-surface/80"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!schedTitle.trim() || !schedPrompt.trim()) return;
                      createScheduleMutation.mutate();
                    }}
                  >
                    <input
                      type="text"
                      className="cowork-input !h-8 text-[12.5px]"
                      placeholder="예약 제목"
                      value={schedTitle}
                      onChange={(e) => setSchedTitle(e.target.value)}
                    />
                    <div className="flex gap-1 p-0.5 rounded-[7px] bg-neutral-quiet">
                      {(["cron", "once"] as const).map((k) => (
                        <button
                          key={k}
                          type="button"
                          className={`flex-1 h-7 rounded-[5px] text-[11.5px] font-medium transition-colors cursor-pointer ${
                            schedKind === k
                              ? "bg-surface text-normal shadow-xs"
                              : "text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active"
                          }`}
                          onClick={() => setSchedKind(k)}
                        >
                          {k === "cron" ? "반복" : "1회 예약"}
                        </button>
                      ))}
                    </div>
                    {schedKind === "cron" ? (
                      <>
                        <Select
                          size="m"
                          aria-label="예약 반복 주기"
                          value={
                            CRON_PRESETS.some((p) => p.value === schedCron) ? schedCron : "__custom"
                          }
                          onChange={(e) => {
                            if (e.target.value !== "__custom") setSchedCron(e.target.value);
                          }}
                        >
                          {CRON_PRESETS.map((p) => (
                            <option key={p.value} value={p.value}>
                              {p.label}
                            </option>
                          ))}
                          <option value="__custom">직접 입력</option>
                        </Select>
                        <input
                          type="text"
                          className="cowork-input !h-8 text-[12px] font-mono"
                          value={schedCron}
                          onChange={(e) => setSchedCron(e.target.value)}
                          placeholder="0 9 * * 1-5"
                        />
                      </>
                    ) : (
                      <div className="grid grid-cols-2 gap-2" role="group" aria-label="1회 예약 실행 일시">
                        <DatePicker
                          size="m"
                          label="예약 실행 날짜"
                          placeholder="날짜 선택"
                          value={schedRunParts.date || null}
                          onValueChange={(nextDate) => {
                            if (!nextDate) {
                              setSchedRunAt("");
                              return;
                            }
                            const time = schedRunParts.time || schedRunTimeDraft || "09:00";
                            setSchedRunTimeDraft(time);
                            setSchedRunAt(joinLocalDateTime(nextDate, time));
                          }}
                        />
                        <TimePicker
                          size="m"
                          label="예약 실행 시간"
                          placeholder="시간 선택"
                          value={schedRunParts.time || schedRunTimeDraft || null}
                          onValueChange={(nextTime) => {
                            setSchedRunTimeDraft(nextTime);
                            if (schedRunParts.date) {
                              setSchedRunAt(joinLocalDateTime(schedRunParts.date, nextTime));
                            }
                          }}
                        />
                      </div>
                    )}
                    <Textarea
                      rows={2}
                      size="m"
                      resize="none"
                      placeholder="에이전트에게 맡길 내용"
                      value={schedPrompt}
                      onChange={(e) => setSchedPrompt(e.target.value)}
                    />
                    <button
                      type="submit"
                      disabled={
                        !schedTitle.trim() || !schedPrompt.trim() || createScheduleMutation.isPending
                      }
                      className="h-8 rounded-[7px] bg-brand hover:opacity-90 active:opacity-80 text-brand-on-loud text-[12px] font-medium transition-opacity cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      저장
                    </button>
                  </form>
                ) : null}
              </>
            )}

            {schedulesQuery.isLoading ? (
              <div className="py-6 flex justify-center">
                <Spinner size="s" label="예약 불러오는 중" />
              </div>
            ) : (schedulesQuery.data ?? []).length === 0 ? (
              <p className="text-[12px] text-quiet text-center py-4 m-0">
                등록된 예약 작업이 아직 없어요.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {(schedulesQuery.data ?? []).map((sched) => (
                  <div
                    key={sched.id}
                    className="p-3 rounded-[9px] bg-surface-raised border border-surface/80 flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-[12.5px] font-semibold text-normal truncate">
                        {sched.title}
                      </strong>
                      <span
                        className={`px-1.5 py-[1px] rounded-[4px] text-[10.5px] font-medium shrink-0 ${
                          sched.enabled
                            ? "bg-success-quiet text-success-on-quiet"
                            : "bg-brand-quiet text-quiet"
                        }`}
                      >
                        {sched.enabled ? "활성" : "중지"}
                      </span>
                    </div>
                    <div className="text-[11px] text-quiet font-mono">
                      {sched.scheduleKind === "cron"
                        ? sched.cronExpr
                        : sched.runAt
                          ? formatFullDateTime(sched.runAt)
                          : "1회"}
                    </div>
                    <p className="text-[12px] text-quiet m-0 line-clamp-2">{sched.prompt}</p>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        className="text-[11.5px] font-medium text-normal hover:underline"
                        onClick={() => runScheduleNowMutation.mutate(sched.id)}
                      >
                        지금 실행
                      </button>
                      <button
                        type="button"
                        className="text-[11.5px] text-quiet hover:text-normal"
                        onClick={() =>
                          toggleScheduleMutation.mutate({
                            id: sched.id,
                            enabled: !sched.enabled,
                          })
                        }
                      >
                        {sched.enabled ? "일시중지" : "다시 켜기"}
                      </button>
                      <button
                        type="button"
                        className="ml-auto text-[11.5px] text-danger-on-quiet hover:underline"
                        onClick={() => deleteScheduleMutation.mutate(sched.id)}
                      >
                        삭제
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </aside>
    </>
  );
}

/* ============================================================================
 * 4. 아티팩트 분할 뷰어 (A-3)
 * ============================================================================ */

interface ArtifactSplitPanelProps {
  artifact: ArtifactViewerData;
  onClose: () => void;
}

export function ArtifactSplitPanel({ artifact, onClose }: ArtifactSplitPanelProps) {
  const isMobile = useIsMobile();
  const isWideDesktop = useIsWideDesktop();
  const isTabletOverlay = !isMobile && !isWideDesktop;
  const toast = useToast();
  const { setPanelResizing } = useWorkspaceShell();
  const { setPanelNode, width, resizerProps } = useResizablePanel({
    storageKey: "cowork:ws:aside-artifact-width:v2",
    defaultWidth: 560,
    minWidth: 320,
    maxWidth: 760,
    edge: "start",
    overlay: isTabletOverlay,
    maxViewportRatio: 0.55,
    onResizingChange: setPanelResizing,
  });
  const [viewMode, setViewMode] = useState<"preview" | "raw">("preview");
  const lines = artifact.content.split(/\r?\n/).length;

  return (
    <>
      {isTabletOverlay ? (
        <WorkspaceAsideBackdrop open label="아티팩트 닫기" onClose={onClose} />
      ) : null}
      <aside
        ref={setPanelNode}
        data-overlay={isTabletOverlay ? "true" : undefined}
        className={
          isMobile
            ? "fixed inset-0 z-40 cowork-ws-aside shrink-0 h-full bg-surface flex flex-col"
            : isTabletOverlay
              ? "cowork-ws-aside shrink-0 bg-surface flex flex-col"
              : "relative cowork-ws-aside shrink-0 h-full bg-surface border-l border-surface flex flex-col"
        }
        style={{ "--cowork-aside-width": `${width}px` } as CSSProperties}
        aria-label="아티팩트 뷰어"
      >
      <WorkspacePanelResizer
        {...resizerProps}
        label="아티팩트 뷰어 너비 조절"
      />
      <div className="h-14 px-4 border-b border-surface flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Icon name="document" variant="duotone" size={16} className="text-normal shrink-0" />
          <span className="text-[13.5px] font-semibold text-normal truncate">
            {artifact.title}
          </span>
          <span className="px-1.5 py-[1px] rounded-[4px] bg-brand-quiet text-quiet text-[10.5px] font-medium shrink-0">
            문서
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            className="w-7 h-7 rounded-[6px] hover:bg-surface-hover active:bg-surface-active text-quiet inline-flex items-center justify-center"
            aria-label="복사"
            onClick={() => {
              void navigator.clipboard.writeText(artifact.content);
              toast.show({ title: "내용을 복사했어요.", color: "success" });
            }}
          >
            <Icon name="copy" size={14} />
          </button>
          <button
            type="button"
            className="w-7 h-7 rounded-[6px] bg-surface-lowered hover:bg-surface-hover active:bg-surface-active text-quiet inline-flex items-center justify-center"
            aria-label="아티팩트 닫기"
            onClick={onClose}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      </div>

      <div className="px-4 h-10 border-b border-surface flex items-center justify-between text-[12px] shrink-0">
        <div className="inline-flex p-0.5 rounded-[7px] bg-surface-lowered gap-0.5">
          {(["preview", "raw"] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={`h-6 px-2.5 rounded-[5px] text-[11.5px] font-medium transition-colors cursor-pointer ${
                viewMode === m
                  ? "bg-surface text-normal shadow-xs"
                  : "text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active"
              }`}
              onClick={() => setViewMode(m)}
            >
              {m === "preview" ? "미리보기" : "원문"}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-quiet">
          {lines}줄{artifact.createdAt ? ` · ${formatShortTime(artifact.createdAt)}` : ""}
        </span>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-5">
        {viewMode === "raw" ? (
          <pre className="m-0 p-4 rounded-[9px] bg-surface-raised border border-surface/80 font-mono text-[12px] leading-[1.6] text-normal whitespace-pre-wrap break-words">
            {artifact.content}
          </pre>
        ) : (
          <div className="cowork-msg-prose text-[13.5px] leading-[1.65]">
            <ChatMarkdown content={artifact.content} />
          </div>
        )}
      </div>
    </aside>
    </>
  );
}

export type { ChatMention };
