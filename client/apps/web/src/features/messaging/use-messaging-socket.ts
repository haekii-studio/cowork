import { useCallback, useEffect, useRef, useState } from "react";
import { fellowApi } from "@/shared/api/fellow-api";
import {
  getActiveHostRuntime,
  resolveWsUrl,
  subscribeActiveHostRuntime,
} from "@/shared/api/host-connection";
import { ProblemDetailsError } from "@/shared/api/http";
import type { MessagingWsEvent } from "@/shared/api/types";
import { isDesktopRuntime } from "@/shared/platform/runtime";

export type MessagingSocketStatus = "connecting" | "open" | "reconnecting";

interface UseMessagingSocketOptions {
  enabled?: boolean;
  onEvent: (event: MessagingWsEvent) => void;
  onReconnect?: () => void;
  onSessionRevoked?: () => void;
}

/**
 * 탭당 단일 WebSocket(/ws/messages) 연결을 유지하고
 * 지수 백오프 재연결 · 25초 핑 · 재연결 콜백 · 원격 세션 폐기(4002)를 처리합니다.
 */
export function useMessagingSocket({
  enabled = true,
  onEvent,
  onReconnect,
  onSessionRevoked,
}: UseMessagingSocketOptions) {
  const [status, setStatus] = useState<MessagingSocketStatus>("connecting");
  const [hostConnectionId, setHostConnectionId] = useState<string | null>(
    () => getActiveHostRuntime().connectionId,
  );
  const wsRef = useRef<WebSocket | null>(null);
  const onEventRef = useRef(onEvent);
  const onReconnectRef = useRef(onReconnect);
  const onSessionRevokedRef = useRef(onSessionRevoked);

  useEffect(() => {
    return subscribeActiveHostRuntime(() => {
      setHostConnectionId(getActiveHostRuntime().connectionId);
    });
  }, []);

  useEffect(() => {
    onEventRef.current = onEvent;
    onReconnectRef.current = onReconnect;
    onSessionRevokedRef.current = onSessionRevoked;
  }, [onEvent, onReconnect, onSessionRevoked]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    let disposed = false;
    let attempt = 0;
    let everConnected = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const clearTimers = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
    };

    const connect = () => {
      if (disposed) return;
      setStatus(everConnected ? "reconnecting" : "connecting");

      const openSocket = (ticket?: string) => {
        if (disposed) return;
        const url = resolveWsUrl("/ws/messages", ticket);

        let ws: WebSocket;
        try {
          ws = new WebSocket(url);
        } catch {
          scheduleReconnect();
          return;
        }
        wsRef.current = ws;

        ws.addEventListener("open", () => {
          if (disposed) {
            ws.close();
            return;
          }
          const wasReconnect = everConnected;
          everConnected = true;
          attempt = 0;
          setStatus("open");
          if (wasReconnect) {
            onReconnectRef.current?.();
          }
          pingTimer = window.setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: "ping" }));
            }
          }, 25_000);
        });

        ws.addEventListener("message", (ev) => {
          if (typeof ev.data !== "string") return;
          try {
            const parsed = JSON.parse(ev.data) as MessagingWsEvent;
            if (parsed && typeof parsed.type === "string") {
              onEventRef.current(parsed);
            }
          } catch {
            // 잘못된 프레임은 무시합니다.
          }
        });

        ws.addEventListener("close", (ev) => {
          clearTimers();
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          if (disposed || ev.code === 4001) return;
          if (ev.code === 4002) {
            onSessionRevokedRef.current?.();
            return;
          }
          scheduleReconnect();
        });

        ws.addEventListener("error", () => {
          // close 이벤트에서 재연결을 일괄 처리합니다.
        });
      };

      if (!isDesktopRuntime()) {
        openSocket();
        return;
      }

      const runtime = getActiveHostRuntime();
      if (!runtime.connectionId || !runtime.accessToken) {
        return;
      }

      void fellowApi.auth
        .issueWsTicket()
        .then((issued) => {
          openSocket(issued.ticket);
        })
        .catch((err: unknown) => {
          if (disposed) return;
          if (err instanceof ProblemDetailsError && err.status === 401) {
            onSessionRevokedRef.current?.();
            return;
          }
          scheduleReconnect();
        });
    };

    const scheduleReconnect = () => {
      if (disposed) return;
      setStatus("reconnecting");
      const delay = Math.min(15_000, 1000 * Math.pow(2, attempt));
      attempt = Math.min(attempt + 1, 5);
      reconnectTimer = window.setTimeout(connect, delay);
    };

    connect();

    return () => {
      disposed = true;
      clearTimers();
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [enabled, hostConnectionId]);

  const sendFrame = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const sendTyping = useCallback(
    (roomId: string, isTyping: boolean) => {
      sendFrame({ type: "typing", roomId, isTyping });
    },
    [sendFrame],
  );

  const sendRead = useCallback(
    (roomId: string, seq: number) => {
      sendFrame({ type: "room.read", roomId, seq });
    },
    [sendFrame],
  );

  const sendActivity = useCallback(
    (payload: {
      activeRoomId: string | null;
      active: boolean;
      deviceKind: "desktop" | "mobile";
    }) => {
      sendFrame({
        type: "presence.activity",
        activeRoomId: payload.activeRoomId,
        active: payload.active,
        deviceKind: payload.deviceKind,
      });
    },
    [sendFrame],
  );

  return { status, sendTyping, sendRead, sendActivity };
}
