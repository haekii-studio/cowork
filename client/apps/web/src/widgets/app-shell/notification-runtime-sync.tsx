import { useCallback, useEffect, useMemo, useRef } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
  extractNotifyPrefs,
  extractProfilePrefs,
  useMyPreferencesQuery,
} from "@/features/account";
import { useMessagingRealtimeContext } from "@/features/messaging";
import {
  evaluateNotificationDelivery,
  hasActiveLocalWebPushSubscription,
  syncPushSubscriptionQuietly,
} from "@/features/notifications";
import type { ChatRoomSummaryView, MessagingWsEvent, UserView } from "@/shared/api/types";
import { sanitizeDeepLinkPath } from "@/shared/lib/deep-link";
import { formatIsoDatesInText } from "@/shared/lib/format-date";
import {
  closeRoomNotifications,
  playNotificationChime,
  setUnreadTitleCount,
  showOsNotification,
  syncAppBadge,
} from "@/shared/platform/notification-adapter";
import { isDesktopRuntime } from "@/shared/platform/runtime";

interface NotificationRuntimeSyncProps {
  user: UserView;
  rooms: ReadonlyArray<ChatRoomSummaryView>;
  unreadNotificationCount: number;
  activeRoomId: string | null;
}

interface ClientRoomAlertItem {
  title: string;
  body: string;
}

interface ClientRoomAlertBuffer {
  items: ClientRoomAlertItem[];
  firstEnqueuedAtMs: number;
  burstTimer: number | null;
  cooldownTimer: number | null;
  shouldNotify: boolean;
  shouldPlaySound: boolean;
  deepLinkPath: string;
}

const IDLE_TIMEOUT_MS = 60_000;
const HEARTBEAT_INTERVAL_MS = 20_000;
const BURST_DEBOUNCE_MS = 2_000;
const MAX_BURST_WAIT_MS = 4_000;
const ROOM_ALERT_COOLDOWN_MS = 10_000;
const MAX_BUFFERED_ITEMS = 20;
const MAX_COALESCED_BODY_LENGTH = 120;

function isPathnameViewingRoom(
  pathname: string,
  roomId?: string | null,
  roomPublicId?: string | null,
): boolean {
  const normalized = pathname.endsWith("/") && pathname.length > 1 ? pathname.slice(0, -1) : pathname;
  if (roomId && normalized === `/messages/${roomId}`) return true;
  if (roomPublicId && normalized === `/messages/${roomPublicId}`) return true;
  return false;
}

function resolveEffectiveActiveRoom(
  activeRoomId: string | null,
  pathname: string,
  rooms: ReadonlyArray<ChatRoomSummaryView>,
): { roomId: string | null; roomPublicId: string | null } {
  if (activeRoomId) {
    const matched = rooms.find((r) => r.id === activeRoomId);
    return { roomId: activeRoomId, roomPublicId: matched?.publicId ?? null };
  }
  const normalized = pathname.endsWith("/") && pathname.length > 1 ? pathname.slice(0, -1) : pathname;
  if (normalized.startsWith("/messages/")) {
    const segment = normalized.slice("/messages/".length).split("/")[0] ?? "";
    if (segment) {
      const matched = rooms.find((r) => r.id === segment || r.publicId === segment);
      if (matched) {
        return { roomId: matched.id, roomPublicId: matched.publicId ?? null };
      }
    }
  }
  return { roomId: null, roomPublicId: null };
}

function isWindowFocusedAndVisible(): boolean {
  if (typeof document === "undefined") return false;
  return document.visibilityState === "visible" && document.hasFocus();
}

function detectClientDeviceKind(): "desktop" | "mobile" {
  if (isDesktopRuntime()) return "desktop";
  if (typeof navigator === "undefined") return "desktop";
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) return "mobile";
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    try {
      // 마우스/트랙패드를 병행하는 터치 노트북은 데스크톱으로 유지합니다.
      if (
        window.matchMedia("(pointer: coarse)").matches &&
        navigator.maxTouchPoints > 0 &&
        !window.matchMedia("(any-pointer: fine)").matches
      ) {
        return "mobile";
      }
    } catch {
      // matchMedia 미지원 환경은 데스크톱으로 보정합니다.
    }
  }
  return "desktop";
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  if (maxLen <= 3) return text.slice(0, maxLen);
  return `${text.slice(0, maxLen - 3)}...`;
}

function formatCoalescedClientAlert(items: ReadonlyArray<ClientRoomAlertItem>): {
  title: string;
  body: string;
} {
  if (items.length === 0) return { title: "", body: "" };
  const first = items[0]!;
  if (items.length === 1) return { title: first.title, body: first.body };

  const latest = items[items.length - 1]!;
  const title = `${latest.title} (${items.length})`;
  const nonEmptyBodies = items.map((item) => item.body.trim()).filter(Boolean);
  if (nonEmptyBodies.length === 0) return { title, body: "" };
  const latestBody = nonEmptyBodies[nonEmptyBodies.length - 1]!;
  if (nonEmptyBodies.length === 1) {
    return { title, body: truncateText(latestBody, MAX_COALESCED_BODY_LENGTH) };
  }
  const prevBody = nonEmptyBodies[nonEmptyBodies.length - 2]!;
  const sep = " / ";
  const combined = `${prevBody}${sep}${latestBody}`;
  if (combined.length <= MAX_COALESCED_BODY_LENGTH) {
    return { title, body: combined };
  }
  if (latestBody.length >= MAX_COALESCED_BODY_LENGTH) {
    return { title, body: truncateText(latestBody, MAX_COALESCED_BODY_LENGTH) };
  }
  const maxPrev = MAX_COALESCED_BODY_LENGTH - sep.length - latestBody.length;
  if (maxPrev >= 6) {
    return { title, body: `${truncateText(prevBody, maxPrev)}${sep}${latestBody}` };
  }
  return { title, body: latestBody };
}

/**
 * 인증된 모든 화면에서 동작하는 통합 알림·배지·효과음·Push 재동기화·활동 보고 브릿지입니다.
 * - 음소거되지 않은 방 미확인 수 + 받은함 미확인 수 -> App Badge + document.title `(N)`
 * - 60초 유휴 판정 + 20초 heartbeat -> `/ws/messages` `presence.activity` 보고
 * - 방 진입/읽음 시 로컬 알림센터 자동 정리 (SW / Electron IPC)
 * - 실시간 폴백(Electron 포함): 2초 버스트(4초 상한) + 10초 쿨다운 Trailing 1회 요약
 */
export function NotificationRuntimeSync({
  user,
  rooms,
  unreadNotificationCount,
  activeRoomId,
}: NotificationRuntimeSyncProps) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { socketStatus, sendActivity, subscribe, subscribeReconnect } =
    useMessagingRealtimeContext();
  const prefsQuery = useMyPreferencesQuery();

  const notifyPrefs = useMemo(() => extractNotifyPrefs(prefsQuery.data), [prefsQuery.data]);
  const profilePrefs = useMemo(() => extractProfilePrefs(prefsQuery.data), [prefsQuery.data]);
  const effectiveRoom = useMemo(
    () => resolveEffectiveActiveRoom(activeRoomId, pathname, rooms),
    [activeRoomId, pathname, rooms],
  );

  const roomsRef = useRef(rooms);
  const pathnameRef = useRef(pathname);
  const activeRoomIdRef = useRef(effectiveRoom.roomId);
  const effectiveRoomRef = useRef(effectiveRoom);
  const notifyPrefsRef = useRef(notifyPrefs);
  const timezoneRef = useRef(profilePrefs.timezone);
  const seenNotificationIdsRef = useRef<Set<string>>(new Set());
  const roomBuffersRef = useRef<Map<string, ClientRoomAlertBuffer>>(new Map());
  const deviceKindRef = useRef<"desktop" | "mobile">("desktop");
  const lastInteractionMsRef = useRef<number>(0);
  const lastReportedRef = useRef<{ active: boolean; roomId: string | null; sentAtMs: number }>({
    active: false,
    roomId: null,
    sentAtMs: 0,
  });
  const idleTimerRef = useRef<number | null>(null);

  useEffect(() => {
    roomsRef.current = rooms;
  }, [rooms]);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    activeRoomIdRef.current = effectiveRoom.roomId;
    effectiveRoomRef.current = effectiveRoom;
  }, [effectiveRoom]);

  useEffect(() => {
    notifyPrefsRef.current = notifyPrefs;
  }, [notifyPrefs]);

  useEffect(() => {
    timezoneRef.current = profilePrefs.timezone;
  }, [profilePrefs.timezone]);

  const cancelClientRoomAlert = useCallback((roomId: string) => {
    const buffer = roomBuffersRef.current.get(roomId);
    if (!buffer) return;
    if (buffer.burstTimer !== null) window.clearTimeout(buffer.burstTimer);
    if (buffer.cooldownTimer !== null) window.clearTimeout(buffer.cooldownTimer);
    roomBuffersRef.current.delete(roomId);
  }, []);

  const reportActivity = useCallback(
    (force: boolean) => {
      if (typeof window === "undefined") return;
      const run = (shouldForce: boolean) => {
        const nowMs = Date.now();
        const windowActive = isWindowFocusedAndVisible();
        const withinIdle = nowMs - lastInteractionMsRef.current < IDLE_TIMEOUT_MS;
        const active = windowActive && withinIdle;
        const roomId = active ? effectiveRoomRef.current.roomId : null;
        const prev = lastReportedRef.current;

        const changed = prev.active !== active || prev.roomId !== roomId;
        const heartbeatDue = active && nowMs - prev.sentAtMs >= HEARTBEAT_INTERVAL_MS;
        if (shouldForce || changed || heartbeatDue) {
          lastReportedRef.current = { active, roomId, sentAtMs: nowMs };
          sendActivity({
            activeRoomId: roomId,
            active,
            deviceKind: deviceKindRef.current,
          });
        }

        if (idleTimerRef.current !== null) {
          window.clearTimeout(idleTimerRef.current);
          idleTimerRef.current = null;
        }
        if (active) {
          const remaining = Math.max(0, IDLE_TIMEOUT_MS - (nowMs - lastInteractionMsRef.current));
          idleTimerRef.current = window.setTimeout(() => {
            run(false);
          }, remaining);
        }
      };
      run(force);
    },
    [sendActivity],
  );

  // 1) 배지 및 브라우저 탭 제목 `(N)` 실시간 동기화
  const totalUnread = useMemo(() => {
    const roomUnread = rooms.reduce((acc, room) => {
      if (room.muted || room.notifyMode === "mute") return acc;
      return acc + Math.max(0, room.unreadCount);
    }, 0);
    return roomUnread + Math.max(0, unreadNotificationCount);
  }, [rooms, unreadNotificationCount]);

  useEffect(() => {
    syncAppBadge(totalUnread);
    setUnreadTitleCount(totalUnread);
  }, [totalUnread]);

  // 2) 웹/PWA Web Push 조용한 재동기화 (권한 팝업 없음 · 6시간 쿨다운)
  useEffect(() => {
    if (isDesktopRuntime()) return;
    if (!prefsQuery.data) return;

    void syncPushSubscriptionQuietly(notifyPrefs.pushEnabled);

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void syncPushSubscriptionQuietly(notifyPrefsRef.current.pushEnabled);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [notifyPrefs.pushEnabled, prefsQuery.data]);

  // 3) 60초 유휴 판정 + 20초 heartbeat + 창 포커스/블러/가시성 동기화
  useEffect(() => {
    if (typeof window === "undefined") return;
    deviceKindRef.current = detectClientDeviceKind();
    lastInteractionMsRef.current = Date.now();

    const handleInteraction = () => {
      lastInteractionMsRef.current = Date.now();
      reportActivity(false);
    };

    const handleFocusOrVisible = () => {
      if (isWindowFocusedAndVisible()) {
        lastInteractionMsRef.current = Date.now();
        const currentRoom = effectiveRoomRef.current;
        if (currentRoom.roomId) {
          cancelClientRoomAlert(currentRoom.roomId);
          void closeRoomNotifications(currentRoom.roomId, currentRoom.roomPublicId);
        }
      }
      reportActivity(true);
    };

    const handleBlur = () => {
      reportActivity(true);
    };

    const interactionEvents = [
      "mousemove",
      "keydown",
      "pointerdown",
      "touchstart",
      "scroll",
    ] as const;
    for (const evt of interactionEvents) {
      window.addEventListener(evt, handleInteraction, { passive: true });
    }
    window.addEventListener("focus", handleFocusOrVisible);
    window.addEventListener("blur", handleBlur);
    document.addEventListener("visibilitychange", handleFocusOrVisible);

    const heartbeatTimer = window.setInterval(() => {
      reportActivity(false);
    }, HEARTBEAT_INTERVAL_MS);

    const unsubscribeReconnect = subscribeReconnect(() => {
      reportActivity(true);
    });

    reportActivity(true);

    return () => {
      for (const evt of interactionEvents) {
        window.removeEventListener(evt, handleInteraction);
      }
      window.removeEventListener("focus", handleFocusOrVisible);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("visibilitychange", handleFocusOrVisible);
      window.clearInterval(heartbeatTimer);
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      unsubscribeReconnect();
    };
  }, [cancelClientRoomAlert, reportActivity, subscribeReconnect]);

  // WS 최초 연결 완료 시 즉시 현재 활성·열람 방 상태를 서버에 동기화합니다.
  useEffect(() => {
    if (socketStatus === "open") {
      reportActivity(true);
    }
  }, [reportActivity, socketStatus]);

  // 열람 방 변경 시 즉시 활동 보고 및 로컬 알림센터 정리
  useEffect(() => {
    reportActivity(true);
    if (effectiveRoom.roomId && isWindowFocusedAndVisible()) {
      cancelClientRoomAlert(effectiveRoom.roomId);
      void closeRoomNotifications(effectiveRoom.roomId, effectiveRoom.roomPublicId);
    }
  }, [cancelClientRoomAlert, effectiveRoom.roomId, effectiveRoom.roomPublicId, reportActivity]);

  // 4) 실시간 WS 이벤트 평가 -> 2초 묶음(4초 상한) + 10초 쿨다운 Trailing 1회 요약 + 효과음
  useEffect(() => {
    const flushClientRoomBurst = (roomId: string) => {
      const buffer = roomBuffersRef.current.get(roomId);
      if (!buffer) return;
      buffer.burstTimer = null;

      const room = roomsRef.current.find((r) => r.id === roomId);
      const viewingThisRoom =
        isWindowFocusedAndVisible() &&
        (activeRoomIdRef.current === roomId ||
          isPathnameViewingRoom(pathnameRef.current, roomId, room?.publicId));
      if (viewingThisRoom || buffer.items.length === 0) {
        cancelClientRoomAlert(roomId);
        return;
      }

      const itemsSnapshot = [...buffer.items];
      const shouldNotify = buffer.shouldNotify;
      const shouldPlaySound = buffer.shouldPlaySound;
      const deepLinkPath = buffer.deepLinkPath;
      buffer.items = [];
      buffer.shouldNotify = false;
      buffer.shouldPlaySound = false;

      // 쿨다운 중에는 showOsNotification을 silent:true로 재호출하지 않고 만료 시 미확인 1회만 요약합니다.
      buffer.cooldownTimer = window.setTimeout(() => {
        const current = roomBuffersRef.current.get(roomId);
        if (!current) return;
        current.cooldownTimer = null;
        const latestRoom = roomsRef.current.find((r) => r.id === roomId);
        const stillViewing =
          isWindowFocusedAndVisible() &&
          (activeRoomIdRef.current === roomId ||
            isPathnameViewingRoom(pathnameRef.current, roomId, latestRoom?.publicId));
        if (stillViewing || current.items.length === 0) {
          roomBuffersRef.current.delete(roomId);
          return;
        }
        flushClientRoomBurst(roomId);
      }, ROOM_ALERT_COOLDOWN_MS);

      const desktop = isDesktopRuntime();
      const swOwnsOsPush = !desktop && hasActiveLocalWebPushSubscription();
      if (shouldNotify && !swOwnsOsPush) {
        const formatted = formatCoalescedClientAlert(itemsSnapshot);
        void showOsNotification(
          {
            title: formatted.title,
            body: formatted.body,
            tag: `cowork:room:${roomId}`,
            deepLinkPath,
            silent: !shouldPlaySound,
            renotify: true,
            bounce: true,
          },
          (path) => {
            void navigate({ href: sanitizeDeepLinkPath(path) });
          },
        );
      }
      if (shouldPlaySound) {
        playNotificationChime();
      }
    };

    const handleEvent = (ev: MessagingWsEvent) => {
      const desktop = isDesktopRuntime();
      const swOwnsOsPush = !desktop && hasActiveLocalWebPushSubscription();
      const windowActive = isWindowFocusedAndVisible();

      if (ev.type === "read.updated" && ev.userId === user.id) {
        const room = roomsRef.current.find((r) => r.id === ev.roomId);
        cancelClientRoomAlert(ev.roomId);
        void closeRoomNotifications(ev.roomId, room?.publicId);
        return;
      }

      if (ev.type === "message.created" || ev.type === "bot.done") {
        if (ev.type === "message.created" && ev.message.senderUserId === user.id) return;
        const room = roomsRef.current.find((r) => r.id === ev.roomId);
        const isDirectMessage = room?.kind === "dm" || room?.kind === "bot_dm";
        const isMention = ev.message.mentions.some((m) => m.kind === "user" && m.id === user.id);

        // 그룹 방 @멘션은 서버가 notification.created를 함께 보내므로 여기서 중복 발송하지 않습니다.
        if (!isDirectMessage && isMention) return;

        const evaluation = evaluateNotificationDelivery({
          prefs: notifyPrefsRef.current,
          timezone: timezoneRef.current,
          roomNotifyMode: room?.notifyMode,
          roomMuted: room?.muted,
          isDirectMessage,
          isMention,
          bodyText: ev.message.bodyText,
        });
        if (!evaluation.shouldNotify && !evaluation.shouldPlaySound) return;

        const viewingThisRoom =
          windowActive &&
          (activeRoomIdRef.current === ev.roomId ||
            isPathnameViewingRoom(pathnameRef.current, ev.roomId, room?.publicId));
        if (viewingThisRoom) {
          cancelClientRoomAlert(ev.roomId);
          return;
        }

        const title = room?.title
          ? isDirectMessage
            ? ev.message.senderName
            : `${room.title} · ${ev.message.senderName}`
          : ev.message.senderName;
        const body = ev.message.bodyText.trim() || "새 메시지가 도착했어요.";
        const targetRoomKey = room?.publicId ?? ev.roomId;
        const nowMs = Date.now();

        let buffer = roomBuffersRef.current.get(ev.roomId);
        if (!buffer) {
          buffer = {
            items: [],
            firstEnqueuedAtMs: nowMs,
            burstTimer: null,
            cooldownTimer: null,
            shouldNotify: false,
            shouldPlaySound: false,
            deepLinkPath: `/messages/${targetRoomKey}`,
          };
          roomBuffersRef.current.set(ev.roomId, buffer);
        }

        if (buffer.items.length === 0) {
          buffer.firstEnqueuedAtMs = nowMs;
        }
        buffer.items.push({ title, body });
        if (buffer.items.length > MAX_BUFFERED_ITEMS) {
          buffer.items.splice(0, buffer.items.length - MAX_BUFFERED_ITEMS);
        }
        buffer.shouldNotify = buffer.shouldNotify || evaluation.shouldNotify;
        buffer.shouldPlaySound = buffer.shouldPlaySound || evaluation.shouldPlaySound;
        buffer.deepLinkPath = `/messages/${targetRoomKey}`;

        if (buffer.cooldownTimer !== null) {
          return;
        }

        if (buffer.burstTimer !== null) {
          window.clearTimeout(buffer.burstTimer);
        }
        const remainingMaxWait = Math.max(0, buffer.firstEnqueuedAtMs + MAX_BURST_WAIT_MS - nowMs);
        const delayMs = Math.min(BURST_DEBOUNCE_MS, remainingMaxWait);
        buffer.burstTimer = window.setTimeout(() => {
          flushClientRoomBurst(ev.roomId);
        }, delayMs);
        return;
      }

      if (ev.type === "notification.created") {
        const notice = ev.notification;
        if (seenNotificationIdsRef.current.has(notice.id)) return;
        seenNotificationIdsRef.current.add(notice.id);
        if (seenNotificationIdsRef.current.size > 100) {
          const first = seenNotificationIdsRef.current.values().next().value;
          if (first) seenNotificationIdsRef.current.delete(first);
        }

        const isApproval = notice.title.includes("승인 요청");
        const evaluation = evaluateNotificationDelivery({
          prefs: notifyPrefsRef.current,
          timezone: timezoneRef.current,
          isApproval,
          isMention: !isApproval,
          bodyText: notice.body,
        });

        const safePath = sanitizeDeepLinkPath(notice.deepLinkPath);
        const viewingTarget =
          windowActive &&
          (pathnameRef.current === safePath ||
            pathnameRef.current === `${safePath}/`);

        if (!viewingTarget) {
          if (evaluation.shouldNotify && !swOwnsOsPush) {
            void showOsNotification(
              {
                title: formatIsoDatesInText(notice.title),
                body: formatIsoDatesInText(notice.body),
                tag: `cowork:notif:${notice.id}`,
                deepLinkPath: safePath,
                silent: !evaluation.shouldPlaySound,
                renotify: true,
                bounce: true,
              },
              (path) => {
                void navigate({ href: sanitizeDeepLinkPath(path) });
              },
            );
          }
          if (evaluation.shouldPlaySound) {
            playNotificationChime();
          }
        }
      }
    };

    const unsubscribe = subscribe(handleEvent);
    const buffersMap = roomBuffersRef.current;
    return () => {
      unsubscribe();
      for (const buffer of buffersMap.values()) {
        if (buffer.burstTimer !== null) window.clearTimeout(buffer.burstTimer);
        if (buffer.cooldownTimer !== null) window.clearTimeout(buffer.cooldownTimer);
      }
      buffersMap.clear();
    };
  }, [cancelClientRoomAlert, navigate, subscribe, user.id]);

  return null;
}
