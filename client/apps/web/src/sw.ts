import { CacheableResponsePlugin } from "workbox-cacheable-response";
import { ExpirationPlugin } from "workbox-expiration";
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { CacheFirst } from "workbox-strategies";

interface WebPushPayload {
  title?: string;
  body?: string;
  tag?: string;
  deepLinkPath?: string | null;
  roomId?: string | null;
  roomPublicId?: string | null;
  unreadCount?: number;
  kind?: "chat_message" | "notification" | "test";
  icon?: string | null;
  silent?: boolean;
  renotify?: boolean;
}

interface ExtendedNotificationOptions extends NotificationOptions {
  renotify?: boolean;
}

interface SwWindowClient {
  url: string;
  focused?: boolean;
  visibilityState?: DocumentVisibilityState;
  focus(): Promise<SwWindowClient>;
  postMessage(message: unknown): void;
}

interface SwExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}

interface SwPushEvent extends SwExtendableEvent {
  data: {
    json(): unknown;
    text(): string;
  } | null;
}

interface SwNotificationEvent extends SwExtendableEvent {
  notification: {
    data?: {
      deepLinkPath?: string | null;
      roomId?: string | null;
      roomPublicId?: string | null;
      coalescedCount?: number;
    } | null;
    close(): void;
  };
}

interface SwExtendableMessageEvent extends SwExtendableEvent {
  data: unknown;
}

interface SwPushSubscriptionChangeEvent extends SwExtendableEvent {
  newSubscription?: PushSubscription | null;
  oldSubscription?: PushSubscription | null;
}

interface SwNavigatorWithBadge {
  setAppBadge?: (count?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
}

interface SwGlobalScope {
  __WB_MANIFEST: Array<string | { url: string; revision: string | null }>;
  location: Location;
  navigator: SwNavigatorWithBadge;
  registration: ServiceWorkerRegistration;
  clients: {
    matchAll(options?: {
      type?: "window" | "worker" | "sharedworker" | "all";
      includeUncontrolled?: boolean;
    }): Promise<SwWindowClient[]>;
    openWindow(url: string): Promise<SwWindowClient | null>;
  };
  skipWaiting(): Promise<void>;
  addEventListener(type: "message", listener: (event: SwExtendableMessageEvent) => void): void;
  addEventListener(type: "push", listener: (event: SwPushEvent) => void): void;
  addEventListener(type: "notificationclick", listener: (event: SwNotificationEvent) => void): void;
  addEventListener(
    type: "pushsubscriptionchange",
    listener: (event: SwPushSubscriptionChangeEvent) => void,
  ): void;
}

// ES 모듈 스코프에서만 self 타입을 SW 전역으로 좁혀 DOM lib와 충돌 없이 self.__WB_MANIFEST를 유지합니다.
const swSelf = self as unknown as SwGlobalScope;

cleanupOutdatedCaches();
precacheAndRoute((self as unknown as { __WB_MANIFEST: SwGlobalScope["__WB_MANIFEST"] }).__WB_MANIFEST);

// SPA 네비게이션 폴백 (서버 API · MCP · OAuth · 동적 manifest 경로 제외)
registerRoute(
  new NavigationRoute(createHandlerBoundToURL("index.html"), {
    denylist: [
      /^\/api\//,
      /^\/mcp/,
      /^\/\.well-known\//,
      /^\/oauth\/(token|register|revoke)$/,
      /^\/manifest\.webmanifest$/,
    ],
  }),
);

// 폰트 런타임 캐시 (CacheFirst · 1년)
registerRoute(
  ({ request, url }) => request.destination === "font" || /\.woff2$/i.test(url.pathname),
  new CacheFirst({
    cacheName: "cowork-fonts",
    plugins: [
      new ExpirationPlugin({
        maxEntries: 120,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
  }),
);

// WebP 이미지 런타임 캐시 (CacheFirst · 30일)
registerRoute(
  ({ url }) => /\.webp$/i.test(url.pathname),
  new CacheFirst({
    cacheName: "cowork-webp",
    plugins: [
      new ExpirationPlugin({
        maxEntries: 60,
        maxAgeSeconds: 60 * 60 * 24 * 30,
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
  }),
);

function sanitizeDeepLinkPath(raw: string | null | undefined, fallback = "/inbox"): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return fallback;
  }
  return trimmed;
}

function isViewingRoomPath(pathname: string, roomId?: string | null, roomPublicId?: string | null): boolean {
  const normalized = pathname.endsWith("/") && pathname.length > 1 ? pathname.slice(0, -1) : pathname;
  if (roomId && normalized === `/messages/${roomId}`) return true;
  if (roomPublicId && normalized === `/messages/${roomPublicId}`) return true;
  return false;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string | null {
  if (!buffer) return null;
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function applyAppBadge(unreadCount: number | undefined): Promise<void> {
  if (typeof unreadCount !== "number") return;
  if (!("setAppBadge" in swSelf.navigator)) return;
  try {
    if (unreadCount > 0) {
      await swSelf.navigator.setAppBadge?.(unreadCount);
    } else {
      await swSelf.navigator.clearAppBadge?.();
    }
  } catch {
    // 배지 API 미지원 또는 권한 거부 환경은 조용히 무시합니다.
  }
}

swSelf.addEventListener("message", (event) => {
  const data = event.data as { type?: string } | null;
  if (data && data.type === "SKIP_WAITING") {
    void swSelf.skipWaiting();
  }
});

swSelf.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload: WebPushPayload;
  try {
    payload = event.data.json() as WebPushPayload;
  } catch {
    try {
      payload = JSON.parse(event.data.text()) as WebPushPayload;
    } catch {
      return;
    }
  }

  const title = payload.title?.trim() || "Cowork";
  const body = payload.body ?? "";
  const tag = payload.tag?.trim() || undefined;
  const deepLinkPath = sanitizeDeepLinkPath(payload.deepLinkPath);
  const icon = payload.icon ?? "/brand/default-icon-192.png";

  event.waitUntil(
    (async () => {
      const windowClients = await swSelf.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      const isRoomFocused = windowClients.some((client) => {
        if (!client.focused || client.visibilityState !== "visible") return false;
        try {
          const url = new URL(client.url);
          if (url.origin !== swSelf.location.origin) return false;
          return isViewingRoomPath(url.pathname, payload.roomId, payload.roomPublicId);
        } catch {
          return false;
        }
      });

      if (isRoomFocused) {
        return;
      }

      let nextCount = 1;
      if (tag && payload.kind === "chat_message" && typeof swSelf.registration.getNotifications === "function") {
        try {
          const existing = await swSelf.registration.getNotifications({ tag });
          if (existing.length > 0) {
            const prevData = existing[0]?.data as { coalescedCount?: unknown } | undefined;
            const prevCount =
              typeof prevData?.coalescedCount === "number" && Number.isFinite(prevData.coalescedCount)
                ? Math.max(1, Math.floor(prevData.coalescedCount))
                : 1;
            nextCount = prevCount + 1;
          }
        } catch {
          // 기존 알림 조회 실패 시 단일 건으로 표시합니다.
        }
      }

      const displayTitle =
        payload.kind === "chat_message" && nextCount > 1 ? `${title} (${nextCount})` : title;
      const silent = Boolean(payload.silent);
      const renotify = silent ? false : (payload.renotify ?? true);

      await swSelf.registration.showNotification(displayTitle, {
        body,
        tag,
        icon,
        silent,
        renotify,
        data: {
          deepLinkPath,
          roomId: payload.roomId ?? null,
          roomPublicId: payload.roomPublicId ?? null,
          coalescedCount: nextCount,
        },
      } as ExtendedNotificationOptions);

      await applyAppBadge(payload.unreadCount);
    })(),
  );
});

swSelf.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const deepLinkPath = sanitizeDeepLinkPath(event.notification.data?.deepLinkPath);
  const targetUrl = new URL(deepLinkPath, swSelf.location.origin).toString();

  event.waitUntil(
    (async () => {
      const windowClients = await swSelf.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      const sameOriginClients = windowClients.filter((client) => {
        try {
          return new URL(client.url).origin === swSelf.location.origin;
        } catch {
          return false;
        }
      });

      const targetClient =
        sameOriginClients.find((client) => client.focused) ??
        sameOriginClients.find((client) => client.visibilityState === "visible") ??
        sameOriginClients[0];

      if (targetClient) {
        try {
          await targetClient.focus();
        } catch {
          // 포커스가 차단된 환경에서도 라우팅 메시지는 계속 전달합니다.
        }
        targetClient.postMessage({ type: "cowork:navigate", path: deepLinkPath });
        return;
      }

      await swSelf.clients.openWindow(targetUrl);
    })(),
  );
});

swSelf.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const configRes = await fetch("/api/v1/notifications/push/config", {
          method: "GET",
          credentials: "include",
        });
        if (!configRes.ok) return;
        const config = (await configRes.json()) as {
          enabled?: boolean;
          vapidPublicKey?: string | null;
        };
        if (!config.enabled || !config.vapidPublicKey) return;

        const subscription =
          event.newSubscription ??
          (await swSelf.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(config.vapidPublicKey),
          }));

        await fetch("/api/v1/notifications/push/subscriptions", {
          method: "PUT",
          credentials: "include",
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify({
            provider: "web_push",
            endpoint: subscription.endpoint,
            p256dh: arrayBufferToBase64Url(subscription.getKey("p256dh")),
            auth: arrayBufferToBase64Url(subscription.getKey("auth")),
            deviceLabel: "웹 브라우저 (자동 갱신)",
          }),
        });
      } catch {
        // 재구독 실패 시 다음 앱 복귀 시점의 quiet sync에서 재시도합니다.
      }
    })(),
  );
});
