import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@haekii-studio/ui-react";
import { clearActiveHostCredential } from "@/features/hosts";
import { fellowQueryKeys } from "@/shared/api/fellow-api";
import { triggerPwaUpdateCheck } from "@/shared/platform/pwa-runtime-store";
import type {
  ChatRoomDetailView,
  ChatRoomSummaryView,
  MessagingDirectoryView,
  MessagingWsEvent,
  UserView,
} from "@/shared/api/types";
import { useMessagingSocket, type MessagingSocketStatus } from "./use-messaging-socket";

export type MessagingEventListener = (event: MessagingWsEvent) => void;
export type MessagingReconnectListener = () => void;

export interface MessagingRealtimeContextValue {
  socketStatus: MessagingSocketStatus;
  sendTyping: (roomId: string, isTyping: boolean) => void;
  sendRead: (roomId: string, seq: number) => void;
  sendActivity: (payload: {
    activeRoomId: string | null;
    active: boolean;
    deviceKind: "desktop" | "mobile";
  }) => void;
  subscribe: (listener: MessagingEventListener) => () => void;
  subscribeReconnect: (listener: MessagingReconnectListener) => () => void;
}

const MessagingRealtimeContext = createContext<MessagingRealtimeContextValue | null>(null);

interface MessagingRealtimeProviderProps {
  enabled?: boolean;
  children: ReactNode;
}

/**
 * 인증된 모든 화면(워크스페이스 · 받은함 · 앱 · 계정 · 관리자)에서
 * 단일 `/ws/messages` 연결을 공유하는 경량 실시간 컨텍스트입니다.
 * Tiptap/lowlight가 포함된 MessagingWorkspace 번들과 분리해 초기 번들 유입을 막습니다.
 */
export function MessagingRealtimeProvider({
  enabled = true,
  children,
}: MessagingRealtimeProviderProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const eventListenersRef = useRef<Set<MessagingEventListener>>(new Set());
  const reconnectListenersRef = useRef<Set<MessagingReconnectListener>>(new Set());

  const handleWsEvent = useCallback(
    (ev: MessagingWsEvent) => {
      switch (ev.type) {
        case "message.created":
        case "bot.done": {
          void queryClient.invalidateQueries({ queryKey: fellowQueryKeys.messagingRooms });
          break;
        }
        case "room.updated": {
          if (ev.deleted) {
            queryClient.removeQueries({ queryKey: fellowQueryKeys.messagingRoom(ev.roomId) });
            queryClient.removeQueries({ queryKey: fellowQueryKeys.messagingMessages(ev.roomId) });
          }
          void queryClient.invalidateQueries({ queryKey: fellowQueryKeys.messagingRooms });
          break;
        }
        case "notification.created": {
          void queryClient.invalidateQueries({ queryKey: fellowQueryKeys.notificationsListRoot });
          break;
        }
        case "presence.changed": {
          queryClient.setQueryData<ChatRoomSummaryView[]>(
            fellowQueryKeys.messagingRooms,
            (prev) =>
              prev?.map((room) =>
                room.peerUserId === ev.userId
                  ? { ...room, peerPresenceStatus: ev.presenceStatus }
                  : room,
              ),
          );
          queryClient.setQueryData<MessagingDirectoryView>(
            fellowQueryKeys.messagingDirectory,
            (prev) =>
              prev
                ? {
                    ...prev,
                    users: prev.users.map((u) =>
                      u.id === ev.userId ? { ...u, presenceStatus: ev.presenceStatus } : u,
                    ),
                  }
                : prev,
          );
          queryClient.setQueryData<UserView[]>(fellowQueryKeys.users, (prev) =>
            prev?.map((u) =>
              u.id === ev.userId ? { ...u, presenceStatus: ev.presenceStatus } : u,
            ),
          );
          queryClient.setQueriesData<ChatRoomDetailView>(
            { queryKey: ["messaging", "room"] },
            (prev) => {
              if (!prev) return prev;
              const matchesPeer = prev.peerUserId === ev.userId;
              const matchesMember = prev.members.some((m) => m.userId === ev.userId);
              if (!matchesPeer && !matchesMember) return prev;
              return {
                ...prev,
                ...(matchesPeer ? { peerPresenceStatus: ev.presenceStatus } : {}),
                members: prev.members.map((m) =>
                  m.userId === ev.userId ? { ...m, presenceStatus: ev.presenceStatus } : m,
                ),
              };
            },
          );
          break;
        }
      }

      for (const listener of eventListenersRef.current) {
        listener(ev);
      }
    },
    [queryClient],
  );

  const handleWsReconnect = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: fellowQueryKeys.messagingRooms });
    void queryClient.invalidateQueries({ queryKey: fellowQueryKeys.notificationsListRoot });
    // 서버 재배포 직후 소켓 재연결 시점에 짧은 지연(1.5초) 후 새 서비스 워커를 즉시 점검합니다.
    triggerPwaUpdateCheck({ delayMs: 1_500 });
    for (const listener of reconnectListenersRef.current) {
      listener();
    }
  }, [queryClient]);

  const handleSessionRevoked = useCallback(() => {
    void clearActiveHostCredential();
    queryClient.removeQueries({ queryKey: fellowQueryKeys.me });
    toast.show({
      title: "다른 기기에서 현재 기기가 로그아웃되었어요.",
      description: "다시 로그인해 주세요.",
      color: "warning",
    });
    void navigate({ to: "/login" });
  }, [navigate, queryClient, toast]);

  const { status: socketStatus, sendTyping, sendRead, sendActivity } = useMessagingSocket({
    enabled,
    onEvent: handleWsEvent,
    onReconnect: handleWsReconnect,
    onSessionRevoked: handleSessionRevoked,
  });

  const subscribe = useCallback((listener: MessagingEventListener) => {
    eventListenersRef.current.add(listener);
    return () => {
      eventListenersRef.current.delete(listener);
    };
  }, []);

  const subscribeReconnect = useCallback((listener: MessagingReconnectListener) => {
    reconnectListenersRef.current.add(listener);
    return () => {
      reconnectListenersRef.current.delete(listener);
    };
  }, []);

  const value = useMemo<MessagingRealtimeContextValue>(
    () => ({
      socketStatus,
      sendTyping,
      sendRead,
      sendActivity,
      subscribe,
      subscribeReconnect,
    }),
    [socketStatus, sendTyping, sendRead, sendActivity, subscribe, subscribeReconnect],
  );

  return (
    <MessagingRealtimeContext.Provider value={value}>
      {children}
    </MessagingRealtimeContext.Provider>
  );
}

export function useMessagingRealtimeContext(): MessagingRealtimeContextValue {
  const ctx = useContext(MessagingRealtimeContext);
  if (!ctx) {
    throw new Error("MessagingRealtimeProvider 내부에서만 useMessagingRealtimeContext를 사용할 수 있어요.");
  }
  return ctx;
}
