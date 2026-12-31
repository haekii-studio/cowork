import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useDropzone } from "react-dropzone";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useQuery } from "@tanstack/react-query";
import { Button, Spinner, Tooltip, useToast } from "@haekii-studio/ui-react";
import { ChatMarkdown } from "@/shared/ui/markdown/chat-markdown";
// 코드 분할 보존: initLocalProvidersBridge가 초기 index 번들에 묶이므로 ComposerModelPicker만 직접 import합니다.
import { ComposerModelPicker } from "@/features/local-providers/composer-model-picker";
import type {
  ComposerModelSelection,
  FailedLocalSyncItem,
  LocalTurnStreamState,
} from "@/features/local-providers";
import { isLocalProvidersUiEnabled } from "@/shared/platform/runtime";
import {
  useSavedBookmarks,
  useToggleMessageBookmark,
} from "@/features/workspace";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import type {
  AssistantToolCallRecord,
  AvatarArtStyle,
  ChatAttachmentView,
  ChatMention,
  ChatMessageView,
  ChatRoomDetailView,
  UserView,
} from "@/shared/api/types";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { UserAvatar } from "@/shared/ui/user-avatar";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { generateUuid } from "@/shared/lib/random-uuid";
import { Icon } from "@/shared/ui/icon";
import {
  AttachmentUploadQueue,
  type OnPreviewImage,
  type StagedUploadItem,
} from "@/shared/ui/rich-editor/attachment-components";
import {
  CoworkChatComposerEditor,
  type DenChatComposerHandle,
  type MentionCandidate,
} from "@/shared/ui/rich-editor/cowork-chat-composer-editor";
import { fileToBase64, readImageDimensions } from "@/shared/ui/rich-editor/file-utils";
import { MessageItemRow } from "./message-item-row";
import { resolveRoomPref } from "./room-prefs-adapter";
import type { MessagingSocketStatus } from "./use-messaging-socket";

export interface LiveBotStreamState {
  runId: string;
  botId: string;
  botName: string;
  avatarShape?: string | null;
  avatarColor?: string | null;
  avatarStyle?: AvatarArtStyle | string | null;
  avatarUrl?: string | null;
  avatarDominantColor?: string | null;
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
  participantsOpen: boolean;
  searchOpen: boolean;
  initialLastReadSeq: number;
  onBackMobile: () => void;
  onToggleParticipants: () => void;
  onToggleSearch: () => void;
  onOpenSettings: () => void;
  onOpenThread: (message: ChatMessageView) => void;
  onOpenArtifact: (message: ChatMessageView) => void;
  onOpenSchedules: () => void;
  onResetContext: () => void;
  onLoadMoreBefore: () => Promise<void>;
  onSendMessage: (payload: {
    bodyText: string;
    bodyDoc: Record<string, unknown> | null;
    mentions: ChatMention[];
    attachmentIds: string[];
    attachmentsPreview: ChatAttachmentView[];
    replyTo: ChatMessageView | null;
  }) => Promise<void>;
  onEditMessage: (messageId: string, bodyText: string) => Promise<ChatMessageView>;
  onDeleteMessage: (messageId: string) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  pendingReactionKeys?: ReadonlySet<string>;
  onDecideApproval: (approvalId: string, decision: "approve" | "reject") => void;
  approvalBusyId: string | null;
  onTypingChange: (isTyping: boolean) => void;
  onPreviewImage: OnPreviewImage;
  modelSelection?: ComposerModelSelection;
  onChangeModelSelection?: (next: ComposerModelSelection) => void;
  localStream?: LocalTurnStreamState | null;
  failedLocalSyncs?: ReadonlyArray<FailedLocalSyncItem>;
  onCancelLocalTurn?: (runId: string) => void;
  onRespondLocalApproval?: (
    runId: string,
    requestId: string,
    decision: "approve" | "approve_session" | "reject",
  ) => void;
  onRetryLocalSync?: (item: FailedLocalSyncItem) => void;
}

function formatKoreanDateHeader(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const md = new Intl.DateTimeFormat("ko-KR", {
    month: "long",
    day: "numeric",
  }).format(date);
  return isToday ? `오늘 · ${md}` : md;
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
  participantsOpen,
  searchOpen,
  initialLastReadSeq,
  onBackMobile,
  onToggleParticipants,
  onToggleSearch,
  onOpenSettings,
  onOpenThread,
  onOpenArtifact,
  onOpenSchedules,
  onResetContext,
  onLoadMoreBefore,
  onSendMessage,
  onEditMessage,
  onDeleteMessage,
  onToggleReaction,
  pendingReactionKeys,
  onDecideApproval,
  approvalBusyId,
  onTypingChange,
  onPreviewImage,
  modelSelection,
  onChangeModelSelection,
  localStream,
  failedLocalSyncs,
  onCancelLocalTurn,
  onRespondLocalApproval,
  onRetryLocalSync,
}: RoomConversationPaneProps) {
  const toast = useToast();
  const pref = resolveRoomPref(room);
  const bookmarks = useSavedBookmarks();
  const toggleBookmark = useToggleMessageBookmark();

  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<DenChatComposerHandle>(null);
  const stuckToBottomRef = useRef(true);

  const [composerEmpty, setComposerEmpty] = useState(true);
  const [showFormatBar, setShowFormatBar] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessageView | null>(null);
  const [stagedUploads, setStagedUploads] = useState<StagedUploadItem[]>([]);
  const stagedUploadsRef = useRef<StagedUploadItem[]>(stagedUploads);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [activeTouchMsgId, setActiveTouchMsgId] = useState<string | null>(null);

  useEffect(() => {
    stagedUploadsRef.current = stagedUploads;
  }, [stagedUploads]);

  useEffect(() => {
    return () => {
      for (const item of stagedUploadsRef.current) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  const roomBookmarks = useMemo(
    () => bookmarks.filter((b) => b.roomId === room.id),
    [bookmarks, room.id],
  );
  const bookmarkedIdSet = useMemo(
    () => new Set(roomBookmarks.map((b) => b.messageId)),
    [roomBookmarks],
  );

  // 답글 집계 (스레드 요약 행 표시)
  const replyStatsByRootId = useMemo(() => {
    const map = new Map<
      string,
      {
        count: number;
        lastAt: string;
        participants: Array<{
          name: string;
          seed: string;
          isBot: boolean;
          avatarShape?: string | null;
          avatarColor?: string | null;
          avatarStyle?: AvatarArtStyle | string | null;
          avatarUrl?: string | null;
          avatarDominantColor?: string | null;
        }>;
      }
    >();
    for (const m of messages) {
      if (!m.replyTo || m.deleted) continue;
      const rootId = m.replyTo.id;
      const entry = map.get(rootId) ?? { count: 0, lastAt: m.createdAt, participants: [] };
      entry.count += 1;
      entry.lastAt = m.createdAt;
      const seed = m.senderUserId ?? m.senderBotId ?? m.senderName;
      if (!entry.participants.some((p) => p.seed === seed)) {
        entry.participants.push({
          name: m.senderName,
          seed,
          isBot: m.senderType === "bot",
          avatarShape: m.senderAvatarShape,
          avatarColor: m.senderAvatarColor,
          avatarStyle: m.senderAvatarStyle,
          avatarUrl: m.senderAvatarUrl,
          avatarDominantColor: m.senderAvatarDominantColor,
        });
      }
      map.set(rootId, entry);
    }
    return map;
  }, [messages]);

  const ontologySuggestQuery = useQuery({
    queryKey: coworkQueryKeys.ontologyList({ size: 40 }),
    queryFn: () => coworkApi.ontology.list({ size: 40 }),
    staleTime: 60_000,
  });

  const mentionCandidates = useMemo<MentionCandidate[]>(() => {
    const bots: MentionCandidate[] = room.members
      .filter((m) => m.memberType === "bot" && m.botId)
      .map((m) => ({
        kind: "bot",
        id: m.botId!,
        label: m.displayName,
        subtitle: m.botHandle ? `${m.botHandle} · 에이전트` : "에이전트",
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

  const firstUnreadId = useMemo(() => {
    if (initialLastReadSeq <= 0) return null;
    const found = messages.find(
      (m) => m.seq > initialLastReadSeq && m.senderUserId !== user.id,
    );
    return found?.id ?? null;
  }, [messages, initialLastReadSeq, user.id]);

  const getItemKey = useCallback(
    (index: number) => {
      const m = messages[index];
      return m ? (m.clientMsgId ?? m.id) : index;
    },
    [messages],
  );

  const virtualizer = useVirtualizer({
    count: messages.length,
    getScrollElement: () => scrollRef.current,
    getItemKey,
    estimateSize: () => 84,
    overscan: 8,
  });

  const programmaticScrollRef = useRef(false);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const el = scrollRef.current;
    if (!el) return;
    programmaticScrollRef.current = true;
    if (behavior === "smooth") {
      el.scrollTo({ top: el.scrollHeight, behavior });
    } else {
      el.scrollTop = el.scrollHeight;
    }
    stuckToBottomRef.current = true;
    setShowScrollBottom(false);
    requestAnimationFrame(() => {
      programmaticScrollRef.current = false;
    });
  }, []);

  const totalVirtualSize = virtualizer.getTotalSize();
  const activeStreamCount = activeBotStreams.length;
  const lastMsgKey = messages[messages.length - 1]?.id ?? "";
  const streamTextLen = activeBotStreams.reduce((acc, s) => acc + s.text.length, 0);

  useLayoutEffect(() => {
    if (stuckToBottomRef.current) {
      scrollToBottom("auto");
    }
  }, [lastMsgKey, streamTextLen, activeStreamCount, totalVirtualSize, room.id, scrollToBottom]);

  const handleScroll = useCallback(() => {
    if (programmaticScrollRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isNearBottom = distanceFromBottom < 120;
    stuckToBottomRef.current = isNearBottom;
    setShowScrollBottom(!isNearBottom && messages.length > 8);
  }, [messages.length]);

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

  const enqueueFiles = useCallback(
    async (files: File[]) => {
      for (const file of files) {
        if (file.size > 15 * 1024 * 1024) {
          toast.show({
            title: "파일 크기 초과",
            description: `'${file.name}'은(는) 최대 15MB까지 첨부할 수 있어요.`,
            color: "warning",
          });
          continue;
        }
        const localId = generateUuid();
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
          const uploaded = await coworkApi.messaging.uploadAttachment(room.id, {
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

  const mediaInputRef = useRef<HTMLInputElement>(null);

  const { getRootProps, getInputProps, isDragActive, open: openFilePicker } = useDropzone({
    noClick: true,
    noKeyboard: true,
    noPaste: true,
    useFsAccessApi: false,
    onDrop: (accepted) => {
      void enqueueFiles(accepted);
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

      try {
        await onSendMessage({
          bodyText: payload.bodyText,
          bodyDoc: payload.bodyText.trim() ? payload.bodyDoc : null,
          mentions: payload.mentions,
          attachmentIds: ready.map((a) => a.id),
          attachmentsPreview: ready,
          replyTo: currentReply,
        });
      } catch (err) {
        toast.show({
          title: "메시지를 보내지 못했어요.",
          description: err instanceof Error ? err.message : undefined,
          color: "danger",
        });
      }
    },
    [uploadingCount, stagedUploads, replyTo, onSendMessage, toast],
  );

  const handleToggleBookmark = useCallback(
    (msg: ChatMessageView) => {
      setActiveTouchMsgId(null);
      const currentlySaved = bookmarkedIdSet.has(msg.id);
      void toggleBookmark(msg.id, currentlySaved, {
        roomId: room.id,
        roomTitle: room.title,
        senderName: msg.senderName,
        bodyText: msg.bodyText,
      })
        .then((saved) => {
          toast.show({
            title: saved ? "메시지를 북마크에 저장했어요." : "북마크를 해제했어요.",
            color: "neutral",
          });
        })
        .catch(() => {
          // 롤백 및 오류 토스트는 bookmarks-adapter.ts에서 처리하며 중복 토스트를 방지합니다.
        });
    },
    [bookmarkedIdSet, room.id, room.title, toggleBookmark, toast],
  );

  const handleToggleTouchActions = useCallback((messageId: string) => {
    setActiveTouchMsgId((prevId) => (prevId === messageId ? null : messageId));
  }, []);

  const handleReplyMessage = useCallback((target: ChatMessageView) => {
    setActiveTouchMsgId(null);
    setReplyTo(target);
    composerRef.current?.focus();
  }, []);

  const handleOpenThreadMessage = useCallback(
    (target: ChatMessageView) => {
      setActiveTouchMsgId(null);
      onOpenThread(target);
    },
    [onOpenThread],
  );

  const handleToggleReactionMessage = useCallback(
    (id: string, emoji: string) => {
      setActiveTouchMsgId(null);
      onToggleReaction(id, emoji);
    },
    [onToggleReaction],
  );

  const handleDeleteMessageRow = useCallback(
    (id: string) => {
      setActiveTouchMsgId(null);
      onDeleteMessage(id);
    },
    [onDeleteMessage],
  );

  const hasBot = room.kind === "bot_dm" || room.botCount > 0;
  const roomType = pref.roomType ?? (room.kind === "group" ? "channel_public" : "group");

  const headerSubtitle = useMemo(() => {
    if (typingUsers.length > 0) {
      return `${typingUsers.map((t) => t.displayName).join(", ")}님이 입력 중...`;
    }
    if (room.kind === "bot_dm") {
      return room.description || "워크스페이스 에이전트";
    }
    if (room.kind === "group") {
      return room.description || `참여자 ${room.memberCount}명`;
    }
    return "1:1 대화";
  }, [typingUsers, room]);

  return (
    <section
      {...getRootProps({
        className: "cowork-ws-split-primary relative flex-1 min-w-0 h-full flex flex-col bg-surface",
      })}
      aria-label={`${room.title} 대화`}
    >
      <input {...getInputProps()} />
      <input
        ref={mediaInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="cowork-sr-only"
        aria-label="사진 및 동영상 선택"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (picked.length > 0) {
            void enqueueFiles(picked);
          }
        }}
      />

      {isDragActive ? (
        <div
          className="absolute inset-0 z-30 bg-surface/85 backdrop-blur-sm flex items-center justify-center p-8"
          aria-hidden="true"
        >
          <div className="rounded-[16px] border border-brand/25 bg-surface-raised px-10 py-8 text-center flex flex-col items-center gap-2">
            <Icon name="upload" variant="duotone" size={28} className="text-normal" />
            <strong className="text-[15px] font-semibold text-normal">
              파일을 놓아 바로 첨부하세요
            </strong>
            <span className="text-[12.5px] text-quiet">
              이미지 · PDF · 문서 파일 (최대 15MB)
            </span>
          </div>
        </div>
      ) : null}

      {/* 모바일 플로팅 유리 헤더 */}
      <header className="cowork-mobile-bar">
        <div className="cowork-mobile-bar-left">
          <button
            type="button"
            className="cowork-liquid-glass-btn"
            aria-label="대화 목록으로 돌아가기"
            onClick={onBackMobile}
          >
            <Icon name="arrow-left" size={17} />
          </button>
        </div>

        <div className="absolute left-1/2 -translate-x-1/2 flex flex-col items-center min-w-0 max-w-[168px] pointer-events-none">
          <span className="text-[14.5px] font-semibold tracking-[-0.02em] text-normal truncate">
            {room.kind === "group" && roomType !== "group" ? `# ${room.title}` : room.title}
          </span>
          <span className="text-[11px] text-quiet truncate">{headerSubtitle}</span>
        </div>

        <div className="cowork-mobile-bar-right">
          <button
            type="button"
            className="cowork-liquid-glass-btn"
            aria-label="대화 설정"
            onClick={onOpenSettings}
          >
            <Icon name="settings" size={16} />
          </button>
          <button
            type="button"
            className="cowork-liquid-glass-btn"
            aria-label="참여자 목록 열기"
            onClick={onToggleParticipants}
          >
            <Icon name="users" size={16} />
          </button>
        </div>
      </header>

      {/* 데스크톱 56px 헤더 */}
      <header className="hidden md:flex h-14 px-6 border-b border-surface items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {room.kind === "bot_dm" ? (
            <BotAvatar
              shape={room.avatarShape}
              color={room.avatarColor}
              avatarStyle={room.avatarStyle}
              avatarUrl={room.avatarUrl}
              dominantColor={room.avatarDominantColor}
              size="xs"
              className="!w-7 !h-7 !rounded-[8px]"
            />
          ) : room.kind === "group" ? (
            <span className="text-normal inline-flex shrink-0">
              <Icon
                name={
                  roomType === "channel_private"
                    ? "lock"
                    : roomType === "group"
                      ? "users"
                      : "hashtag"
                }
                variant="duotone"
                size={18}
              />
            </span>
          ) : (
            <UserAvatar
              seed={room.peerUserId ?? room.title}
              member={room.avatarShape}
              avatarStyle={room.avatarStyle}
              bgColor={room.avatarColor}
              avatarUrl={room.avatarUrl}
              dominantColor={room.avatarDominantColor}
              size={28}
            />
          )}

          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-[15.5px] font-semibold tracking-[-0.02em] text-normal m-0 truncate">
              {room.title}
            </h1>
            {room.kind === "bot_dm" ? (
              <span className="cowork-ai-tag" aria-label="에이전트">
                AI
              </span>
            ) : null}
            {socketStatus === "reconnecting" ? (
              <span className="px-1.5 py-[1px] rounded-[4px] bg-warning-quiet text-warning-on-quiet text-[10.5px] font-medium shrink-0">
                재연결 중
              </span>
            ) : null}
            <span className="text-[12.5px] text-quiet truncate hidden lg:inline">
              {headerSubtitle}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Tooltip content="대화 검색 · 고정 · 파일">
            <Button
              variant="plain"
              size="m"
              className={searchOpen ? "bg-neutral-quiet text-normal" : "text-quiet hover:text-normal"}
              aria-label="대화 검색 및 고정"
              aria-pressed={searchOpen}
              onClick={onToggleSearch}
            >
              <Icon name="search" variant={searchOpen ? "duotone" : "linear"} size={17} />
            </Button>
          </Tooltip>

          {hasBot ? (
            <Tooltip content="문맥 초기화">
              <Button
                variant="plain"
                size="m"
                className="text-quiet hover:text-normal"
                aria-label="문맥 초기화"
                onClick={onResetContext}
              >
                <Icon name="refresh" size={16} />
              </Button>
            </Tooltip>
          ) : null}

          <Tooltip content={participantsOpen ? "참여자 패널 닫기" : "참여자 보기"}>
            <Button
              variant="plain"
              size="m"
              className={participantsOpen ? "bg-neutral-quiet text-normal" : "text-quiet hover:text-normal"}
              aria-label="참여자 패널"
              aria-pressed={participantsOpen}
              onClick={onToggleParticipants}
            >
              <Icon name="users" variant={participantsOpen ? "duotone" : "linear"} size={17} />
            </Button>
          </Tooltip>

          <Tooltip content="대화 설정">
            <Button
              variant="plain"
              size="m"
              className="text-quiet hover:text-normal"
              aria-label="대화 설정"
              onClick={onOpenSettings}
            >
              <Icon name="settings" size={16} />
            </Button>
          </Tooltip>
        </div>
      </header>

      {/* 채널 북마크 바 (북마크가 있을 때만 얇게 표시) */}
      {roomBookmarks.length > 0 ? (
        <div className="hidden md:flex h-9 px-6 border-b border-surface/80 items-center gap-2 overflow-x-auto shrink-0 bg-surface-raised/60">
          {roomBookmarks.slice(0, 4).map((bm) => (
            <button
              key={bm.messageId}
              type="button"
              className="h-6 px-2.5 rounded-full bg-surface border border-surface hover:border-neutral-normal inline-flex items-center gap-1.5 text-[11.5px] text-normal shrink-0 max-w-[200px]"
              onClick={onToggleSearch}
            >
              <Icon name="bookmark" size={11} className="text-quiet shrink-0" />
              <span className="truncate">{bm.bodyText}</span>
            </button>
          ))}
        </div>
      ) : null}

      {/* 가상 스크롤 타임라인 (데스크톱 max-w-[720px] 중앙 정렬) */}
      <div
        ref={scrollRef}
        className="relative flex-1 min-h-0 overflow-y-auto pt-[68px] md:pt-4 pb-4 px-4 md:px-6"
        onScroll={handleScroll}
        role="log"
        aria-live="polite"
      >
        <div className="max-w-[720px] mx-auto w-full">
          {hasMoreBefore ? (
            <div className="flex justify-center mb-3">
              <Button
                variant="outlined"
                disabled={loadingMoreBefore}
                onClick={() => void handleLoadOlder()}
              >
                {loadingMoreBefore ? "불러오는 중..." : "이전 메시지 더 보기"}
              </Button>
            </div>
          ) : null}

          {loadingMessages ? (
            <div className="py-16 flex justify-center">
              <Spinner size="s" label="메시지 불러오는 중" />
            </div>
          ) : messages.length === 0 && activeBotStreams.length === 0 ? (
            <div className="py-16">
              <CoworkEmptyState
                size="s"
                kind="empty"
                title={
                  room.kind === "bot_dm"
                    ? `${room.title}와 대화를 시작해 보세요`
                    : "아직 주고받은 메시지가 없어요"
                }
                description={
                  room.kind === "bot_dm"
                    ? "워크스페이스 문서 질문, 요약, 예약 작업 요청을 편하게 남겨 보세요."
                    : room.kind === "group" && room.botCount > 0
                      ? "대화 중 @에이전트를 멘션하면 바로 참여해요."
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
                const msg = messages[virtualRow.index]!;
                const prev = virtualRow.index > 0 ? messages[virtualRow.index - 1] : undefined;
                const dateDividerLabel =
                  !prev || !isSameCalendarDay(prev.createdAt, msg.createdAt)
                    ? formatKoreanDateHeader(msg.createdAt)
                    : null;
                const grouped = !dateDividerLabel && canGroupMessages(prev, msg);
                const replyStats = replyStatsByRootId.get(msg.id);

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
                      bookmarked={bookmarkedIdSet.has(msg.id)}
                      replyCount={replyStats?.count ?? 0}
                      lastReplyAt={replyStats?.lastAt}
                      replyParticipants={replyStats?.participants}
                      touchActionsOpen={activeTouchMsgId === msg.id}
                      onToggleTouchActions={handleToggleTouchActions}
                      approvalBusyId={approvalBusyId}
                      pendingReactionKeys={pendingReactionKeys}
                      onReply={handleReplyMessage}
                      onOpenThread={handleOpenThreadMessage}
                      onToggleBookmark={handleToggleBookmark}
                      onOpenArtifact={onOpenArtifact}
                      onToggleReaction={handleToggleReactionMessage}
                      onEdit={onEditMessage}
                      onDelete={handleDeleteMessageRow}
                      onDecideApproval={onDecideApproval}
                      onPreviewImage={onPreviewImage}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* 실시간 에이전트 스트리밍 (통합 세로 타임라인 스텝퍼) */}
          {activeBotStreams.map((stream) => {
            const memberBot = room.members.find(
              (m) => m.memberType === "bot" && m.botId === stream.botId,
            );
            const streamAvatarShape =
              stream.avatarShape ?? memberBot?.avatarShape ?? room.avatarShape;
            const streamAvatarColor =
              stream.avatarColor ?? memberBot?.avatarColor ?? room.avatarColor;
            const streamAvatarStyle =
              stream.avatarStyle ?? memberBot?.avatarStyle ?? room.avatarStyle;
            const streamAvatarUrl =
              stream.avatarUrl ?? memberBot?.avatarUrl ?? room.avatarUrl ?? null;
            const streamAvatarDominantColor =
              stream.avatarDominantColor ??
              memberBot?.avatarDominantColor ??
              room.avatarDominantColor ??
              null;

            return (
            <div key={stream.runId} className="flex items-start gap-3 py-2 px-2 -mx-2 mt-1">
              <BotAvatar
                shape={streamAvatarShape}
                color={streamAvatarColor}
                avatarStyle={streamAvatarStyle}
                avatarUrl={streamAvatarUrl}
                dominantColor={streamAvatarDominantColor}
                size="s"
                mood="thinking"
                className="!w-8 !h-8 !rounded-[9px]"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 mb-1">
                  <span className="text-[14px] font-semibold text-normal">
                    {stream.botName}
                  </span>
                  <span className="cowork-ai-tag" aria-label="에이전트">
                    AI
                  </span>
                  <span className="text-[11.5px] text-quiet ml-1">
                    {stream.toolCalls.length > 0
                      ? `도구 ${stream.toolCalls.length}개 실행 중...`
                      : "생각하는 중..."}
                  </span>
                </div>

                {stream.toolCalls.length > 0 ? (
                  <div className="my-1.5 ml-2 pl-4 border-l border-surface flex flex-col gap-1.5 text-[12px]">
                    {stream.toolCalls.map((tc) => (
                      <div key={tc.callId} className="relative flex items-center gap-2">
                        <span
                          className="absolute -left-[20.5px] w-2 h-2 rounded-full border-2 border-[var(--hkui-sys-color-surface-default)]"
                          style={{
                            backgroundColor:
                              tc.status === "error"
                                ? "#DC2626"
                                : tc.status === "approval_required"
                                  ? "#D97706"
                                  : "#16A34A",
                          }}
                        />
                        <span className="font-mono text-normal">{tc.toolName}</span>
                      </div>
                    ))}
                  </div>
                ) : null}

                {stream.text ? (
                  <div className="cowork-msg-prose">
                    <ChatMarkdown content={stream.text} />
                  </div>
                ) : (
                  <div className="cowork-msg-thinking-dots" aria-label="응답 준비 중">
                    <span />
                    <span />
                    <span />
                  </div>
                )}

                {localStream && stream.runId === localStream.runId && localStream.pendingApproval ? (
                  <div className="mt-2 p-3 rounded-[10px] bg-surface-raised border border-surface flex flex-col gap-2 max-w-[520px]">
                    <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-normal">
                      <Icon name="shield" size={14} className="text-warning-on-quiet shrink-0" />
                      <span>{localStream.pendingApproval.title}</span>
                    </div>
                    <p className="text-[12px] text-quiet m-0">
                      {localStream.pendingApproval.summary}
                    </p>
                    {localStream.pendingApproval.inputPreview ? (
                      <pre className="m-0 p-2 rounded-[6px] bg-surface-lowered text-[11px] font-mono text-normal overflow-x-auto max-h-[120px]">
                        {localStream.pendingApproval.inputPreview}
                      </pre>
                    ) : null}
                    <div className="flex items-center gap-2 pt-1 flex-wrap">
                      <Button
                        variant="accent"
                        color="brand"
                        size="s"
                        onClick={() =>
                          onRespondLocalApproval?.(
                            localStream.pendingApproval!.runId,
                            localStream.pendingApproval!.requestId,
                            "approve",
                          )
                        }
                      >
                        허용
                      </Button>
                      {localStream.pendingApproval.allowSession ? (
                        <Button
                          variant="outlined"
                          size="s"
                          onClick={() =>
                            onRespondLocalApproval?.(
                              localStream.pendingApproval!.runId,
                              localStream.pendingApproval!.requestId,
                              "approve_session",
                            )
                          }
                        >
                          이번 대화 허용
                        </Button>
                      ) : null}
                      <Button
                        variant="outlined"
                        color="danger"
                        size="s"
                        onClick={() =>
                          onRespondLocalApproval?.(
                            localStream.pendingApproval!.runId,
                            localStream.pendingApproval!.requestId,
                            "reject",
                          )
                        }
                      >
                        거절
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
            );
          })}
        </div>

        {showScrollBottom ? (
          <button
            type="button"
            className="fixed md:sticky bottom-24 md:bottom-2 left-1/2 -translate-x-1/2 h-8 px-3.5 rounded-full cowork-liquid-glass-capsule text-[12px] font-medium text-normal inline-flex items-center gap-1 z-20"
            onClick={() => scrollToBottom("smooth")}
          >
            <Icon name="chevron-down" size={14} />
            <span>최신 메시지로</span>
          </button>
        ) : null}
      </div>

      {/* 하단 컴포저 (데스크톱 max-w-[720px] 중앙 정렬) */}
      <div className="cowork-msg-composer-wrap px-3 md:px-6 pb-4 md:pb-5 pt-2 shrink-0 bg-surface">
        {failedLocalSyncs && failedLocalSyncs.length > 0 ? (
          <div className="max-w-[720px] mx-auto w-full mb-2 flex flex-col gap-1.5">
            {failedLocalSyncs.map((item) => (
              <div
                key={item.runId}
                className="px-3 py-2 rounded-[10px] bg-warning-quiet border border-surface flex items-center justify-between gap-3 text-[12px]"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0 text-warning-on-quiet">
                  <Icon name="warning" size={14} className="shrink-0" />
                  <span className="truncate">
                    호스트 스레드 동기화 실패 ({item.providerLabel} · {item.modelId})
                  </span>
                </span>
                <Button
                  variant="outlined"
                  size="s"
                  className="shrink-0"
                  onClick={() => onRetryLocalSync?.(item)}
                >
                  다시 시도
                </Button>
              </div>
            ))}
          </div>
        ) : null}
        <div className="max-w-[720px] mx-auto w-full rounded-[14px] bg-surface-raised border border-surface focus-within:bg-surface focus-within:border-brand/45 focus-within:ring-2 focus-within:ring-brand/8 transition-all">
          {replyTo ? (
            <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-surface/80 text-[12px]">
              <div className="flex items-center gap-1.5 min-w-0">
                <Icon name="reply" size={13} className="text-quiet shrink-0" />
                <strong className="text-normal shrink-0">
                  {replyTo.senderName}님에게 답장
                </strong>
                <span className="text-quiet truncate">
                  {replyTo.bodyText || "첨부 파일"}
                </span>
              </div>
              <button
                type="button"
                className="text-quiet hover:text-normal"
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

          <div className="px-2 pt-1.5">
            <CoworkChatComposerEditor
              ref={composerRef}
              showToolbar={showFormatBar}
              mentionCandidates={mentionCandidates}
              entityCandidates={entityCandidates}
              placeholder={
                room.kind === "bot_dm"
                  ? `${room.title}에게 질문하거나 /명령어로 작업해 보세요`
                  : room.botCount > 0
                    ? `${room.title}에 메시지 입력 (@ 에이전트 · / 명령어)`
                    : `${room.title}에 메시지 입력 (/ 명령어)`
              }
              onSubmit={(payload) => void handleSubmitPayload(payload)}
              onPasteFiles={(files) => void enqueueFiles(files)}
              onTypingChange={onTypingChange}
              onEmptyChange={setComposerEmpty}
              onAttachFile={openFilePicker}
              onOpenSchedules={hasBot ? onOpenSchedules : undefined}
              onResetContext={hasBot ? onResetContext : undefined}
              hasBot={hasBot}
            />
          </div>

          <div className="flex items-center justify-between px-2.5 pb-2 pt-1">
            <div className="flex items-center gap-0.5">
              <Tooltip content="파일 · 이미지 첨부">
                <button
                  type="button"
                  className="w-10 h-10 md:w-8 md:h-8 rounded-[8px] md:rounded-[7px] hover:bg-surface-hover active:bg-surface-active text-quiet hover:text-normal inline-flex items-center justify-center"
                  aria-label="파일 첨부"
                  onClick={openFilePicker}
                >
                  <Icon name="paperclip" size={18} className="md:w-4 md:h-4" />
                </button>
              </Tooltip>
              <button
                type="button"
                className="md:hidden w-10 h-10 rounded-[8px] hover:bg-surface-hover active:bg-surface-active text-quiet hover:text-normal inline-flex items-center justify-center"
                aria-label="사진 · 동영상 첨부"
                onClick={() => mediaInputRef.current?.click()}
              >
                <Icon name="image" size={18} />
              </button>
              <Tooltip content={showFormatBar ? "서식 도구 숨기기" : "서식 도구 보기"}>
                <button
                  type="button"
                  className={`w-10 h-10 md:w-8 md:h-8 rounded-[8px] md:rounded-[7px] text-[13.5px] md:text-[12px] font-semibold inline-flex items-center justify-center ${
                    showFormatBar
                      ? "bg-neutral-quiet text-normal"
                      : "text-quiet hover:bg-surface-hover active:bg-surface-active hover:text-normal"
                  }`}
                  aria-label="텍스트 서식 도구"
                  onClick={() => setShowFormatBar((v) => !v)}
                >
                  Aa
                </button>
              </Tooltip>
              {mentionCandidates.length > 0 ? (
                <Tooltip content="멘션 (@)">
                  <button
                    type="button"
                    className="w-10 h-10 md:w-8 md:h-8 rounded-[8px] md:rounded-[7px] hover:bg-surface-hover active:bg-surface-active text-quiet hover:text-normal inline-flex items-center justify-center"
                    aria-label="멘션 삽입"
                    onClick={() => composerRef.current?.insertTrigger("@")}
                  >
                    <Icon name="mention" size={18} className="md:w-4 md:h-4" />
                  </button>
                </Tooltip>
              ) : null}
              <Tooltip content="슬래시 명령어 (/)">
                <button
                  type="button"
                  className="w-10 h-10 md:w-8 md:h-8 rounded-[8px] md:rounded-[7px] hover:bg-surface-hover active:bg-surface-active text-quiet hover:text-normal inline-flex items-center justify-center"
                  aria-label="슬래시 명령어"
                  onClick={() => composerRef.current?.insertTrigger("/")}
                >
                  <Icon name="slash" size={18} className="md:w-4 md:h-4" />
                </button>
              </Tooltip>
            </div>

            <div className="flex items-center gap-2">
              {isLocalProvidersUiEnabled() &&
              room.kind === "bot_dm" &&
              modelSelection &&
              onChangeModelSelection ? (
                <ComposerModelPicker
                  serverModelLabel={room.overrideModel ?? `${room.title} (서버 기본)`}
                  selection={modelSelection}
                  disabled={Boolean(localStream)}
                  onSelect={onChangeModelSelection}
                />
              ) : (
                <span className="hidden sm:inline text-[11px] text-quiet/75">
                  Enter 전송 · Shift+Enter 줄바꿈
                </span>
              )}
              {localStream ? (
                <button
                  type="button"
                  className="w-10 h-10 md:w-8 md:h-8 rounded-full bg-danger-quiet hover:opacity-90 text-danger inline-flex items-center justify-center transition-colors shrink-0"
                  aria-label="응답 중지"
                  onClick={() => onCancelLocalTurn?.(localStream.runId)}
                >
                  <Icon name="stop" size={16} className="md:w-3.5 md:h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  className="w-10 h-10 md:w-8 md:h-8 rounded-full bg-brand hover:opacity-90 text-brand-on-loud inline-flex items-center justify-center disabled:opacity-35 transition-colors shrink-0"
                  aria-label="메시지 전송"
                  disabled={!canSend}
                  onClick={() => composerRef.current?.submit()}
                >
                  <Icon name="send" size={17} className="md:w-[15px] md:h-[15px]" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
