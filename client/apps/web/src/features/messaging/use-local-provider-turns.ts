import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@haekii-studio/ui-react";
import {
  addLocalTurnObserver,
  clearLocalStream,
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
} from "@/features/local-providers";
import { fellowApi, fellowQueryKeys } from "@/shared/api/fellow-api";
import type { ChatMessageView } from "@/shared/api/types";
import { getDesktopBridge, isLocalProvidersUiEnabled } from "@/shared/platform/runtime";
import {
  buildLocalFallbackBotMessage,
  buildOptimisticUserMessage,
  getNextOptimisticSeq,
  mergeMessagesBySeq,
  type LocalTurnMeta,
  type SendMessageDraftPayload,
} from "./messaging-workspace-utils";

interface UseLocalProviderTurnsOptions {
  activeRoomId: string | null;
  userId: string;
  userDisplayName: string;
  activeMessagesRef: RefObject<ChatMessageView[]>;
  optimisticSeqRef: RefObject<number>;
  setOptimisticIds: Dispatch<SetStateAction<Set<string>>>;
  setExtraMessagesByRoom: Dispatch<SetStateAction<Record<string, ChatMessageView[]>>>;
}

/** 데스크톱 로컬 프로바이더 턴 실행 · 승인 · 호스트 스레드 동기화를 관리합니다. */
export function useLocalProviderTurns({
  activeRoomId,
  userId,
  userDisplayName,
  activeMessagesRef,
  optimisticSeqRef,
  setOptimisticIds,
  setExtraMessagesByRoom,
}: UseLocalProviderTurnsOptions) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [modelSelectionByRoom, setModelSelectionByRoom] = useState<
    Record<string, ComposerModelSelection>
  >({});
  const localTurnMetaRef = useRef<Map<string, LocalTurnMeta>>(new Map());

  const activeLocalStream = useLocalStreamForRoom(activeRoomId);
  const activeFailedLocalSyncs = useFailedLocalSyncsForRoom(activeRoomId);

  const activeModelSelection: ComposerModelSelection = useMemo(() => {
    if (!activeRoomId || !isLocalProvidersUiEnabled()) return { mode: "server" };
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
        const res = await fellowApi.messaging.syncLocalRun(item.roomId, {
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
        void queryClient.invalidateQueries({ queryKey: fellowQueryKeys.messagingRooms });
      } catch (err) {
        const errorMessage =
          err instanceof Error ? err.message : "호스트 서버와 통신할 수 없어요.";
        enqueueFailedLocalSync({ ...item, errorMessage });
        const fallbackBotId = tempBotMsgId ?? `local-run-bot:${item.runId}`;
        setOptimisticIds((prev) => {
          if (!prev.has(fallbackBotId)) return prev;
          const next = new Set(prev);
          next.delete(fallbackBotId);
          return next;
        });
        setExtraMessagesByRoom((prev) => {
          const existing = prev[item.roomId] ?? [];
          if (existing.some((m) => m.id === fallbackBotId)) return prev;
          optimisticSeqRef.current += 1;
          const localReplyMsg = buildLocalFallbackBotMessage({
            id: fallbackBotId,
            item,
            seq: getNextOptimisticSeq(existing, optimisticSeqRef.current),
          });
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
    [optimisticSeqRef, queryClient, setExtraMessagesByRoom, setOptimisticIds, toast],
  );

  useEffect(() => {
    if (!isLocalProvidersUiEnabled()) return;
    return addLocalTurnObserver((event) => {
      if (event.type === "completed") {
        const meta = localTurnMetaRef.current.get(event.runId);
        if (!meta) return;
        localTurnMetaRef.current.delete(event.runId);
        const tempBotMsgId = `local-run-bot:${event.runId}`;
        const syncItem: FailedLocalSyncItem = {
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
        };
        // 스트림 말풍선을 지우기 전에 동일 clientMsgId 낙관적 봇 메시지를 먼저 넣어 깜박임을 없앱니다.
        setOptimisticIds((prev) => new Set(prev).add(tempBotMsgId));
        setExtraMessagesByRoom((prev) => {
          const existing = prev[meta.roomId] ?? [];
          if (existing.some((m) => m.id === tempBotMsgId)) return prev;
          optimisticSeqRef.current += 1;
          const optimisticBotMsg = buildLocalFallbackBotMessage({
            id: tempBotMsgId,
            item: syncItem,
            seq: getNextOptimisticSeq(existing, optimisticSeqRef.current),
          });
          return {
            ...prev,
            [meta.roomId]: mergeMessagesBySeq(existing, [optimisticBotMsg]),
          };
        });
        clearLocalStream(meta.roomId, event.runId);
        void persistCompletedLocalTurn(syncItem, meta.tempUserMsgId, tempBotMsgId);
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
  }, [
    optimisticSeqRef,
    persistCompletedLocalTurn,
    setExtraMessagesByRoom,
    setOptimisticIds,
    toast,
  ]);

  const startLocalTurn = useCallback(
    async (runId: string, payload: SendMessageDraftPayload) => {
      const desktopBridge = getDesktopBridge();
      if (
        !activeRoomId ||
        activeModelSelection.mode !== "local" ||
        !desktopBridge?.providers.runTurn
      ) {
        return;
      }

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

      const tempUserMsgId = `local-run-user:${runId}`;
      const currentList = activeMessagesRef.current;
      optimisticSeqRef.current += 1;
      const optimisticUserMsg = buildOptimisticUserMessage({
        id: tempUserMsgId,
        roomId: activeRoomId,
        seq: getNextOptimisticSeq(currentList, optimisticSeqRef.current),
        userId,
        userDisplayName,
        payload,
      });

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
    },
    [
      activeMessagesRef,
      activeModelSelection,
      activeRoomId,
      optimisticSeqRef,
      setExtraMessagesByRoom,
      setOptimisticIds,
      toast,
      userDisplayName,
      userId,
    ],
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
      void persistCompletedLocalTurn(
        item,
        `local-run-user:${item.runId}`,
        `local-run-bot:${item.runId}`,
      );
    },
    [persistCompletedLocalTurn],
  );

  return {
    activeLocalStream,
    activeFailedLocalSyncs,
    activeModelSelection,
    handleChangeModelSelection,
    startLocalTurn,
    handleCancelLocalTurn,
    handleRespondLocalApproval,
    handleRetryLocalSync,
  };
}
