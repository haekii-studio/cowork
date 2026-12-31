import type { DesktopBridge } from "@cowork/desktop-contract";
import { sanitizeDeepLinkPath } from "@/shared/lib/deep-link";
import { getDesktopBridge, isDesktopRuntime } from "./runtime";

export interface OsNotificationPayload {
  title: string;
  body: string;
  deepLinkPath?: string | null;
  tag?: string;
  icon?: string | null;
  silent?: boolean;
  renotify?: boolean;
  bounce?: boolean;
}

interface ExtendedNotificationOptions extends NotificationOptions {
  renotify?: boolean;
}

interface NavigatorWithBadge {
  setAppBadge?: (count?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
}

let baseDocumentTitle = typeof document !== "undefined" ? document.title : "Cowork";
let currentUnreadTitleCount = 0;

function applyDocumentTitle(): void {
  if (typeof document === "undefined") return;
  const safeBase = baseDocumentTitle.trim() || "Cowork";
  document.title = currentUnreadTitleCount > 0 ? `(${currentUnreadTitleCount}) ${safeBase}` : safeBase;
}

/**
 * 브랜딩 동기화가 document.title을 직접 덮어쓰지 않고 기본 제목만 갱신하도록 합니다.
 * 미확인 건수가 있으면 `(N) 기본 제목` 형식을 그대로 유지합니다.
 */
export function setBaseDocumentTitle(title: string): void {
  baseDocumentTitle = title.trim() || "Cowork";
  applyDocumentTitle();
}

/** 브라우저 탭 제목 앞 미확인 건수 `(N)` 접두사를 동기화합니다. */
export function setUnreadTitleCount(count: number): void {
  const safeCount = Number.isFinite(count) && count > 0 ? Math.min(99999, Math.floor(count)) : 0;
  currentUnreadTitleCount = safeCount;
  applyDocumentTitle();
}

export function getDesktopNotificationsBridge(): NonNullable<DesktopBridge["notifications"]> | null {
  return getDesktopBridge()?.notifications ?? null;
}

/** 방 진입·읽음 처리 시 해당 방의 로컬 OS 알림 카드(Electron 및 SW 알림센터)를 닫습니다. */
export async function closeRoomNotifications(
  roomId: string,
  roomPublicId?: string | null,
): Promise<void> {
  if (typeof window === "undefined" || !roomId) return;

  if (isDesktopRuntime()) {
    const notifications = getDesktopNotificationsBridge();
    try {
      await notifications?.clearRoom?.({ roomId });
      if (roomPublicId && roomPublicId !== roomId) {
        await notifications?.clearRoom?.({ roomId: roomPublicId });
      }
    } catch {
      // 데스크톱 알림 정리 실패는 흐름을 막지 않습니다.
    }
    return;
  }

  if ("serviceWorker" in navigator) {
    try {
      navigator.serviceWorker.controller?.postMessage({
        type: "cowork:close-room-notifications",
        roomId,
        roomPublicId: roomPublicId ?? null,
      });
    } catch {
      // SW 메시지 전달 실패는 무시합니다.
    }
  }
}

/** 앱 아이콘 배지(Electron Dock/Taskbar 및 웹/PWA Badging API)를 안전하게 동기화합니다. */
export function syncAppBadge(count: number): void {
  if (typeof window === "undefined") return;
  const safeCount = Number.isFinite(count) && count > 0 ? Math.min(99999, Math.floor(count)) : 0;

  if (isDesktopRuntime()) {
    const notifications = getDesktopNotificationsBridge();
    void notifications?.setBadgeCount({ count: safeCount }).catch(() => {
      // 미지원 플랫폼 또는 IPC 오류는 무시합니다.
    });
    return;
  }

  const nav = navigator as NavigatorWithBadge;
  try {
    if (safeCount > 0 && "setAppBadge" in nav && typeof nav.setAppBadge === "function") {
      void nav.setAppBadge(safeCount).catch(() => {
        // 배지 API 미허용 환경은 무시합니다.
      });
    } else if (safeCount === 0 && "clearAppBadge" in nav && typeof nav.clearAppBadge === "function") {
      void nav.clearAppBadge().catch(() => {
        // 배지 API 미허용 환경은 무시합니다.
      });
    }
  } catch {
    // 배지 API 호출 오류는 무시합니다.
  }
}

export function getBrowserNotificationPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return "unsupported";
  }
  return Notification.permission;
}

/** 사용자 제스처(버튼 클릭 등)에서만 호출해 브라우저 알림 권한을 요청합니다. */
export async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | "unsupported"
> {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return "unsupported";
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

/** 현재 웹 페이지가 HTTPS 또는 localhost 보안 컨텍스트인지 판별합니다. */
export function isSecureWebContext(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.isSecureContext);
}

export function isWebPushSupported(): boolean {
  if (typeof window === "undefined" || isDesktopRuntime()) return false;
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    typeof Notification !== "undefined"
  );
}

/** 외부 오디오 파일 없이 Web Audio API로 짧은 알림 효과음을 재생합니다. */
export function playNotificationChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();

    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(587.33, now);
    oscillator.frequency.exponentialRampToValueAtTime(880, now + 0.08);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

    oscillator.connect(gain);
    gain.connect(ctx.destination);

    oscillator.start(now);
    oscillator.stop(now + 0.25);
    oscillator.onended = () => {
      void ctx.close().catch(() => undefined);
    };
  } catch {
    // autoplay 차단 또는 오디오 장치 부재 환경은 조용히 무시합니다.
  }
}

/**
 * OS 알림을 발송합니다.
 * - Electron: DesktopBridge notifications.show() 위임
 * - 웹/PWA: permission === "granted"일 때 ServiceWorker showNotification 우선, 폴백으로 Notification 생성
 */
export async function showOsNotification(
  payload: OsNotificationPayload,
  onNavigate?: (path: string) => void,
): Promise<void> {
  if (typeof window === "undefined") return;
  const safePath = sanitizeDeepLinkPath(payload.deepLinkPath);

  if (isDesktopRuntime()) {
    const notifications = getDesktopNotificationsBridge();
    if (!notifications) return;
    try {
      await notifications.show({
        title: payload.title,
        body: payload.body,
        deepLinkPath: safePath,
        tag: payload.tag,
        silent: payload.silent,
        renotify: payload.renotify,
        bounce: payload.bounce,
      });
    } catch {
      // 데스크톱 알림 실패는 흐름을 막지 않습니다.
    }
    return;
  }

  if (getBrowserNotificationPermission() !== "granted") return;

  const icon = payload.icon ?? "/brand/default-icon-192.png";
  const silent = Boolean(payload.silent);
  const renotify = silent ? false : (payload.renotify ?? false);
  if ("serviceWorker" in navigator) {
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration && typeof registration.showNotification === "function") {
        await registration.showNotification(payload.title, {
          body: payload.body,
          tag: payload.tag,
          icon,
          silent,
          renotify,
          data: { deepLinkPath: safePath },
        } as ExtendedNotificationOptions);
        return;
      }
    } catch {
      // SW showNotification 실패 시 window Notification으로 폴백합니다.
    }
  }

  try {
    const notice = new Notification(payload.title, {
      body: payload.body,
      tag: payload.tag,
      icon,
      silent,
      renotify,
    } as ExtendedNotificationOptions);
    notice.onclick = () => {
      try {
        window.focus();
      } catch {
        // 창 포커스 실패 무시
      }
      if (onNavigate) {
        onNavigate(safePath);
      } else {
        window.location.assign(safePath);
      }
      notice.close();
    };
  } catch {
    // 브라우저 알림 생성 실패 무시
  }
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

export function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string | null {
  if (!buffer) return null;
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 현재 브라우저와 OS를 짧게 요약한 기기 라벨을 반환합니다. */
export function detectDeviceLabel(): string {
  if (typeof navigator === "undefined") return "웹 브라우저";
  const ua = navigator.userAgent;

  let browser = "브라우저";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/Whale\//i.test(ua)) browser = "Whale";
  else if (/OPR\//i.test(ua)) browser = "Opera";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Chrome\//i.test(ua)) browser = "Chrome";
  else if (/Safari\//i.test(ua)) browser = "Safari";

  let os = "기기";
  if (/Windows/i.test(ua)) os = "Windows";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  return `${browser} · ${os}`;
}
