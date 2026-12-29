import { useCallback, useEffect, type Dispatch, type RefObject, type SetStateAction } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@haekii-studio/ui-react";
import { clearActiveHostCredential } from "@/features/hosts";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import type {
  ChatMessageView,
  ChatMessagesPageView,
  ChatRoomSummaryView,
  MessagingWsEvent,
} from "@/shared/api/types";
import { mergeMessagesBySeq } from "./messaging-workspace-utils";
import type { LiveBotStreamState } from "./room-conversation-pane";
import { useMessagingSocket } from "./use-messaging-socket";

interface UseMessagingRealtimeOptions {
  currentUserId: string;
  activeRoomId: string | null;
  activeRoomIdRef: RefObject<string | null>;
  activeMessagesRef: RefObject<ChatMessageView[]>;
  latestSeqInActiveRoom: number;
  rooms: ReadonlyArray<ChatRoomSummaryView>;
  optimisticIds: ReadonlySet<string>;
  setExtraMessagesByRoom: Dispatch<SetStateAction<Record<string, ChatMessageView[]>>>;
  setOptimisticIds: Dispatch<SetStateAction<Set<string>>>;
  setBotStreamsByRoom: Dispatch<SetStateAction<Record<string, Record<string, LiveBotStreamState>>>>;
  setTypingByRoom: Dispatch<
    SetStateAction<Record<string, Record<string, { userId: string; displayName: string }>>>
  >;
}

/** 메시징 WebSocket 이벤트 처리, 재연결 보정, 읽음 동기화를 담당합니다. */
export function useMessagingRealtime({
  currentUserId,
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
}: UseMessagingRealtimeOptions) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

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
          if (activeRoomIdRef.current === ev.roomId && ev.message.senderUserId !== currentUserId) {
            void coworkApi.messaging.markRead(ev.roomId, ev.message.seq);
          }
          break;
        }
        case "message.updated": {
          queryClient.setQueryData<ChatMessagesPageView>(
            coworkQueryKeys.messagingMessages(ev.roomId),
            (old) => {
              if (!old || !old.items.some((m) => m.id === ev.message.id)) return old;
              return {
                ...old,
                items: old.items.map((m) => (m.id === ev.message.id ? ev.message : m)),
              };
            },
          );
          setExtraMessagesByRoom((prev) => {
            const list = prev[ev.roomId];
            if (!list || !list.some((m) => m.id === ev.message.id)) return prev;
            return {
              ...prev,
              [ev.roomId]: list.map((m) => (m.id === ev.message.id ? ev.message : m)),
            };
          });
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
          if (ev.deleted) {
            queryClient.removeQueries({ queryKey: coworkQueryKeys.messagingRoom(ev.roomId) });
            queryClient.removeQueries({ queryKey: coworkQueryKeys.messagingMessages(ev.roomId) });
            void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
            if (activeRoomIdRef.current === ev.roomId) {
              void navigate({ to: "/" });
            }
            break;
          }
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
                avatarShape: ev.botAvatarShape ?? null,
                avatarColor: ev.botAvatarColor ?? null,
                avatarUrl: ev.botAvatarUrl ?? null,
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
    [
      activeRoomIdRef,
      currentUserId,
      navigate,
      queryClient,
      setBotStreamsByRoom,
      setExtraMessagesByRoom,
      setOptimisticIds,
      setTypingByRoom,
      toast,
    ],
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
  }, [activeMessagesRef, activeRoomIdRef, optimisticIds, queryClient, setExtraMessagesByRoom]);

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

  return { socketStatus, sendTyping };
}
