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
import { Button, Spinner, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import { fellowApi, fellowQueryKeys, meQueryOptions } from "@/shared/api/fellow-api";
import type {
  ChatMessagesPageView,
  ChatMessageView,
} from "@/shared/api/types";
import { generateUuid } from "@/shared/lib/random-uuid";
import { useIsWideDesktop } from "@/shared/lib/use-is-wide-desktop";
import { useOverlayBackClose } from "@/shared/platform/overlay-back-stack";
import { getDesktopBridge, isLocalProvidersUiEnabled } from "@/shared/platform/runtime";
import { FellowEmptyState } from "@/shared/ui/fellow-empty-state";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";
import { ImageLightbox, type ImageGallery } from "@/shared/ui/rich-editor/attachment-components";
import {
  applyOptimisticReactionToggle,
  buildOptimisticUserMessage,
  getDesktopServerSnapshot,
  getDesktopSnapshot,
  getNextOptimisticSeq,
  mapLocalToolCalls,
  mergeMessagesBySeq,
  reconcileReactionsWithPending,
  rollbackSingleReaction,
  subscribeDesktopMedia,
  type RightPanelState,
  type SendMessageDraftPayload,
} from "./messaging-workspace-utils";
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
} from "./room-side-panels";
import { resolveRoomPref } from "./room-prefs-adapter";
import { useLocalProviderTurns } from "./use-local-provider-turns";
import { useMessagingRealtime } from "./use-messaging-realtime";

interface MessagingWorkspaceProps {
  /** /messages 에서는 null, /messages/$roomId 에서는 선택된 roomId */
  routeRoomId: string | null;
}

export function MessagingWorkspace({ routeRoomId }: MessagingWorkspaceProps) {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const branding = useWorkspaceBranding();
  const {
    inboxOpen,
    openNewRoom,
    setInboxOpen,
    roomSettingsRequest,
    clearRoomSettingsRequest,
    setTopbarMeta,
  } = useWorkspaceShell();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [rightPanel, setRightPanel] = useState<RightPanelState>({ kind: "none" });
  const [desktopParticipantsAuto, setDesktopParticipantsAuto] = useState(true);
  const [settingsRoomId, setSettingsRoomId] = useState<string | null>(null);
  const [lightboxGallery, setLightboxGallery] = useState<ImageGallery | null>(null);
  const closeLightbox = useCallback(() => setLightboxGallery(null), []);
  const [approvalBusyId, setApprovalBusyId] = useState<string | null>(null);

  const [extraMessagesByRoom, setExtraMessagesByRoom] = useState<
    Record<string, ChatMessageView[]>
  >({});
  const [hasMoreBeforeOverride, setHasMoreBeforeOverride] = useState<Record<string, boolean>>({});
  const [loadingMoreBefore, setLoadingMoreBefore] = useState(false);
  const [optimisticIds, setOptimisticIds] = useState<Set<string>>(() => new Set());
  const [entryReadSeqByRoom, setEntryReadSeqByRoom] = useState<Record<string, number>>({});
  const optimisticSeqRef = useRef(0);
  const inFlightReactionsRef = useRef<Set<string>>(new Set());
  const inFlightDeletesRef = useRef<Set<string>>(new Set());
  const [pendingReactionKeys, setPendingReactionKeys] = useState<Set<string>>(() => new Set());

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
  const isWideDesktop = useIsWideDesktop();

  const effectiveSettingsRoomId = settingsRoomId ?? roomSettingsRequest?.roomId ?? null;
  const showParticipants =
    !inboxOpen &&
    (rightPanel.kind === "participants" ||
      (rightPanel.kind === "none" && desktopParticipantsAuto && isWideDesktop));
  const showSearch = !inboxOpen && rightPanel.kind === "search";
  const showThread = !inboxOpen && rightPanel.kind === "thread";
  const showArtifact = !inboxOpen && rightPanel.kind === "artifact";

  const roomsQuery = useQuery({
    queryKey: fellowQueryKeys.messagingRooms,
    queryFn: () => fellowApi.messaging.listRooms(),
    staleTime: 10_000,
  });

  const rooms = useMemo(() => roomsQuery.data ?? [], [roomsQuery.data]);

  const routeRoomSummary = useMemo(
    () =>
      routeRoomId
        ? rooms.find((r) => r.publicId === routeRoomId) ??
          rooms.find((r) => r.id === routeRoomId) ??
          null
        : null,
    [routeRoomId, rooms],
  );

  // URL이 12자 publicId로 직접 열렸고 목록 캐시가 아직 비어 있을 때 한 번만 상세 조회로 내부 UUID를 복원합니다.
  const routeRoomFallbackQuery = useQuery({
    queryKey: fellowQueryKeys.messagingRoom(routeRoomId ?? "__none__"),
    queryFn: () => fellowApi.messaging.getRoom(routeRoomId!),
    enabled: Boolean(routeRoomId && !routeRoomSummary),
    staleTime: 10_000,
  });

  const activeRoomId = useMemo(() => {
    if (routeRoomId) {
      if (routeRoomSummary) return routeRoomSummary.id;
      if (routeRoomFallbackQuery.data) return routeRoomFallbackQuery.data.id;
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        routeRoomId,
      );
      return isUuid ? routeRoomId : null;
    }
    if (isDesktop && rooms.length > 0) {
      return rooms[0]!.id;
    }
    return null;
  }, [routeRoomId, routeRoomSummary, routeRoomFallbackQuery.data, isDesktop, rooms]);

  const activeRoomSummary = useMemo(
    () =>
      activeRoomId
        ? routeRoomSummary ?? rooms.find((r) => r.id === activeRoomId) ?? null
        : null,
    [activeRoomId, routeRoomSummary, rooms],
  );

  const isMobileHome = !isDesktop && !routeRoomId;
  useOverlayBackClose(!isDesktop && rightPanel.kind !== "none", () => {
    setRightPanel({ kind: "none" });
  });

  // 디렉터리 목록은 모바일 홈 요약, 그룹 참여자 패널 초대 영역 또는 방 설정 모달이 열릴 때 조회합니다.
  const directoryQuery = useQuery({
    queryKey: fellowQueryKeys.messagingDirectory,
    queryFn: () => fellowApi.messaging.directory(),
    staleTime: 30_000,
    enabled: Boolean(
      isMobileHome ||
        effectiveSettingsRoomId ||
        (showParticipants && activeRoomSummary?.kind === "group"),
    ),
  });

  const teamsQuery = useQuery({
    queryKey: fellowQueryKeys.teams,
    queryFn: () => fellowApi.teams.list(),
    staleTime: 60_000,
    enabled: isMobileHome,
  });

  const orgSummary = useMemo(() => {
    if (!directoryQuery.data && !teamsQuery.data) return null;
    return {
      memberCount: directoryQuery.data?.users.length ?? 0,
      agentCount: directoryQuery.data?.bots.length ?? 0,
      teamCount: teamsQuery.data?.items.length ?? 0,
    };
  }, [directoryQuery.data, teamsQuery.data]);

  const activeRoomIdRef = useRef<string | null>(activeRoomId);
  useEffect(() => {
    activeRoomIdRef.current = activeRoomId;
  }, [activeRoomId]);

  const roomDetailQuery = useQuery({
    queryKey: fellowQueryKeys.messagingRoom(activeRoomId ?? "__none__"),
    queryFn: () => fellowApi.messaging.getRoom(activeRoomId!),
    enabled: Boolean(activeRoomId),
    staleTime: 10_000,
  });

  const settingsRoomDetailQuery = useQuery({
    queryKey: fellowQueryKeys.messagingRoom(effectiveSettingsRoomId ?? "__none__"),
    queryFn: () => fellowApi.messaging.getRoom(effectiveSettingsRoomId!),
    enabled: Boolean(effectiveSettingsRoomId),
    staleTime: 10_000,
  });

  const messagesQuery = useQuery({
    queryKey: fellowQueryKeys.messagingMessages(activeRoomId ?? "__none__"),
    queryFn: () => fellowApi.messaging.listMessages(activeRoomId!, { limit: 50 }),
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

  const {
    activeLocalStream,
    activeFailedLocalSyncs,
    activeModelSelection,
    handleChangeModelSelection,
    startLocalTurn,
    handleCancelLocalTurn,
    handleRespondLocalApproval,
    handleRetryLocalSync,
  } = useLocalProviderTurns({
    activeRoomId,
    userId: user.id,
    userDisplayName: user.displayName,
    activeMessagesRef,
    optimisticSeqRef,
    setOptimisticIds,
    setExtraMessagesByRoom,
  });

  const latestSeqInActiveRoom = activeMessages[activeMessages.length - 1]?.seq ?? 0;

  const { socketStatus, sendTyping } = useMessagingRealtime({
    currentUserId: user.id,
    activeRoomId,
    activeRoomIdRef,
    activeMessagesRef,
    latestSeqInActiveRoom,
    rooms,
    optimisticIds,
    setExtraMessagesByRoom,
    setOptimisticIds,
    setBotStreamsByRoom,
    setTypingByRoom,
  });

  const resetContextMutation = useMutation({
    mutationFn: (roomId: string) => fellowApi.messaging.resetContext(roomId),
    onSuccess: (_res, roomId) => {
      void queryClient.invalidateQueries({ queryKey: fellowQueryKeys.messagingMessages(roomId) });
      void queryClient.invalidateQueries({ queryKey: fellowQueryKeys.messagingRoom(roomId) });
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
      const page = await fellowApi.messaging.listMessages(activeRoomId, {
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
    async (payload: SendMessageDraftPayload) => {
      if (!activeRoomId) return;

      // 데스크톱 bot_dm에서 로컬 프로바이더가 선택된 경우 서버 봇 대신 로컬 CLI를 실행합니다.
      const roomDetail = roomDetailQuery.data;
      const desktopBridge = getDesktopBridge();
      if (
        isLocalProvidersUiEnabled() &&
        roomDetail?.kind === "bot_dm" &&
        activeModelSelection.mode === "local" &&
        desktopBridge?.providers.runTurn
      ) {
        await startLocalTurn(generateUuid(), payload);
        return;
      }

      const clientMsgId = generateUuid();
      const currentList = activeMessagesRef.current;
      optimisticSeqRef.current += 1;
      const optimisticMsg = buildOptimisticUserMessage({
        id: clientMsgId,
        roomId: activeRoomId,
        seq: getNextOptimisticSeq(currentList, optimisticSeqRef.current),
        userId: user.id,
        userDisplayName: user.displayName,
        payload,
      });

      setOptimisticIds((prev) => new Set(prev).add(clientMsgId));
      setExtraMessagesByRoom((prev) => ({
        ...prev,
        [activeRoomId]: mergeMessagesBySeq(prev[activeRoomId] ?? [], [optimisticMsg]),
      }));

      try {
        const saved = await fellowApi.messaging.sendMessage(activeRoomId, {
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
        void queryClient.invalidateQueries({ queryKey: fellowQueryKeys.messagingRooms });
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
    [
      activeModelSelection.mode,
      activeRoomId,
      queryClient,
      roomDetailQuery.data,
      startLocalTurn,
      toast,
      user.displayName,
      user.id,
    ],
  );

  const patchMessageInCaches = useCallback(
    (
      roomId: string,
      messageId: string,
      updater: (msg: ChatMessageView) => ChatMessageView,
    ) => {
      queryClient.setQueryData<ChatMessagesPageView>(
        fellowQueryKeys.messagingMessages(roomId),
        (old) => {
          if (!old || !old.items.some((m) => m.id === messageId)) return old;
          return {
            ...old,
            items: old.items.map((m) => (m.id === messageId ? updater(m) : m)),
          };
        },
      );
      setExtraMessagesByRoom((prev) => {
        const list = prev[roomId];
        if (!list || !list.some((m) => m.id === messageId)) return prev;
        return {
          ...prev,
          [roomId]: list.map((m) => (m.id === messageId ? updater(m) : m)),
        };
      });
    },
    [queryClient],
  );

  const handleEditMessage = useCallback(
    async (messageId: string, bodyText: string): Promise<ChatMessageView> => {
      if (!activeRoomId) {
        throw new Error("선택된 대화방이 없어요.");
      }
      try {
        const updated = await fellowApi.messaging.editMessage(activeRoomId, messageId, {
          bodyText,
          bodyDoc: null,
        });
        patchMessageInCaches(activeRoomId, messageId, () => updated);
        void queryClient.invalidateQueries({ queryKey: fellowQueryKeys.messagingRooms });
        return updated;
      } catch (err) {
        toast.show({
          title: "메시지를 수정하지 못했어요",
          description: err instanceof Error ? err.message : undefined,
          color: "danger",
        });
        throw err;
      }
    },
    [activeRoomId, patchMessageInCaches, queryClient, toast],
  );

  const handleDeleteMessage = useCallback(
    (messageId: string) => {
      if (!activeRoomId) return;
      const roomId = activeRoomId;
      if (inFlightDeletesRef.current.has(messageId)) return;
      inFlightDeletesRef.current.add(messageId);
      void fellowApi.messaging
        .deleteMessage(roomId, messageId)
        .then(() => {
          patchMessageInCaches(roomId, messageId, (m) => ({
            ...m,
            deleted: true,
            bodyText: "",
            bodyDoc: null,
          }));
          void queryClient.invalidateQueries({
            queryKey: fellowQueryKeys.messagingMessages(roomId),
          });
          void queryClient.invalidateQueries({ queryKey: fellowQueryKeys.messagingRooms });
        })
        .catch((err) => {
          toast.show({
            title: "메시지를 삭제하지 못했어요",
            description: err instanceof Error ? err.message : undefined,
            color: "danger",
          });
        })
        .finally(() => {
          inFlightDeletesRef.current.delete(messageId);
        });
    },
    [activeRoomId, patchMessageInCaches, queryClient, toast],
  );

  const handleToggleReaction = useCallback(
    (messageId: string, emoji: string) => {
      if (!activeRoomId) return;
      const roomId = activeRoomId;
      const guardKey = `${roomId}:${messageId}:${emoji}`;
      if (inFlightReactionsRef.current.has(guardKey)) return;

      const targetMsg = activeMessagesRef.current.find((m) => m.id === messageId);
      if (!targetMsg) return;

      const { nextReactions, prevEntry, prevIndex } = applyOptimisticReactionToggle(
        targetMsg.reactions,
        emoji,
        user.id,
      );

      inFlightReactionsRef.current.add(guardKey);
      setPendingReactionKeys((prev) => {
        const next = new Set(prev);
        next.add(guardKey);
        return next;
      });

      patchMessageInCaches(roomId, messageId, (m) => ({ ...m, reactions: nextReactions }));

      void fellowApi.messaging
        .toggleReaction(roomId, messageId, emoji)
        .then((serverReactions) => {
          patchMessageInCaches(roomId, messageId, (m) => ({
            ...m,
            reactions: reconcileReactionsWithPending(
              serverReactions,
              m.reactions,
              messageId,
              emoji,
              inFlightReactionsRef.current,
              roomId,
            ),
          }));
        })
        .catch((err) => {
          patchMessageInCaches(roomId, messageId, (m) => ({
            ...m,
            reactions: rollbackSingleReaction(m.reactions, emoji, prevEntry, prevIndex),
          }));
          toast.show({
            title: "반응을 변경하지 못했어요",
            description: err instanceof Error ? err.message : undefined,
            color: "danger",
          });
        })
        .finally(() => {
          inFlightReactionsRef.current.delete(guardKey);
          setPendingReactionKeys((prev) => {
            if (!prev.has(guardKey)) return prev;
            const next = new Set(prev);
            next.delete(guardKey);
            return next;
          });
        });
    },
    [activeRoomId, patchMessageInCaches, toast, user.id],
  );

  const handleDecideApproval = useCallback(
    async (approvalId: string, decision: "approve" | "reject") => {
      setApprovalBusyId(approvalId);
      try {
        const updated = await fellowApi.messaging.decideApproval(approvalId, { decision });
        void queryClient.invalidateQueries({
          queryKey: fellowQueryKeys.messagingMessages(updated.roomId),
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
      toolCalls: mapLocalToolCalls(activeLocalStream.toolCalls),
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

  const activeRoomDetail = roomDetailQuery.data;
  const activeRoomType = activeRoomDetail ? resolveRoomPref(activeRoomDetail).roomType : undefined;
  const activeRoomTitle = activeRoomDetail?.title;
  const activeRoomKind = activeRoomDetail?.kind;

  useEffect(() => {
    if (!isDesktop || !activeRoomId || !activeRoomTitle) {
      setTopbarMeta(null);
      return;
    }
    const isChannel =
      activeRoomKind === "group" &&
      (activeRoomType === "channel_public" || activeRoomType === "channel_private" || !activeRoomType);
    const roomLabel = isChannel ? `# ${activeRoomTitle}` : activeRoomTitle;
    setTopbarMeta({
      activeRoomId,
      crumbs: [{ label: branding.name || "Fellow", to: "/" }, { label: roomLabel }],
      rightPanelOpen: showParticipants,
      rightPanelLabel: showParticipants ? "참여자 패널 닫기" : "참여자 패널 열기",
      onToggleRightPanel: () => {
        setDesktopParticipantsAuto(false);
        setRightPanel((prev) =>
          prev.kind === "participants" || (prev.kind === "none" && showParticipants)
            ? { kind: "none" }
            : { kind: "participants" },
        );
        setInboxOpen(false);
      },
      onOpenMore: () => setSettingsRoomId(activeRoomId),
      moreLabel: "대화 설정",
    });
    return () => {
      setTopbarMeta(null);
    };
  }, [
    isDesktop,
    activeRoomId,
    activeRoomTitle,
    activeRoomKind,
    activeRoomType,
    branding.name,
    showParticipants,
    setInboxOpen,
    setTopbarMeta,
  ]);

  // 모바일 /(routeRoomId === null) -> 워크스페이스 홈 허브
  if (!isDesktop && !routeRoomId) {
    return (
      <RoomListPane
        branding={branding}
        rooms={rooms}
        orgSummary={orgSummary}
        loading={roomsQuery.isLoading}
        selectedRoomId={null}
        onSelectRoom={(roomId) => {
          const summary = rooms.find((r) => r.id === roomId || r.publicId === roomId);
          if (summary) {
            setEntryReadSeqByRoom((prev) => ({ ...prev, [summary.id]: summary.lastReadSeq }));
          }
          void navigate({ to: "/messages/$roomId", params: { roomId: summary?.publicId ?? roomId } });
        }}
        onOpenNewRoom={(mode) => openNewRoom(mode ?? "dm")}
      />
    );
  }

  return (
    <div className="fellow-ws-split-view flex-1 min-w-0 min-h-0 h-full flex overflow-hidden">
      {!activeRoomId ? (
        <div className="flex-1 flex items-center justify-center p-10">
          {roomsQuery.isLoading ? (
            <Spinner size="s" label="대화방 준비 중" />
          ) : (
            <FellowEmptyState
              size="m"
              stage
              kind="unselected"
              title="대화방을 선택해 보세요"
              description="왼쪽 사이드바에서 채널, 그룹 또는 다이렉트 메시지를 선택하거나 새 대화를 시작할 수 있어요."
              actions={
                <Button
                  variant="outlined"
                  onClick={() => openNewRoom("channel")}
                >
                  새 대화 시작
                </Button>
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
              void navigate({ to: "/" });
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
            onEditMessage={handleEditMessage}
            onDeleteMessage={handleDeleteMessage}
            onToggleReaction={handleToggleReaction}
            pendingReactionKeys={pendingReactionKeys}
            onDecideApproval={(id, dec) => void handleDecideApproval(id, dec)}
            approvalBusyId={approvalBusyId}
            onTypingChange={(isTyping) => sendTyping(activeRoomId, isTyping)}
            onPreviewImage={setLightboxGallery}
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
              onPreviewImage={setLightboxGallery}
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
            void navigate({ to: "/" });
          }}
        />
      ) : null}

      <ImageLightbox
        gallery={lightboxGallery}
        onNavigate={setLightboxGallery}
        onClose={closeLightbox}
      />
    </div>
  );
}
