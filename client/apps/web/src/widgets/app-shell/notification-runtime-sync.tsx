import { useEffect, useMemo, useRef } from "react";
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
import {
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

const ROOM_ALERT_COOLDOWN_MS = 10_000;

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

function isWindowFocusedAndVisible(): boolean {
  if (typeof document === "undefined") return false;
  return document.visibilityState === "visible" && document.hasFocus();
}

/**
 * 인증된 모든 화면에서 동작하는 통합 알림·배지·효과음·Push 재동기화 브릿지입니다.
 * - 음소거되지 않은 방 미확인 수 + 받은함 미확인 수 -> App Badge + document.title `(N)`
 * - 부팅 및 포그라운드 복귀 시 Web Push 6시간 쿨다운 조용한 재동기화
 * - 단일 소유권 중복 방지: 웹/PWA에서 Web Push가 활성이면 OS 알림은 SW가 전담
 */
export function NotificationRuntimeSync({
  user,
  rooms,
  unreadNotificationCount,
  activeRoomId,
}: NotificationRuntimeSyncProps) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { subscribe } = useMessagingRealtimeContext();
  const prefsQuery = useMyPreferencesQuery();

  const notifyPrefs = useMemo(() => extractNotifyPrefs(prefsQuery.data), [prefsQuery.data]);
  const profilePrefs = useMemo(() => extractProfilePrefs(prefsQuery.data), [prefsQuery.data]);

  const roomsRef = useRef(rooms);
  const pathnameRef = useRef(pathname);
  const activeRoomIdRef = useRef(activeRoomId);
  const notifyPrefsRef = useRef(notifyPrefs);
  const timezoneRef = useRef(profilePrefs.timezone);
  const seenNotificationIdsRef = useRef<Set<string>>(new Set());
  const lastRoomAlertAtRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    roomsRef.current = rooms;
  }, [rooms]);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    activeRoomIdRef.current = activeRoomId;
  }, [activeRoomId]);

  useEffect(() => {
    notifyPrefsRef.current = notifyPrefs;
  }, [notifyPrefs]);

  useEffect(() => {
    timezoneRef.current = profilePrefs.timezone;
  }, [profilePrefs.timezone]);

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

  // 3) 실시간 WS 이벤트 평가 -> OS 알림(단일 소유권 중복 방지) + 효과음
  useEffect(() => {
    const handleEvent = (ev: MessagingWsEvent) => {
      const desktop = isDesktopRuntime();
      const swOwnsOsPush = !desktop && hasActiveLocalWebPushSubscription();
      const windowActive = isWindowFocusedAndVisible();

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

        const viewingThisRoom =
          windowActive &&
          (activeRoomIdRef.current === ev.roomId ||
            isPathnameViewingRoom(pathnameRef.current, ev.roomId, room?.publicId));

        if (!viewingThisRoom) {
          const nowMs = Date.now();
          const prevMs = lastRoomAlertAtRef.current.get(ev.roomId) ?? 0;
          const inCooldown = nowMs - prevMs < ROOM_ALERT_COOLDOWN_MS;
          if (evaluation.shouldNotify || evaluation.shouldPlaySound) {
            lastRoomAlertAtRef.current.set(ev.roomId, nowMs);
          }

          if (evaluation.shouldNotify && !swOwnsOsPush) {
            const title = room?.title
              ? isDirectMessage
                ? ev.message.senderName
                : `${room.title} · ${ev.message.senderName}`
              : ev.message.senderName;
            const body = ev.message.bodyText.trim() || "새 메시지가 도착했어요.";
            const targetRoomKey = room?.publicId ?? ev.roomId;
            void showOsNotification(
              {
                title,
                body,
                tag: `cowork:room:${ev.roomId}`,
                deepLinkPath: `/messages/${targetRoomKey}`,
                silent: inCooldown || !evaluation.shouldPlaySound,
                renotify: !inCooldown,
                bounce: !inCooldown,
              },
              (path) => {
                void navigate({ href: sanitizeDeepLinkPath(path) });
              },
            );
          }
          if (evaluation.shouldPlaySound && !inCooldown) {
            playNotificationChime();
          }
        }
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
                title: notice.title,
                body: notice.body,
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

    return subscribe(handleEvent);
  }, [navigate, subscribe, user.id]);

  return null;
}
