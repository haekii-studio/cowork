import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Spinner, useToast } from "@haekii-studio/ui-react";
import { clearActiveHostCredential } from "@/features/hosts/host-catalog-store";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import type {
  ChatAttachmentView,
  ChatMention,
  ChatMessageView,
  MessagingWsEvent,
} from "@/shared/api/types";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";
import { ImageLightbox } from "@/shared/ui/rich-editor/attachment-components";
import {
  RoomConversationPane,
  type LiveBotStreamState,
} from "./room-conversation-pane";
import { RoomListPane } from "./room-list-pane";
import { RoomSettingsModal } from "./room-settings-modal";
import {
  ArtifactSplitPanel,
  ParticipantsPanel,
  SearchPinsPanel,
  ThreadPanel,
  type ArtifactViewerData,
} from "./room-side-panels";
import { useMessagingSocket } from "./use-messaging-socket";

interface MessagingWorkspaceProps {
  /** /messages 에서는 null, /messages/$roomId 에서는 선택된 roomId */
  routeRoomId: string | null;
}

type RightPanelState =
  | { kind: "none" }
  | { kind: "participants" }
  | { kind: "search"; initialTab?: "search" | "pins" | "files" | "schedules" }
  | { kind: "thread"; messageId: string }
  | { kind: "artifact"; artifact: ArtifactViewerData };

function subscribeDesktopMedia(callback: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const mq = window.matchMedia("(min-width: 768px)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getDesktopSnapshot(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia("(min-width: 768px)").matches;
}

function getDesktopServerSnapshot(): boolean {
  return true;
}

function mergeMessagesBySeq(
  existing: ReadonlyArray<ChatMessageView>,
  incoming: ReadonlyArray<ChatMessageView>,
): ChatMessageView[] {
  const byId = new Map<string, ChatMessageView>();
  const byClientId = new Map<string, string>();
  for (const m of existing) {
    byId.set(m.id, m);
    if (m.clientMsgId) byClientId.set(m.clientMsgId, m.id);
  }
  for (const m of incoming) {
    if (m.clientMsgId && byClientId.has(m.clientMsgId)) {
      const oldId = byClientId.get(m.clientMsgId)!;
      if (oldId !== m.id) byId.delete(oldId);
    }
    byId.set(m.id, m);
  }
  return Array.from(byId.values()).sort((a, b) => a.seq - b.seq);
}

export function MessagingWorkspace({ routeRoomId }: MessagingWorkspaceProps) {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const {
    inboxOpen,
    openNewRoom,
    setInboxOpen,
    roomSettingsRequest,
    clearRoomSettingsRequest,
  } = useWorkspaceShell();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [rightPanel, setRightPanel] = useState<RightPanelState>({ kind: "none" });
  const [desktopParticipantsAuto, setDesktopParticipantsAuto] = useState(true);
  const [settingsRoomId, setSettingsRoomId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<ChatAttachmentView | null>(null);
  const [approvalBusyId, setApprovalBusyId] = useState<string | null>(null);

  const [extraMessagesByRoom, setExtraMessagesByRoom] = useState<
    Record<string, ChatMessageView[]>
  >({});
  const [hasMoreBeforeOverride, setHasMoreBeforeOverride] = useState<Record<string, boolean>>({});
  const [loadingMoreBefore, setLoadingMoreBefore] = useState(false);
  const [optimisticIds, setOptimisticIds] = useState<Set<string>>(() => new Set());
  const [entryReadSeqByRoom, setEntryReadSeqByRoom] = useState<Record<string, number>>({});
  const optimisticSeqRef = useRef(0);

  const [botStreamsByRoom, setBotStreamsByRoom] = useState<
    Record<string, Record<string, LiveBotStreamState>>
  >({});
  const [typingByRoom, setTypingByRoom] = useState<
    Record<string, Record<string, { userId: string; displayName: string }>>
  >({});

  const isDesktop = useSyncExternalStore(
    subscribeDesktopMedia,
    getDesktopSnapshot,
    getDesktopServerSnapshot,
  );

  const effectiveSettingsRoomId = settingsRoomId ?? roomSettingsRequest?.roomId ?? null;
  const showParticipants =
    !inboxOpen &&
    (rightPanel.kind === "participants" ||
      (rightPanel.kind === "none" && desktopParticipantsAuto && isDesktop));
  const showSearch = !inboxOpen && rightPanel.kind === "search";
  const showThread = !inboxOpen && rightPanel.kind === "thread";
  const showArtifact = !inboxOpen && rightPanel.kind === "artifact";

  const roomsQuery = useQuery({
    queryKey: denQueryKeys.messagingRooms,
    queryFn: () => denApi.messaging.listRooms(),
    staleTime: 10_000,
  });

  const directoryQuery = useQuery({
    queryKey: denQueryKeys.messagingDirectory,
    queryFn: () => denApi.messaging.directory(),
    staleTime: 30_000,
  });

  const rooms = useMemo(() => roomsQuery.data ?? [], [roomsQuery.data]);

  const activeRoomId = useMemo(() => {
    if (routeRoomId) return routeRoomId;
    if (isDesktop && rooms.length > 0) {
      return rooms[0]!.id;
    }
    return null;
  }, [routeRoomId, isDesktop, rooms]);

  const activeRoomIdRef = useRef<string | null>(activeRoomId);
  useEffect(() => {
    activeRoomIdRef.current = activeRoomId;
  }, [activeRoomId]);

  const roomDetailQuery = useQuery({
    queryKey: denQueryKeys.messagingRoom(activeRoomId ?? "__none__"),
    queryFn: () => denApi.messaging.getRoom(activeRoomId!),
    enabled: Boolean(activeRoomId),
    staleTime: 10_000,
  });

  const settingsRoomDetailQuery = useQuery({
    queryKey: denQueryKeys.messagingRoom(effectiveSettingsRoomId ?? "__none__"),
    queryFn: () => denApi.messaging.getRoom(effectiveSettingsRoomId!),
    enabled: Boolean(effectiveSettingsRoomId),
    staleTime: 10_000,
  });

  const messagesQuery = useQuery({
    queryKey: denQueryKeys.messagingMessages(activeRoomId ?? "__none__"),
    queryFn: () => denApi.messaging.listMessages(activeRoomId!, { limit: 50 }),
    enabled: Boolean(activeRoomId),
    staleTime: 5_000,
  });

  const activeMessages = useMemo(() => {
    if (!activeRoomId) return [];
    const baseItems = messagesQuery.data?.items ?? [];
    const extraItems = extraMessagesByRoom[activeRoomId] ?? [];
    return mergeMessagesBySeq(baseItems, extraItems);
  }, [activeRoomId, messagesQuery.data, extraMessagesByRoom]);

  const activeMessagesRef = useRef<ChatMessageView[]>(activeMessages);
  useEffect(() => {
    activeMessagesRef.current = activeMessages;
  }, [activeMessages]);

  const activeHasMoreBefore = activeRoomId
    ? hasMoreBeforeOverride[activeRoomId] ?? Boolean(messagesQuery.data?.hasMoreBefore)
    : false;

  const handleWsEvent = useCallback(
    (ev: MessagingWsEvent) => {
      switch (ev.type) {
        case "message.created": {
          setExtraMessagesByRoom((prev) => ({
            ...prev,
            [ev.roomId]: mergeMessagesBySeq(prev[ev.roomId] ?? [], [ev.message]),
          }));
          if (ev.message.clientMsgId) {
            setOptimisticIds((prev) => {
              const next = new Set(prev);
              for (const id of prev) {
                if (id === ev.message.clientMsgId || id === ev.message.id) next.delete(id);
              }
              return next;
            });
          }
          void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRooms });
          if (activeRoomIdRef.current === ev.roomId && ev.message.senderUserId !== user.id) {
            void denApi.messaging.markRead(ev.roomId, ev.message.seq);
          }
          break;
        }
        case "message.deleted": {
          void queryClient.invalidateQueries({
            queryKey: denQueryKeys.messagingMessages(ev.roomId),
          });
          setExtraMessagesByRoom((prev) => {
            const list = prev[ev.roomId];
            if (!list) return prev;
            return {
              ...prev,
              [ev.roomId]: list.map((m) =>
                m.id === ev.messageId ? { ...m, deleted: true, bodyText: "", bodyDoc: null } : m,
              ),
            };
          });
          break;
        }
        case "reaction.updated": {
          void queryClient.invalidateQueries({
            queryKey: denQueryKeys.messagingMessages(ev.roomId),
          });
          setExtraMessagesByRoom((prev) => {
            const list = prev[ev.roomId];
            if (!list) return prev;
            return {
              ...prev,
              [ev.roomId]: list.map((m) =>
                m.id === ev.messageId ? { ...m, reactions: ev.reactions } : m,
              ),
            };
          });
          break;
        }
        case "typing": {
          setTypingByRoom((prev) => {
            const roomMap = { ...(prev[ev.roomId] ?? {}) };
            if (ev.isTyping) {
              roomMap[ev.userId] = { userId: ev.userId, displayName: ev.displayName };
            } else {
              delete roomMap[ev.userId];
            }
            return { ...prev, [ev.roomId]: roomMap };
          });
          break;
        }
        case "room.updated": {
          void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRooms });
          if (activeRoomIdRef.current === ev.roomId) {
            void queryClient.invalidateQueries({
              queryKey: denQueryKeys.messagingRoom(ev.roomId),
            });
          }
          break;
        }
        case "bot.start": {
          setBotStreamsByRoom((prev) => ({
            ...prev,
            [ev.roomId]: {
              ...(prev[ev.roomId] ?? {}),
              [ev.runId]: {
                runId: ev.runId,
                botId: ev.botId,
                botName: ev.botName,
                text: "",
                toolCalls: [],
              },
            },
          }));
          break;
        }
        case "bot.delta": {
          setBotStreamsByRoom((prev) => {
            const roomStreams = prev[ev.roomId];
            const current = roomStreams?.[ev.runId];
            if (!current) return prev;
            return {
              ...prev,
              [ev.roomId]: {
                ...roomStreams,
                [ev.runId]: { ...current, text: current.text + ev.text },
              },
            };
          });
          break;
        }
        case "bot.tool": {
          setBotStreamsByRoom((prev) => {
            const roomStreams = prev[ev.roomId];
            const current = roomStreams?.[ev.runId];
            if (!current) return prev;
            const exists = current.toolCalls.some((t) => t.callId === ev.toolCall.callId);
            const nextTools = exists
              ? current.toolCalls.map((t) => (t.callId === ev.toolCall.callId ? ev.toolCall : t))
              : [...current.toolCalls, ev.toolCall];
            return {
              ...prev,
              [ev.roomId]: {
                ...roomStreams,
                [ev.runId]: { ...current, toolCalls: nextTools },
              },
            };
          });
          break;
        }
        case "bot.done": {
          setBotStreamsByRoom((prev) => {
            const roomStreams = { ...(prev[ev.roomId] ?? {}) };
            delete roomStreams[ev.runId];
            return { ...prev, [ev.roomId]: roomStreams };
          });
          setExtraMessagesByRoom((prev) => ({
            ...prev,
            [ev.roomId]: mergeMessagesBySeq(prev[ev.roomId] ?? [], [ev.message]),
          }));
          void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRooms });
          if (activeRoomIdRef.current === ev.roomId) {
            void denApi.messaging.markRead(ev.roomId, ev.message.seq);
          }
          break;
        }
        case "bot.error": {
          setBotStreamsByRoom((prev) => {
            const roomStreams = { ...(prev[ev.roomId] ?? {}) };
            delete roomStreams[ev.runId];
            return { ...prev, [ev.roomId]: roomStreams };
          });
          toast.show({
            title: "에이전트 응답 오류",
            description: ev.error,
            color: "danger",
          });
          break;
        }
        case "approval.updated": {
          void queryClient.invalidateQueries({
            queryKey: denQueryKeys.messagingMessages(ev.roomId),
          });
          setExtraMessagesByRoom((prev) => {
            const list = prev[ev.roomId];
            if (!list) return prev;
            return {
              ...prev,
              [ev.roomId]: list.map((m) =>
                m.approvals.some((a) => a.id === ev.approval.id)
                  ? {
                      ...m,
                      approvals: m.approvals.map((a) =>
                        a.id === ev.approval.id ? ev.approval : a,
                      ),
                    }
                  : m,
              ),
            };
          });
          break;
        }
        case "schedule.updated":
        case "schedule.deleted": {
          void queryClient.invalidateQueries({
            queryKey: denQueryKeys.messagingSchedules(ev.roomId),
          });
          void queryClient.invalidateQueries({
            queryKey: denQueryKeys.messagingRoom(ev.roomId),
          });
          break;
        }
        case "notification.created": {
          void queryClient.invalidateQueries({ queryKey: ["notifications"] });
          break;
        }
      }
    },
    [queryClient, toast, user.id],
  );

  const handleWsReconnect = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRooms });
    const rid = activeRoomIdRef.current;
    if (!rid) return;
    const maxSeq = activeMessagesRef.current.reduce(
      (acc, m) => (optimisticIds.has(m.id) ? acc : Math.max(acc, m.seq)),
      0,
    );
    if (maxSeq > 0) {
      void denApi.messaging.listMessages(rid, { afterSeq: maxSeq, limit: 100 }).then((page) => {
        if (page.items.length > 0) {
          setExtraMessagesByRoom((prev) => ({
            ...prev,
            [rid]: mergeMessagesBySeq(prev[rid] ?? [], page.items),
          }));
          const latestSyncedSeq = page.items[page.items.length - 1]!.seq;
          if (activeRoomIdRef.current === rid && latestSyncedSeq > 0) {
            void denApi.messaging.markRead(rid, latestSyncedSeq).then(() => {
              void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRooms });
            });
          }
        }
      });
    } else {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingMessages(rid) });
    }
  }, [optimisticIds, queryClient]);

  const handleSessionRevoked = useCallback(() => {
    void clearActiveHostCredential();
    queryClient.removeQueries({ queryKey: denQueryKeys.me });
    toast.show({
      title: "다른 기기에서 현재 기기가 로그아웃되었어요.",
      description: "다시 로그인해 주세요.",
      color: "warning",
    });
    void navigate({ to: "/login" });
  }, [navigate, queryClient, toast]);

  const { status: socketStatus, sendTyping, sendRead } = useMessagingSocket({
    onEvent: handleWsEvent,
    onReconnect: handleWsReconnect,
    onSessionRevoked: handleSessionRevoked,
  });

  const latestSeqInActiveRoom = activeMessages[activeMessages.length - 1]?.seq ?? 0;
  useEffect(() => {
    if (!activeRoomId || latestSeqInActiveRoom <= 0) return;
    const summary = rooms.find((r) => r.id === activeRoomId);
    if (summary && summary.unreadCount > 0) {
      sendRead(activeRoomId, latestSeqInActiveRoom);
      void denApi.messaging.markRead(activeRoomId, latestSeqInActiveRoom).then(() => {
        void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRooms });
      });
    }
  }, [activeRoomId, latestSeqInActiveRoom, rooms, sendRead, queryClient]);

  const resetContextMutation = useMutation({
    mutationFn: (roomId: string) => denApi.messaging.resetContext(roomId),
    onSuccess: (_res, roomId) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingMessages(roomId) });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRoom(roomId) });
      toast.show({
        title: "대화 문맥을 초기화했어요.",
        description: "이전 기록은 남고 다음 질문부터 새 문맥으로 답해요.",
        color: "neutral",
      });
    },
  });

  const handleLoadMoreBefore = useCallback(async () => {
    if (!activeRoomId || loadingMoreBefore) return;
    const oldestSeq = activeMessagesRef.current[0]?.seq;
    if (!oldestSeq || oldestSeq <= 1) return;
    setLoadingMoreBefore(true);
    try {
      const page = await denApi.messaging.listMessages(activeRoomId, {
        beforeSeq: oldestSeq,
        limit: 50,
      });
      setExtraMessagesByRoom((prev) => ({
        ...prev,
        [activeRoomId]: mergeMessagesBySeq(page.items, prev[activeRoomId] ?? []),
      }));
      setHasMoreBeforeOverride((prev) => ({
        ...prev,
        [activeRoomId]: page.hasMoreBefore,
      }));
    } finally {
      setLoadingMoreBefore(false);
    }
  }, [activeRoomId, loadingMoreBefore]);

  const handleSendMessage = useCallback(
    async (payload: {
      bodyText: string;
      bodyDoc: Record<string, unknown> | null;
      mentions: ChatMention[];
      attachmentIds: string[];
      attachmentsPreview: ChatAttachmentView[];
      replyTo: ChatMessageView | null;
    }) => {
      if (!activeRoomId) return;
      const clientMsgId = crypto.randomUUID();
      const currentList = activeMessagesRef.current;
      const maxConfirmedSeq = currentList.reduce(
        (acc, m) => (m.seq < 1_000_000 ? Math.max(acc, m.seq) : acc),
        0,
      );
      optimisticSeqRef.current += 1;
      const tempSeq = maxConfirmedSeq + 1_000_000 + optimisticSeqRef.current;

      const optimisticMsg: ChatMessageView = {
        id: clientMsgId,
        roomId: activeRoomId,
        seq: tempSeq,
        clientMsgId,
        senderType: "user",
        senderUserId: user.id,
        senderBotId: null,
        senderName: user.displayName,
        senderAvatarShape: null,
        senderAvatarColor: null,
        senderAvatarUrl: null,
        messageKind: "text",
        bodyText: payload.bodyText,
        bodyDoc: payload.bodyDoc,
        replyTo: payload.replyTo
          ? {
              id: payload.replyTo.id,
              seq: payload.replyTo.seq,
              senderName: payload.replyTo.senderName,
              bodyText: payload.replyTo.bodyText,
              deleted: payload.replyTo.deleted,
            }
          : null,
        mentions: payload.mentions,
        toolCalls: [],
        modelUsed: null,
        attachments: payload.attachmentsPreview,
        reactions: [],
        approvals: [],
        createdAt: new Date().toISOString(),
        editedAt: null,
        deleted: false,
      };

      setOptimisticIds((prev) => new Set(prev).add(clientMsgId));
      setExtraMessagesByRoom((prev) => ({
        ...prev,
        [activeRoomId]: mergeMessagesBySeq(prev[activeRoomId] ?? [], [optimisticMsg]),
      }));

      try {
        const saved = await denApi.messaging.sendMessage(activeRoomId, {
          clientMsgId,
          bodyText: payload.bodyText,
          bodyDoc: payload.bodyDoc,
          replyToMessageId: payload.replyTo?.id ?? null,
          attachmentIds: payload.attachmentIds,
          mentions: payload.mentions,
        });
        setOptimisticIds((prev) => {
          const next = new Set(prev);
          next.delete(clientMsgId);
          return next;
        });
        setExtraMessagesByRoom((prev) => ({
          ...prev,
          [activeRoomId]: mergeMessagesBySeq(prev[activeRoomId] ?? [], [saved]),
        }));
        void queryClient.invalidateQueries({ queryKey: denQueryKeys.messagingRooms });
      } catch (err) {
        setOptimisticIds((prev) => {
          const next = new Set(prev);
          next.delete(clientMsgId);
          return next;
        });
        setExtraMessagesByRoom((prev) => ({
          ...prev,
          [activeRoomId]: (prev[activeRoomId] ?? []).filter((m) => m.id !== clientMsgId),
        }));
        toast.show({
          title: "메시지를 보내지 못했어요",
          description: err instanceof Error ? err.message : undefined,
          color: "danger",
        });
      }
    },
    [activeRoomId, queryClient, toast, user.displayName, user.id],
  );

  const handleDeleteMessage = useCallback(
    (messageId: string) => {
      if (!activeRoomId) return;
      void denApi.messaging.deleteMessage(activeRoomId, messageId).then(() => {
        void queryClient.invalidateQueries({
          queryKey: denQueryKeys.messagingMessages(activeRoomId),
        });
        setExtraMessagesByRoom((prev) => ({
          ...prev,
          [activeRoomId]: (prev[activeRoomId] ?? []).map((m) =>
            m.id === messageId ? { ...m, deleted: true, bodyText: "", bodyDoc: null } : m,
          ),
        }));
      });
    },
    [activeRoomId, queryClient],
  );

  const handleToggleReaction = useCallback(
    (messageId: string, emoji: string) => {
      if (!activeRoomId) return;
      void denApi.messaging.toggleReaction(activeRoomId, messageId, emoji).then((reactions) => {
        void queryClient.invalidateQueries({
          queryKey: denQueryKeys.messagingMessages(activeRoomId),
        });
        setExtraMessagesByRoom((prev) => ({
          ...prev,
          [activeRoomId]: (prev[activeRoomId] ?? []).map((m) =>
            m.id === messageId ? { ...m, reactions } : m,
          ),
        }));
      });
    },
    [activeRoomId, queryClient],
  );

  const handleDecideApproval = useCallback(
    async (approvalId: string, decision: "approve" | "reject") => {
      setApprovalBusyId(approvalId);
      try {
        const updated = await denApi.messaging.decideApproval(approvalId, { decision });
        void queryClient.invalidateQueries({
          queryKey: denQueryKeys.messagingMessages(updated.roomId),
        });
        setExtraMessagesByRoom((prev) => {
          const list = prev[updated.roomId];
          if (!list) return prev;
          return {
            ...prev,
            [updated.roomId]: list.map((m) =>
              m.approvals.some((a) => a.id === updated.id)
                ? {
                    ...m,
                    approvals: m.approvals.map((a) => (a.id === updated.id ? updated : a)),
                  }
                : m,
            ),
          };
        });
        toast.show({
          title: decision === "approve" ? "승인하고 실행했어요." : "승인을 거절했어요.",
          color: decision === "approve" ? "success" : "neutral",
        });
      } catch (err) {
        toast.show({
          title: "승인 처리에 실패했어요",
          description: err instanceof Error ? err.message : undefined,
          color: "danger",
        });
      } finally {
        setApprovalBusyId(null);
      }
    },
    [queryClient, toast],
  );

  const activeStreams = useMemo(
    () => (activeRoomId ? Object.values(botStreamsByRoom[activeRoomId] ?? {}) : []),
    [activeRoomId, botStreamsByRoom],
  );

  const activeTypingUsers = useMemo(
    () => (activeRoomId ? Object.values(typingByRoom[activeRoomId] ?? {}) : []),
    [activeRoomId, typingByRoom],
  );

  const threadRootMessage = useMemo(() => {
    if (rightPanel.kind !== "thread") return null;
    return activeMessages.find((m) => m.id === rightPanel.messageId) ?? null;
  }, [rightPanel, activeMessages]);

  const threadReplies = useMemo(() => {
    if (!threadRootMessage) return [];
    return activeMessages.filter((m) => m.replyTo?.id === threadRootMessage.id);
  }, [threadRootMessage, activeMessages]);

  const openPanelExclusive = useCallback(
    (next: RightPanelState) => {
      setDesktopParticipantsAuto(false);
      setRightPanel(next);
      if (next.kind !== "none") {
        setInboxOpen(false);
      }
    },
    [setInboxOpen],
  );

  // 모바일 /messages (routeRoomId === null) -> 목록 전용 뷰
  if (!isDesktop && !routeRoomId) {
    return (
      <RoomListPane
        rooms={rooms}
        loading={roomsQuery.isLoading}
        selectedRoomId={null}
        onSelectRoom={(roomId) => {
          const summary = rooms.find((r) => r.id === roomId);
          if (summary) {
            setEntryReadSeqByRoom((prev) => ({ ...prev, [roomId]: summary.lastReadSeq }));
          }
          void navigate({ to: "/messages/$roomId", params: { roomId } });
        }}
        onOpenNewRoom={() => openNewRoom("dm")}
      />
    );
  }

  return (
    <div className="flex-1 min-w-0 min-h-0 h-full flex bg-surface overflow-hidden">
      {!activeRoomId ? (
        <div className="flex-1 flex items-center justify-center p-10">
          {roomsQuery.isLoading ? (
            <Spinner size="s" label="대화방 준비 중" />
          ) : (
            <DenEmptyState
              size="m"
              stage
              kind="unselected"
              title="대화방을 선택해 보세요"
              description="왼쪽 사이드바에서 채널, 그룹 또는 다이렉트 메시지를 선택하거나 새 대화를 시작할 수 있어요."
              actions={
                <button
                  type="button"
                  className="coop-btn-secondary h-9"
                  onClick={() => openNewRoom("channel")}
                >
                  새 대화 시작
                </button>
              }
            />
          )}
        </div>
      ) : roomDetailQuery.isLoading || !roomDetailQuery.data ? (
        <div className="flex-1 flex items-center justify-center">
          <Spinner size="s" label="대화방 불러오는 중" />
        </div>
      ) : (
        <>
          <RoomConversationPane
            key={activeRoomId}
            room={roomDetailQuery.data}
            user={user}
            messages={activeMessages}
            optimisticIds={optimisticIds}
            loadingMessages={messagesQuery.isLoading && activeMessages.length === 0}
            hasMoreBefore={activeHasMoreBefore}
            loadingMoreBefore={loadingMoreBefore}
            socketStatus={socketStatus}
            activeBotStreams={activeStreams}
            typingUsers={activeTypingUsers}
            participantsOpen={showParticipants}
            searchOpen={showSearch}
            initialLastReadSeq={entryReadSeqByRoom[activeRoomId] ?? roomDetailQuery.data.lastReadSeq}
            onBackMobile={() => {
              setDesktopParticipantsAuto(false);
              setRightPanel({ kind: "none" });
              void navigate({ to: "/messages" });
            }}
            onToggleParticipants={() =>
              openPanelExclusive(showParticipants ? { kind: "none" } : { kind: "participants" })
            }
            onToggleSearch={() =>
              openPanelExclusive(
                rightPanel.kind === "search" ? { kind: "none" } : { kind: "search" },
              )
            }
            onOpenSettings={() => setSettingsRoomId(activeRoomId)}
            onOpenThread={(msg) => openPanelExclusive({ kind: "thread", messageId: msg.id })}
            onOpenArtifact={(msg) =>
              openPanelExclusive({
                kind: "artifact",
                artifact: {
                  title: `${msg.senderName} 응답 문서`,
                  content: msg.bodyText,
                  createdAt: msg.createdAt,
                },
              })
            }
            onOpenSchedules={() =>
              openPanelExclusive({ kind: "search", initialTab: "schedules" })
            }
            onResetContext={() => resetContextMutation.mutate(activeRoomId)}
            onLoadMoreBefore={handleLoadMoreBefore}
            onSendMessage={handleSendMessage}
            onDeleteMessage={handleDeleteMessage}
            onToggleReaction={handleToggleReaction}
            onDecideApproval={(id, dec) => void handleDecideApproval(id, dec)}
            approvalBusyId={approvalBusyId}
            onTypingChange={(isTyping) => sendTyping(activeRoomId, isTyping)}
            onPreviewImage={setLightboxImage}
          />

          <ParticipantsPanel
            open={showParticipants}
            room={roomDetailQuery.data}
            currentUserId={user.id}
            directoryUsers={directoryQuery.data?.users ?? []}
            directoryBots={directoryQuery.data?.bots ?? []}
            onClose={() => {
              setDesktopParticipantsAuto(false);
              setRightPanel({ kind: "none" });
            }}
          />

          {showSearch && rightPanel.kind === "search" ? (
            <SearchPinsPanel
              room={roomDetailQuery.data}
              messages={activeMessages}
              initialTab={rightPanel.initialTab}
              onClose={() => setRightPanel({ kind: "none" })}
              onPreviewImage={setLightboxImage}
            />
          ) : null}

          {showThread && rightPanel.kind === "thread" && threadRootMessage ? (
            <ThreadPanel
              rootMessage={threadRootMessage}
              replies={threadReplies}
              onClose={() => setRightPanel({ kind: "none" })}
              onSendReply={async (bodyText, root) => {
                await handleSendMessage({
                  bodyText,
                  bodyDoc: null,
                  mentions: [],
                  attachmentIds: [],
                  attachmentsPreview: [],
                  replyTo: root,
                });
              }}
            />
          ) : null}

          {showArtifact && rightPanel.kind === "artifact" ? (
            <ArtifactSplitPanel
              artifact={rightPanel.artifact}
              onClose={() => setRightPanel({ kind: "none" })}
            />
          ) : null}
        </>
      )}

      {effectiveSettingsRoomId && settingsRoomDetailQuery.data ? (
        <RoomSettingsModal
          open={Boolean(effectiveSettingsRoomId)}
          room={settingsRoomDetailQuery.data}
          currentUserId={user.id}
          directoryUsers={directoryQuery.data?.users ?? []}
          directoryBots={directoryQuery.data?.bots ?? []}
          onClose={() => {
            setSettingsRoomId(null);
            clearRoomSettingsRequest();
          }}
          onLeftRoom={() => {
            setSettingsRoomId(null);
            clearRoomSettingsRequest();
            void navigate({ to: "/messages" });
          }}
        />
      ) : null}

      <ImageLightbox attachment={lightboxImage} onClose={() => setLightboxImage(null)} />
    </div>
  );
}
