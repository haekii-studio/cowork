import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDropzone } from "react-dropzone";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Avatar,
  Badge,
  Button,
  Spinner,
  TextField,
  Tooltip,
  useToast,
} from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import { ChatMarkdown } from "@/features/assistant/chat-markdown";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import type {
  AssistantToolCallRecord,
  ChatAttachmentView,
  ChatMention,
  ChatMessageView,
  ChatRoomDetailView,
  UserView,
} from "@/shared/api/types";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import {
  AttachmentUploadQueue,
  type StagedUploadItem,
} from "@/shared/ui/rich-editor/attachment-components";
import {
  DenChatComposerEditor,
  type DenChatComposerHandle,
  type MentionCandidate,
} from "@/shared/ui/rich-editor/den-chat-composer-editor";
import { fileToBase64, readImageDimensions } from "@/shared/ui/rich-editor/editor-utils";
import { MessageItemRow } from "./message-item-row";
import type { MessagingSocketStatus } from "./use-messaging-socket";

export interface LiveBotStreamState {
  runId: string;
  botId: string;
  botName: string;
  text: string;
  toolCalls: AssistantToolCallRecord[];
}

interface RoomConversationPaneProps {
  room: ChatRoomDetailView;
  user: UserView;
  messages: ReadonlyArray<ChatMessageView>;
  optimisticIds: ReadonlySet<string>;
  loadingMessages: boolean;
  hasMoreBefore: boolean;
  loadingMoreBefore: boolean;
  socketStatus: MessagingSocketStatus;
  activeBotStreams: ReadonlyArray<LiveBotStreamState>;
  typingUsers: ReadonlyArray<{ userId: string; displayName: string }>;
  inspectorOpen: boolean;
  initialLastReadSeq: number;
  onBackMobile: () => void;
  onToggleInspector: () => void;
  onLoadMoreBefore: () => Promise<void>;
  onSendMessage: (payload: {
    bodyText: string;
    bodyDoc: Record<string, unknown> | null;
    mentions: ChatMention[];
    attachmentIds: string[];
    attachmentsPreview: ChatAttachmentView[];
    replyTo: ChatMessageView | null;
  }) => Promise<void>;
  onDeleteMessage: (messageId: string) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onDecideApproval: (approvalId: string, decision: "approve" | "reject") => void;
  approvalBusyId: string | null;
  onTypingChange: (isTyping: boolean) => void;
  onPreviewImage: (attachment: ChatAttachmentView) => void;
}

function formatKoreanDateHeader(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const ymd = new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
  const weekday = new Intl.DateTimeFormat("ko-KR", { weekday: "short" }).format(date);
  return `${ymd} (${weekday})`;
}

function isSameCalendarDay(aIso: string, bIso: string): boolean {
  const a = new Date(aIso);
  const b = new Date(bIso);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function canGroupMessages(prev: ChatMessageView | undefined, curr: ChatMessageView): boolean {
  if (!prev) return false;
  if (prev.deleted || curr.deleted) return false;
  if (prev.senderType !== curr.senderType || curr.senderType === "system") return false;
  if (prev.messageKind !== "text" || curr.messageKind !== "text") return false;
  if (curr.replyTo) return false;
  if (prev.senderType === "user" && prev.senderUserId !== curr.senderUserId) return false;
  if (prev.senderType === "bot" && prev.senderBotId !== curr.senderBotId) return false;
  if (!isSameCalendarDay(prev.createdAt, curr.createdAt)) return false;
  const diffMs = new Date(curr.createdAt).getTime() - new Date(prev.createdAt).getTime();
  return diffMs >= 0 && diffMs < 5 * 60_000;
}

export function RoomConversationPane({
  room,
  user,
  messages,
  optimisticIds,
  loadingMessages,
  hasMoreBefore,
  loadingMoreBefore,
  socketStatus,
  activeBotStreams,
  typingUsers,
  inspectorOpen,
  initialLastReadSeq,
  onBackMobile,
  onToggleInspector,
  onLoadMoreBefore,
  onSendMessage,
  onDeleteMessage,
  onToggleReaction,
  onDecideApproval,
  approvalBusyId,
  onTypingChange,
  onPreviewImage,
}: RoomConversationPaneProps) {
  const { avatarStyle } = useDenTheme();
  const queryClient = useQueryClient();
  const toast = useToast();

  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<DenChatComposerHandle>(null);
  const stuckToBottomRef = useRef(true);

  const [composerEmpty, setComposerEmpty] = useState(true);
  const [showFormatBar, setShowFormatBar] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessageView | null>(null);
  const [stagedUploads, setStagedUploads] = useState<StagedUploadItem[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [activeTouchMsgId, setActiveTouchMsgId] = useState<string | null>(null);

  // '/' 슬래시 명령어 온톨로지 지식 참조 후보 로드 (캐시 재사용)
  const ontologySuggestQuery = useQuery({
    queryKey: denQueryKeys.ontologyList({ size: 40 }),
    queryFn: () => denApi.ontology.list({ size: 40 }),
    staleTime: 60_000,
  });

  const mentionCandidates = useMemo<MentionCandidate[]>(() => {
    const bots: MentionCandidate[] = room.members
      .filter((m) => m.memberType === "bot" && m.botId)
      .map((m) => ({
        kind: "bot",
        id: m.botId!,
        label: m.displayName,
        subtitle: m.botScope === "org" ? "조직 봇" : "개인 봇",
        avatarShape: m.avatarShape,
        avatarColor: m.avatarColor,
      }));
    const people: MentionCandidate[] = room.members
      .filter((m) => m.memberType === "user" && m.userId && m.userId !== user.id)
      .map((m) => ({
        kind: "user",
        id: m.userId!,
        label: m.displayName,
        subtitle: m.email ?? undefined,
      }));
    return [...bots, ...people];
  }, [room.members, user.id]);

  const entityCandidates = useMemo<MentionCandidate[]>(() => {
    return (ontologySuggestQuery.data?.items ?? []).map((e) => ({
      kind: "entity",
      id: e.entityKey,
      label: e.entityKey,
      subtitle: e.title,
    }));
  }, [ontologySuggestQuery.data]);

  const visibleMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.bodyText.toLowerCase().includes(q) ||
        m.senderName.toLowerCase().includes(q) ||
        m.attachments.some((a) => a.fileName.toLowerCase().includes(q)),
    );
  }, [messages, searchQuery]);

  const firstUnreadId = useMemo(() => {
    if (initialLastReadSeq <= 0) return null;
    const found = visibleMessages.find(
      (m) => m.seq > initialLastReadSeq && m.senderUserId !== user.id,
    );
    return found?.id ?? null;
  }, [visibleMessages, initialLastReadSeq, user.id]);

  const getItemKey = useCallback(
    (index: number) => {
      const m = visibleMessages[index];
      // 낙관적 전송 -> 서버 확정 전환 시에도 키가 유지되어 DOM 언마운트·높이 오차를 막습니다.
      return m ? (m.clientMsgId ?? m.id) : index;
    },
    [visibleMessages],
  );

  const virtualizer = useVirtualizer({
    count: visibleMessages.length,
    getScrollElement: () => scrollRef.current,
    getItemKey,
    estimateSize: () => 84,
    overscan: 8,
  });

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    stuckToBottomRef.current = true;
    setShowScrollBottom(false);
  }, []);

  // 새 메시지 또는 봇 스트리밍 시 하단 고정 상태라면 자동 스크롤
  const lastMsgKey = visibleMessages[visibleMessages.length - 1]?.id ?? "";
  const streamTextLen = activeBotStreams.reduce((acc, s) => acc + s.text.length, 0);

  useEffect(() => {
    if (stuckToBottomRef.current) {
      requestAnimationFrame(() => scrollToBottom("auto"));
    }
  }, [lastMsgKey, streamTextLen, room.id, scrollToBottom]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isNearBottom = distanceFromBottom < 120;
    stuckToBottomRef.current = isNearBottom;
    setShowScrollBottom(!isNearBottom && visibleMessages.length > 8);
  }, [visibleMessages.length]);

  const handleLoadOlder = useCallback(async () => {
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    const prevTop = el?.scrollTop ?? 0;
    await onLoadMoreBefore();
    requestAnimationFrame(() => {
      if (scrollRef.current) {
        const delta = scrollRef.current.scrollHeight - prevHeight;
        scrollRef.current.scrollTop = prevTop + delta;
      }
    });
  }, [onLoadMoreBefore]);

  // 파일 업로드 (react-dropzone + 클립보드 붙여넣기 공용)
  const enqueueFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      for (const file of files) {
        if (file.size > 15 * 1024 * 1024) {
          toast.show({
            title: "파일 크기 초과",
            description: `'${file.name}'은(는) 최대 15MB까지 첨부할 수 있습니다.`,
            color: "warning",
          });
          continue;
        }
        const localId = crypto.randomUUID();
        const previewUrl = file.type.startsWith("image/") ? URL.createObjectURL(file) : null;
        setStagedUploads((prev) => [
          ...prev,
          {
            localId,
            fileName: file.name,
            mimeType: file.type || "application/octet-stream",
            sizeBytes: file.size,
            previewUrl,
            status: "uploading",
          },
        ]);

        try {
          const [contentBase64, dims] = await Promise.all([
            fileToBase64(file),
            readImageDimensions(file),
          ]);
          const uploaded = await denApi.messaging.uploadAttachment(room.id, {
            fileName: file.name,
            mimeType: file.type || "application/octet-stream",
            contentBase64,
            width: dims?.width ?? null,
            height: dims?.height ?? null,
          });
          setStagedUploads((prev) =>
            prev.map((item) =>
              item.localId === localId ? { ...item, status: "ready", uploaded } : item,
            ),
          );
        } catch (err) {
          setStagedUploads((prev) =>
            prev.map((item) =>
              item.localId === localId
                ? {
                    ...item,
                    status: "error",
                    error: err instanceof Error ? err.message : "업로드 실패",
                  }
                : item,
            ),
          );
        }
      }
    },
    [room.id, toast],
  );

  const removeStagedUpload = useCallback((localId: string) => {
    setStagedUploads((prev) => {
      const target = prev.find((i) => i.localId === localId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.localId !== localId);
    });
  }, []);

  const { getRootProps, getInputProps, isDragActive, open: openFilePicker } = useDropzone({
    noClick: true,
    noKeyboard: true,
    onDrop: (accepted) => {
      void enqueueFiles(accepted);
    },
  });

  const pinMutation = useMutation({
    mutationFn: () => denApi.messaging.updateRoom(room.id, { pinned: !room.pinned }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRooms });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRoom(room.id) });
    },
  });

  const muteMutation = useMutation({
    mutationFn: () => denApi.messaging.updateRoom(room.id, { muted: !room.muted }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRooms });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRoom(room.id) });
    },
  });

  const resetContextMutation = useMutation({
    mutationFn: () => denApi.messaging.resetContext(room.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingMessages(room.id) });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRoom(room.id) });
      toast.show({
        title: "봇 문맥을 초기화했습니다.",
        description: "이전 화면 기록은 남고, 다음 질문부터 새 문맥으로 답합니다.",
        color: "neutral",
      });
    },
  });

  const readyUploads = stagedUploads.filter((u) => u.status === "ready" && u.uploaded);
  const uploadingCount = stagedUploads.filter((u) => u.status === "uploading").length;
  const canSend = (!composerEmpty || readyUploads.length > 0) && uploadingCount === 0;

  const handleSubmitPayload = useCallback(
    async (payload: {
      bodyText: string;
      bodyDoc: Record<string, unknown>;
      mentions: ChatMention[];
    }) => {
      if (uploadingCount > 0) return;
      const ready = stagedUploads
        .filter((u) => u.status === "ready" && u.uploaded)
        .map((u) => u.uploaded!);
      if (!payload.bodyText.trim() && ready.length === 0) return;

      const currentReply = replyTo;
      composerRef.current?.clear();
      setReplyTo(null);
      setStagedUploads((prev) => {
        for (const item of prev) {
          if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
        }
        return [];
      });
      stuckToBottomRef.current = true;

      await onSendMessage({
        bodyText: payload.bodyText,
        bodyDoc: payload.bodyText.trim() ? payload.bodyDoc : null,
        mentions: payload.mentions,
        attachmentIds: ready.map((a) => a.id),
        attachmentsPreview: ready,
        replyTo: currentReply,
      });
    },
    [uploadingCount, stagedUploads, replyTo, onSendMessage],
  );

  const hasBot = room.kind === "bot_dm" || room.botCount > 0;

  const handleOpenSchedules = useCallback(() => {
    if (!inspectorOpen) {
      onToggleInspector();
    }
    toast.show({
      title: "봇 예약 일정",
      description: "우측 정보 패널에서 일정을 관리하거나 채팅으로 자연어 예약 요청을 보낼 수 있습니다.",
      color: "neutral",
    });
  }, [inspectorOpen, onToggleInspector, toast]);
  const headerSubtitle = useMemo(() => {
    if (typingUsers.length > 0) {
      const names = typingUsers.map((t) => t.displayName).join(", ");
      return `${names}님이 입력 중...`;
    }
    if (room.kind === "bot_dm") {
      return room.isDefaultPersonalBot ? "내 1:1 개인 비서 · 상시 대화방" : "조직 AI 봇 · 상시 대화방";
    }
    if (room.kind === "group") {
      return room.botCount > 0
        ? `참여자 ${room.memberCount}명 (봇 ${room.botCount}개 · @멘션 호출)`
        : `그룹 대화 · 참여자 ${room.memberCount}명`;
    }
    return "1:1 다이렉트 메시지";
  }, [typingUsers, room]);

  return (
    <section
      {...getRootProps({ className: "den-msg-conv-pane" })}
      aria-label={`${room.title} 대화`}
    >
      <input {...getInputProps()} />

      {isDragActive ? (
        <div className="den-msg-drop-overlay" aria-hidden="true">
          <div className="coop-dropzone-bezel" data-dragging="">
            <div className="coop-dropzone-inner">
              <span className="coop-dropzone-icon">
                <Icon name="upload" variant="duotone" size={26} />
              </span>
              <div className="coop-dropzone-copy">
                <strong className="coop-dropzone-title">파일을 놓아 바로 첨부하세요</strong>
                <span className="coop-dropzone-desc">
                  이미지 · 오디오 · PDF · 문서 파일 (최대 15MB)
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* 상단 대화방 헤더 (데스크탑 풀블리드 + 모바일 뒤로가기 통합) */}
      <header className="den-msg-conv-head">
        <div className="den-msg-conv-head-left">
          <Button
            variant="plain"
            size="s"
            className="den-header-icon-btn den-mobile-only"
            aria-label="대화방 목록으로 돌아가기"
            onClick={onBackMobile}
          >
            <Icon name="chevron-left" size={20} />
          </Button>

          {room.kind === "bot_dm" ? (
            <BotAvatar
              shape={room.avatarShape ?? "cat"}
              color={room.avatarColor ?? "emerald"}
              avatarUrl={room.avatarUrl}
              size="s"
            />
          ) : room.kind === "group" ? (
            <span className="den-msg-group-badge den-msg-group-badge-s" aria-hidden="true">
              <Icon name="users" variant="duotone" size={16} />
            </span>
          ) : (
            <Avatar
              src={avatarPresetDataUri({
                style: avatarStyle,
                seed: room.peerUserId ?? room.title,
              })}
              name={room.title}
              size="s"
              color="brand"
            />
          )}

          <div className="den-msg-conv-title-wrap">
            <div className="den-msg-conv-title-row">
              <h2 className="den-msg-conv-title">{room.title}</h2>
              {socketStatus === "reconnecting" ? (
                <Badge color="warning" variant="outlined" size="xs">
                  재연결 중
                </Badge>
              ) : null}
            </div>
            <span className="den-msg-conv-sub" data-typing={typingUsers.length > 0 ? "" : undefined}>
              {headerSubtitle}
            </span>
          </div>
        </div>

        <div className="den-msg-conv-head-right">
          <Tooltip content="대화 내 검색">
            <Button
              variant="plain"
              size="s"
              className="den-header-icon-btn"
              aria-label="대화 내 검색"
              aria-pressed={searchOpen}
              onClick={() => {
                setSearchOpen((v) => !v);
                if (searchOpen) setSearchQuery("");
              }}
            >
              <Icon name="search" size={17} />
            </Button>
          </Tooltip>

          {hasBot ? (
            <Tooltip content="봇 문맥 초기화 (이력은 유지)">
              <Button
                variant="plain"
                size="s"
                className="den-header-icon-btn den-desktop-only"
                aria-label="봇 문맥 초기화"
                loading={resetContextMutation.isPending}
                onClick={() => resetContextMutation.mutate()}
              >
                <Icon name="refresh" size={17} />
              </Button>
            </Tooltip>
          ) : null}

          <Tooltip content={room.pinned ? "상단 고정 해제" : "목록 상단 고정"}>
            <Button
              variant="plain"
              size="s"
              className="den-header-icon-btn den-desktop-only"
              aria-label={room.pinned ? "상단 고정 해제" : "목록 상단 고정"}
              onClick={() => pinMutation.mutate()}
            >
              <Icon name="pin" variant={room.pinned ? "duotone" : "linear"} size={17} />
            </Button>
          </Tooltip>

          <Tooltip content={room.muted ? "알림 켜기" : "알림 끄기"}>
            <Button
              variant="plain"
              size="s"
              className="den-header-icon-btn den-desktop-only"
              aria-label={room.muted ? "알림 켜기" : "알림 끄기"}
              onClick={() => muteMutation.mutate()}
            >
              <Icon name={room.muted ? "bell-off" : "bell"} size={17} />
            </Button>
          </Tooltip>

          <Tooltip content={inspectorOpen ? "정보 패널 닫기" : "참여자 · 파일 · 일정 보기"}>
            <Button
              variant={inspectorOpen ? "filled" : "plain"}
              size="s"
              className="den-header-icon-btn"
              aria-label="참여자·파일·일정 패널"
              aria-pressed={inspectorOpen}
              onClick={onToggleInspector}
            >
              <Icon name="info" variant={inspectorOpen ? "duotone" : "linear"} size={17} />
            </Button>
          </Tooltip>
        </div>
      </header>

      {searchOpen ? (
        <div className="den-msg-search-strip">
          <TextField
            variant="filled"
            size="s"
            placeholder="이 대화방의 메시지 · 파일명 검색..."
            start={<Icon name="search" size={14} />}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <Button
            variant="plain"
            size="xs"
            onClick={() => {
              setSearchQuery("");
              setSearchOpen(false);
            }}
          >
            닫기
          </Button>
        </div>
      ) : null}

      {/* 가상 스크롤 타임라인 */}
      <div
        ref={scrollRef}
        className="den-msg-timeline"
        onScroll={handleScroll}
        role="log"
        aria-live="polite"
      >
        <div className="den-msg-timeline-inner">
          {hasMoreBefore && !searchQuery.trim() ? (
            <div className="den-msg-load-more">
              <Button
                variant="outlined"
                size="xs"
                loading={loadingMoreBefore}
                onClick={() => void handleLoadOlder()}
              >
                이전 메시지 더 보기
              </Button>
            </div>
          ) : null}

          {loadingMessages ? (
            <div className="den-inbox-center-state">
              <Spinner size="s" label="메시지 불러오는 중" />
            </div>
          ) : visibleMessages.length === 0 ? (
            <div className="den-inbox-center-state">
              <DenEmptyState
                size="s"
                kind={searchQuery.trim() ? "search" : "empty"}
                title={
                  searchQuery.trim()
                    ? "일치하는 메시지가 없습니다"
                    : room.kind === "bot_dm"
                      ? `${room.title}와 대화를 시작해 보세요`
                      : "아직 주고받은 메시지가 없습니다"
                }
                description={
                  room.kind === "bot_dm"
                    ? "회사 온톨로지 질문, 문서 요약, 또는 '매일 오전 9시에 브리핑해 줘' 같은 자율 일정 예약까지 모두 가능합니다."
                    : room.kind === "group" && room.botCount > 0
                      ? "팀원들과 대화하다가 @봇이름을 멘션하면 봇이 바로 참여합니다."
                      : "아래 입력창에 첫 메시지를 남기거나 파일을 끌어다 놓아 보세요."
                }
              />
            </div>
          ) : (
            <div
              style={{
                height: `${virtualizer.getTotalSize()}px`,
                width: "100%",
                position: "relative",
              }}
            >
              {virtualizer.getVirtualItems().map((virtualRow) => {
                const msg = visibleMessages[virtualRow.index]!;
                const prev = virtualRow.index > 0 ? visibleMessages[virtualRow.index - 1] : undefined;
                const dateDividerLabel =
                  !prev || !isSameCalendarDay(prev.createdAt, msg.createdAt)
                    ? formatKoreanDateHeader(msg.createdAt)
                    : null;
                const grouped = !dateDividerLabel && canGroupMessages(prev, msg);

                return (
                  <div
                    key={virtualRow.key}
                    data-index={virtualRow.index}
                    ref={virtualizer.measureElement}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    <MessageItemRow
                      message={msg}
                      currentUserId={user.id}
                      grouped={grouped}
                      dateDividerLabel={dateDividerLabel}
                      showUnreadDivider={msg.id === firstUnreadId}
                      optimistic={optimisticIds.has(msg.id)}
                      touchActionsOpen={activeTouchMsgId === msg.id}
                      onToggleTouchActions={() =>
                        setActiveTouchMsgId((prev) => (prev === msg.id ? null : msg.id))
                      }
                      approvalBusyId={approvalBusyId}
                      onReply={(target) => {
                        setActiveTouchMsgId(null);
                        setReplyTo(target);
                        composerRef.current?.focus();
                      }}
                      onToggleReaction={(id, emoji) => {
                        setActiveTouchMsgId(null);
                        onToggleReaction(id, emoji);
                      }}
                      onDelete={(id) => {
                        setActiveTouchMsgId(null);
                        onDeleteMessage(id);
                      }}
                      onDecideApproval={onDecideApproval}
                      onPreviewImage={onPreviewImage}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* 실시간 봇 스트리밍 말풍선 */}
          {activeBotStreams.map((stream) => (
            <div key={stream.runId} className="den-msg-item den-msg-item-streaming" data-bot="">
              <div className="den-msg-gutter">
                <BotAvatar
                  shape={room.avatarShape ?? "cat"}
                  color={room.avatarColor ?? "emerald"}
                  avatarUrl={room.avatarUrl}
                  size="s"
                />
              </div>
              <div className="den-msg-content">
                <div className="den-msg-meta-row">
                  <span className="den-msg-sender">{stream.botName}</span>
                  <Badge color="brand" variant="filled" size="xs">
                    응답 생성 중...
                  </Badge>
                </div>
                {stream.toolCalls.length > 0 ? (
                  <div className="den-msg-live-tools">
                    {stream.toolCalls.map((tc) => (
                      <span key={tc.callId} className="den-msg-live-tool-chip">
                        <Icon name="sparkles" size={12} />
                        <span className="den-mono">{tc.toolName}</span>
                      </span>
                    ))}
                  </div>
                ) : null}
                {stream.text ? (
                  <div className="den-msg-prose">
                    <ChatMarkdown content={stream.text} />
                  </div>
                ) : (
                  <div className="den-msg-thinking-dots" aria-label="생각 중">
                    <span />
                    <span />
                    <span />
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        {showScrollBottom ? (
          <button
            type="button"
            className="den-msg-jump-bottom"
            onClick={() => scrollToBottom("smooth")}
          >
            <Icon name="chevron-down" size={14} />
            <span>최신 메시지로</span>
          </button>
        ) : null}
      </div>

      {/* 하단 컴포저 (답장 배너 · 첨부 큐 · Tiptap 3 입력창 · 동작 막대) */}
      <div className="den-msg-composer-wrap">
        <div className="den-msg-composer-box">
          {replyTo ? (
            <div className="den-msg-reply-banner">
              <div className="den-msg-reply-banner-text">
                <Icon name="reply" size={13} />
                <strong>{replyTo.senderName}님에게 답장</strong>
                <span>{replyTo.bodyText || "첨부 파일"}</span>
              </div>
              <button
                type="button"
                className="den-attach-chip-remove"
                aria-label="답장 취소"
                onClick={() => setReplyTo(null)}
              >
                <Icon name="close" size={13} />
              </button>
            </div>
          ) : null}

          <AttachmentUploadQueue
            items={stagedUploads}
            onRemove={removeStagedUpload}
            onAddMore={openFilePicker}
          />

          <DenChatComposerEditor
            ref={composerRef}
            showToolbar={showFormatBar}
            mentionCandidates={mentionCandidates}
            entityCandidates={entityCandidates}
            placeholder={
              room.kind === "bot_dm"
                ? `${room.title}에게 질문하거나 /명령어로 서식·일정을 입력해 보세요...`
                : room.kind === "dm"
                  ? `${room.title}에게 메시지 보내기... (/명령어)`
                  : room.botCount > 0
                    ? `${room.title}에 메시지 보내기... (@멘션 · /명령어)`
                    : `${room.title}에 메시지 보내기... (/명령어)`
            }
            onSubmit={(payload) => void handleSubmitPayload(payload)}
            onPasteFiles={(files) => void enqueueFiles(files)}
            onTypingChange={onTypingChange}
            onEmptyChange={setComposerEmpty}
            onAttachFile={openFilePicker}
            onOpenSchedules={hasBot ? handleOpenSchedules : undefined}
            onResetContext={hasBot ? () => resetContextMutation.mutate() : undefined}
          />

          <div className="den-msg-composer-bar">
            <div className="den-msg-composer-left">
              <Tooltip content="파일 · 이미지 첨부">
                <button
                  type="button"
                  className="den-composer-icon-btn"
                  aria-label="파일 첨부"
                  onClick={openFilePicker}
                >
                  <Icon name="paperclip" size={17} />
                </button>
              </Tooltip>
              <Tooltip content={showFormatBar ? "서식 도구 숨기기" : "서식 도구 보기"}>
                <button
                  type="button"
                  className="den-composer-icon-btn"
                  data-active={showFormatBar ? "" : undefined}
                  aria-label="텍스트 서식 도구"
                  onClick={() => setShowFormatBar((v) => !v)}
                >
                  <span style={{ fontSize: "12px", fontWeight: 700 }}>Aa</span>
                </button>
              </Tooltip>
              {mentionCandidates.length > 0 ? (
                <Tooltip content="팀원 · 봇 멘션 (@)">
                  <button
                    type="button"
                    className="den-composer-icon-btn"
                    aria-label="멘션 삽입"
                    onClick={() => composerRef.current?.insertTrigger("@")}
                  >
                    <Icon name="mention" size={17} />
                  </button>
                </Tooltip>
              ) : null}
              <Tooltip content="슬래시 명령어 · 서식 · 지식 참조 (/)">
                <button
                  type="button"
                  className="den-composer-icon-btn"
                  aria-label="슬래시 명령어"
                  onClick={() => composerRef.current?.insertTrigger("/")}
                >
                  <Icon name="slash" size={17} />
                </button>
              </Tooltip>
            </div>

            <div className="den-msg-composer-right">
              <span className="den-msg-composer-hint den-desktop-only">
                Enter 전송 · / 명령어 · Shift+Enter 줄바꿈
              </span>
              <Button
                variant="accent"
                color="brand"
                size="s"
                className="den-msg-send-btn"
                aria-label="메시지 전송"
                disabled={!canSend}
                onClick={() => composerRef.current?.submit()}
              >
                <Icon name="send" size={16} />
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
