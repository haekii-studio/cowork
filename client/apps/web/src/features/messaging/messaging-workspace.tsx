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
import {
  addLocalTurnObserver,
  clearLocalStreamApproval,
  enqueueFailedLocalSync,
  getLocalProvidersSnapshot,
  loadRoomModelSelection,
  registerLocalStreamStart,
  removeFailedLocalSync,
  saveRoomModelSelection,
  useFailedLocalSyncsForRoom,
  useLocalStreamForRoom,
  type ComposerModelSelection,
  type FailedLocalSyncItem,
} from "@/features/local-providers/local-provider-store";
import { getDesktopBridge, isDesktopRuntime } from "@/shared/platform/runtime";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import type {
  ChatAttachmentView,
  ChatMention,
  ChatMessageView,
  MessagingWsEvent,
} from "@/shared/api/types";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { generateUuid } from "@/shared/lib/random-uuid";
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
  const [modelSelectionByRoom, setModelSelectionByRoom] = useState<
    Record<string, ComposerModelSelection>
  >({});
  const localTurnMetaRef = useRef<
    Map<
      string,
      {
        roomId: string;
        providerKind: "claude" | "codex" | "antigravity";
        providerLabel: string;
        modelId: string;
        promptText: string;
        replyToMessageId: string | null;
        tempUserMsgId: string;
      }
    >
  >(new Map());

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
    queryKey: coworkQueryKeys.messagingRooms,
    queryFn: () => coworkApi.messaging.listRooms(),
    staleTime: 10_000,
  });

  const rooms = useMemo(() => roomsQuery.data ?? [], [roomsQuery.data]);

  const activeRoomId = useMemo(() => {
    if (routeRoomId) return routeRoomId;
    if (isDesktop && rooms.length > 0) {
      return rooms[0]!.id;
    }
    return null;
  }, [routeRoomId, isDesktop, rooms]);

  const activeRoomSummary = useMemo(
    () => (activeRoomId ? rooms.find((r) => r.id === activeRoomId) ?? null : null),
    [activeRoomId, rooms],
  );

  // 디렉터리 목록은 그룹 참여자 패널 초대 영역 또는 방 설정 모달이 열릴 때만 지연 조회합니다.
  const directoryQuery = useQuery({
    queryKey: coworkQueryKeys.messagingDirectory,
    queryFn: () => coworkApi.messaging.directory(),
    staleTime: 30_000,
    enabled: Boolean(
      effectiveSettingsRoomId || (showParticipants && activeRoomSummary?.kind === "group"),
    ),
  });

  const activeRoomIdRef = useRef<string | null>(activeRoomId);
  useEffect(() => {
    activeRoomIdRef.current = activeRoomId;
  }, [activeRoomId]);

  const activeLocalStream = useLocalStreamForRoom(activeRoomId);
  const activeFailedLocalSyncs = useFailedLocalSyncsForRoom(activeRoomId);

  const activeModelSelection: ComposerModelSelection = useMemo(() => {
    if (!activeRoomId) return { mode: "server" };
    return modelSelectionByRoom[activeRoomId] ?? loadRoomModelSelection(activeRoomId);
  }, [activeRoomId, modelSelectionByRoom]);

  const handleChangeModelSelection = useCallback(
    (next: ComposerModelSelection) => {
      if (!activeRoomId) return;
      saveRoomModelSelection(activeRoomId, next);
      setModelSelectionByRoom((prev) => ({ ...prev, [activeRoomId]: next }));
    },
    [activeRoomId],
  );

  const persistCompletedLocalTurn = useCallback(
    async (item: FailedLocalSyncItem, tempUserMsgId?: string, tempBotMsgId?: string) => {
      try {
        const res = await coworkApi.messaging.syncLocalRun(item.roomId, {
          clientRunId: item.runId,
          providerKind: item.providerKind,
          providerLabel: item.providerLabel,
          modelId: item.modelId,
          promptText: item.promptText,
          replyText: item.replyText,
          replyToMessageId: item.replyToMessageId,
          toolCalls: item.toolCalls,
        });
        removeFailedLocalSync(item.roomId, item.runId);
        setOptimisticIds((prev) => {
          const next = new Set(prev);
          if (tempUserMsgId) next.delete(tempUserMsgId);
          if (tempBotMsgId) next.delete(tempBotMsgId);
          next.delete(`local-run-user:${item.runId}`);
          next.delete(`local-run-bot:${item.runId}`);
          return next;
        });
        setExtraMessagesByRoom((prev) => {
          const filtered = (prev[item.roomId] ?? []).filter(
            (m) =>
              m.id !== tempUserMsgId &&
              m.id !== tempBotMsgId &&
              m.id !== `local-run-user:${item.runId}` &&
              m.id !== `local-run-bot:${item.runId}`,
          );
          return {
            ...prev,
            [item.roomId]: mergeMessagesBySeq(filtered, [res.userMessage, res.assistantMessage]),
          };
        });
        void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
      } catch (err) {
        const errorMessage =
          err instanceof Error ? err.message : "호스트 서버와 통신할 수 없어요.";
        enqueueFailedLocalSync({ ...item, errorMessage });
        const fallbackBotId = tempBotMsgId ?? `local-run-bot:${item.runId}`;
        setExtraMessagesByRoom((prev) => {
          const existing = prev[item.roomId] ?? [];
          if (existing.some((m) => m.id === fallbackBotId)) return prev;
          const maxSeq = existing.reduce(
            (acc, m) => (m.seq < 1_000_000 ? Math.max(acc, m.seq) : acc),
            0,
          );
          optimisticSeqRef.current += 1;
          const localReplyMsg: ChatMessageView = {
            id: fallbackBotId,
            roomId: item.roomId,
            seq: maxSeq + 1_000_000 + optimisticSeqRef.current,
            clientMsgId: `local-run-bot:${item.runId}`,
            senderType: "bot",
            senderUserId: null,
            senderBotId: null,
            senderName: `${item.providerLabel} · ${item.modelId}`,
            senderAvatarShape: "robot",
            senderAvatarColor: "blue",
            senderAvatarUrl: null,
            messageKind: "text",
            bodyText: item.replyText,
            bodyDoc: null,
            replyTo: null,
            mentions: [],
            toolCalls: item.toolCalls.map((t) => ({
              callId: t.callId,
              toolName: t.toolName,
              source: "mcp" as const,
              args: t.inputPreview ? { preview: t.inputPreview } : {},
              resultPreview: t.outputPreview ?? t.summary ?? "",
              status: t.status === "failed" ? ("error" as const) : ("ok" as const),
            })),
            modelUsed: `local:${item.providerKind}/${item.modelId}`,
            attachments: [],
            reactions: [],
            approvals: [],
            createdAt: new Date().toISOString(),
            editedAt: null,
            deleted: false,
          };
          return {
            ...prev,
            [item.roomId]: mergeMessagesBySeq(existing, [localReplyMsg]),
          };
        });
        toast.show({
          title: "호스트 스레드 동기화에 실패했어요",
          description: "로컬 대화는 화면에 유지돼요. 연결 복구 후 다시 시도해 주세요.",
          color: "warning",
        });
      }
    },
    [queryClient, toast],
  );

  useEffect(() => {
    if (!isDesktopRuntime()) return;
    return addLocalTurnObserver((event) => {
      if (event.type === "completed") {
        const meta = localTurnMetaRef.current.get(event.runId);
        if (!meta) return;
        localTurnMetaRef.current.delete(event.runId);
        void persistCompletedLocalTurn(
          {
            runId: event.runId,
            roomId: meta.roomId,
            providerKind: meta.providerKind,
            providerLabel: meta.providerLabel,
            modelId: meta.modelId,
            promptText: meta.promptText,
            replyText: event.text || "(응답 내용이 비어 있습니다.)",
            replyToMessageId: meta.replyToMessageId,
            toolCalls: event.toolCalls,
            errorMessage: "",
          },
          meta.tempUserMsgId,
          `local-run-bot:${event.runId}`,
        );
      } else if (event.type === "error") {
        const meta = localTurnMetaRef.current.get(event.runId);
        if (meta) {
          localTurnMetaRef.current.delete(event.runId);
          setOptimisticIds((prev) => {
            const next = new Set(prev);
            next.delete(meta.tempUserMsgId);
            return next;
          });
        }
        toast.show({
          title: "로컬 프로바이더 실행 오류",
          description: event.message,
          color: "danger",
        });
      } else if (event.type === "cancelled") {
        const meta = localTurnMetaRef.current.get(event.runId);
        if (meta) {
          localTurnMetaRef.current.delete(event.runId);
          setOptimisticIds((prev) => {
            const next = new Set(prev);
            next.delete(meta.tempUserMsgId);
            return next;
          });
        }
        toast.show({ title: "로컬 응답 생성을 중지했어요.", color: "neutral" });
      }
    });
  }, [persistCompletedLocalTurn, toast]);

  const roomDetailQuery = useQuery({
    queryKey: coworkQueryKeys.messagingRoom(activeRoomId ?? "__none__"),
    queryFn: () => coworkApi.messaging.getRoom(activeRoomId!),
    enabled: Boolean(activeRoomId),
    staleTime: 10_000,
  });

  const settingsRoomDetailQuery = useQuery({
    queryKey: coworkQueryKeys.messagingRoom(effectiveSettingsRoomId ?? "__none__"),
    queryFn: () => coworkApi.messaging.getRoom(effectiveSettingsRoomId!),
    enabled: Boolean(effectiveSettingsRoomId),
    staleTime: 10_000,
  });

  const messagesQuery = useQuery({
    queryKey: coworkQueryKeys.messagingMessages(activeRoomId ?? "__none__"),
    queryFn: () => coworkApi.messaging.listMessages(activeRoomId!, { limit: 50 }),
    enabled: Boolean(activeRoomId),
    staleTime: 30_000,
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
          void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
          if (activeRoomIdRef.current === ev.roomId && ev.message.senderUserId !== user.id) {
            void coworkApi.messaging.markRead(ev.roomId, ev.message.seq);
          }
          break;
        }
        case "message.deleted": {
          void queryClient.invalidateQueries({
            queryKey: coworkQueryKeys.messagingMessages(ev.roomId),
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
            queryKey: coworkQueryKeys.messagingMessages(ev.roomId),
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
          void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
          if (activeRoomIdRef.current === ev.roomId) {
            void queryClient.invalidateQueries({
              queryKey: coworkQueryKeys.messagingRoom(ev.roomId),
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
          void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
          if (activeRoomIdRef.current === ev.roomId) {
            void coworkApi.messaging.markRead(ev.roomId, ev.message.seq);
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
            queryKey: coworkQueryKeys.messagingMessages(ev.roomId),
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
            queryKey: coworkQueryKeys.messagingSchedules(ev.roomId),
          });
          void queryClient.invalidateQueries({
            queryKey: coworkQueryKeys.messagingRoom(ev.roomId),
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
    void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
    const rid = activeRoomIdRef.current;
    if (!rid) return;
    const maxSeq = activeMessagesRef.current.reduce(
      (acc, m) => (optimisticIds.has(m.id) ? acc : Math.max(acc, m.seq)),
      0,
    );
    if (maxSeq > 0) {
      void coworkApi.messaging.listMessages(rid, { afterSeq: maxSeq, limit: 100 }).then((page) => {
        if (page.items.length > 0) {
          setExtraMessagesByRoom((prev) => ({
            ...prev,
            [rid]: mergeMessagesBySeq(prev[rid] ?? [], page.items),
          }));
          const latestSyncedSeq = page.items[page.items.length - 1]!.seq;
          if (activeRoomIdRef.current === rid && latestSyncedSeq > 0) {
            void coworkApi.messaging.markRead(rid, latestSyncedSeq).then(() => {
              void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
            });
          }
        }
      });
    } else {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingMessages(rid) });
    }
  }, [optimisticIds, queryClient]);

  const handleSessionRevoked = useCallback(() => {
    void clearActiveHostCredential();
    queryClient.removeQueries({ queryKey: coworkQueryKeys.me });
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
      void coworkApi.messaging.markRead(activeRoomId, latestSeqInActiveRoom).then(() => {
        void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
      });
    }
  }, [activeRoomId, latestSeqInActiveRoom, rooms, sendRead, queryClient]);

  const resetContextMutation = useMutation({
    mutationFn: (roomId: string) => coworkApi.messaging.resetContext(roomId),
    onSuccess: (_res, roomId) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingMessages(roomId) });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRoom(roomId) });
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
      const page = await coworkApi.messaging.listMessages(activeRoomId, {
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

      // 데스크톱 bot_dm에서 로컬 프로바이더가 선택된 경우 서버 봇을 호출하지 않고 로컬 CLI를 실행합니다.
      const roomDetail = roomDetailQuery.data;
      const desktopBridge = getDesktopBridge();
      if (
        isDesktopRuntime() &&
        roomDetail?.kind === "bot_dm" &&
        activeModelSelection.mode === "local" &&
        desktopBridge?.providers.runTurn
      ) {
        const provider = getLocalProvidersSnapshot().find(
          (p) => p.instanceId === activeModelSelection.instanceId,
        );
        if (!provider || provider.status !== "ready") {
          toast.show({
            title: "선택한 로컬 프로바이더를 사용할 수 없어요",
            description: "설정 → 로컬 프로바이더에서 인증 및 설치 상태를 확인해 주세요.",
            color: "warning",
          });
          return;
        }
        const runId = generateUuid();
        const tempUserMsgId = `local-run-user:${runId}`;
        const currentList = activeMessagesRef.current;
        const maxConfirmedSeq = currentList.reduce(
          (acc, m) => (m.seq < 1_000_000 ? Math.max(acc, m.seq) : acc),
          0,
        );
        optimisticSeqRef.current += 1;
        const optimisticUserMsg: ChatMessageView = {
          id: tempUserMsgId,
          roomId: activeRoomId,
          seq: maxConfirmedSeq + 1_000_000 + optimisticSeqRef.current,
          clientMsgId: tempUserMsgId,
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
        setOptimisticIds((prev) => new Set(prev).add(tempUserMsgId));
        setExtraMessagesByRoom((prev) => ({
          ...prev,
          [activeRoomId]: mergeMessagesBySeq(prev[activeRoomId] ?? [], [optimisticUserMsg]),
        }));

        const history = currentList
          .filter((m) => !m.deleted && m.bodyText.trim().length > 0)
          .slice(-12)
          .map((m) => ({
            role: m.senderType === "user" ? ("user" as const) : ("assistant" as const),
            content: m.bodyText.slice(0, 4_000),
          }));

        localTurnMetaRef.current.set(runId, {
          roomId: activeRoomId,
          providerKind: provider.kind,
          providerLabel: provider.label,
          modelId: activeModelSelection.modelId,
          promptText: payload.bodyText,
          replyToMessageId: payload.replyTo?.id ?? null,
          tempUserMsgId,
        });
        registerLocalStreamStart({
          runId,
          roomId: activeRoomId,
          instanceId: provider.instanceId,
          providerKind: provider.kind,
          providerLabel: provider.label,
          modelId: activeModelSelection.modelId,
          promptText: payload.bodyText,
          replyToMessageId: payload.replyTo?.id ?? null,
          text: "",
          reasoning: "",
          toolCalls: [],
          pendingApproval: null,
        });

        try {
          await desktopBridge.providers.runTurn({
            runId,
            instanceId: provider.instanceId,
            modelId: activeModelSelection.modelId,
            thinkingLevel: activeModelSelection.thinkingLevel ?? undefined,
            prompt: payload.bodyText,
            history,
            roomId: activeRoomId,
          });
        } catch (err) {
          localTurnMetaRef.current.delete(runId);
          toast.show({
            title: "로컬 프로바이더 시작 실패",
            description: err instanceof Error ? err.message : undefined,
            color: "danger",
          });
        }
        return;
      }

      const clientMsgId = generateUuid();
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
        const saved = await coworkApi.messaging.sendMessage(activeRoomId, {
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
        void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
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
    [activeModelSelection, activeRoomId, queryClient, roomDetailQuery.data, toast, user.displayName, user.id],
  );

  const handleCancelLocalTurn = useCallback((runId: string) => {
    void getDesktopBridge()?.providers.cancelTurn?.(runId);
  }, []);

  const handleRespondLocalApproval = useCallback(
    (runId: string, requestId: string, decision: "approve" | "approve_session" | "reject") => {
      if (!activeRoomId) return;
      clearLocalStreamApproval(activeRoomId);
      void getDesktopBridge()?.providers.respondApproval?.({ runId, requestId, decision });
    },
    [activeRoomId],
  );

  const handleRetryLocalSync = useCallback(
    (item: FailedLocalSyncItem) => {
      void persistCompletedLocalTurn(item, `local-run-user:${item.runId}`, `local-run-bot:${item.runId}`);
    },
    [persistCompletedLocalTurn],
  );

  const handleDeleteMessage = useCallback(
    (messageId: string) => {
      if (!activeRoomId) return;
      void coworkApi.messaging.deleteMessage(activeRoomId, messageId).then(() => {
        void queryClient.invalidateQueries({
          queryKey: coworkQueryKeys.messagingMessages(activeRoomId),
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
      void coworkApi.messaging.toggleReaction(activeRoomId, messageId, emoji).then((reactions) => {
        void queryClient.invalidateQueries({
          queryKey: coworkQueryKeys.messagingMessages(activeRoomId),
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
        const updated = await coworkApi.messaging.decideApproval(approvalId, { decision });
        void queryClient.invalidateQueries({
          queryKey: coworkQueryKeys.messagingMessages(updated.roomId),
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

  const activeStreams = useMemo(() => {
    const serverStreams = activeRoomId ? Object.values(botStreamsByRoom[activeRoomId] ?? {}) : [];
    if (!activeLocalStream) return serverStreams;
    const mappedLocal: LiveBotStreamState = {
      runId: activeLocalStream.runId,
      botId: activeLocalStream.instanceId,
      botName: `${activeLocalStream.providerLabel} · ${activeLocalStream.modelId}`,
      text: activeLocalStream.text,
      toolCalls: activeLocalStream.toolCalls.map((t) => ({
        callId: t.callId,
        toolName: t.toolName,
        source: "mcp" as const,
        args: t.inputPreview ? { preview: t.inputPreview } : {},
        resultPreview: t.outputPreview ?? t.summary ?? "",
        status: t.status === "failed" ? ("error" as const) : ("ok" as const),
      })),
    };
    return [...serverStreams, mappedLocal];
  }, [activeLocalStream, activeRoomId, botStreamsByRoom]);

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
            <CoworkEmptyState
              size="m"
              stage
              kind="unselected"
              title="대화방을 선택해 보세요"
              description="왼쪽 사이드바에서 채널, 그룹 또는 다이렉트 메시지를 선택하거나 새 대화를 시작할 수 있어요."
              actions={
                <button
                  type="button"
                  className="cowork-btn-secondary h-9"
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
            modelSelection={activeModelSelection}
            onChangeModelSelection={handleChangeModelSelection}
            localStream={activeLocalStream}
            failedLocalSyncs={activeFailedLocalSyncs}
            onCancelLocalTurn={handleCancelLocalTurn}
            onRespondLocalApproval={handleRespondLocalApproval}
            onRetryLocalSync={handleRetryLocalSync}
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
