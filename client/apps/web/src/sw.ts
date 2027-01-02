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

interface SwFetchEvent extends SwExtendableEvent {
  request: Request;
  respondWith(response: Response | Promise<Response>): void;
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
  addEventListener(type: "fetch", listener: (event: SwFetchEvent) => void): void;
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
      /^\/share-target$/,
    ],
  }),
);

// 폰트 런타임 캐시 (CacheFirst · 1년)
registerRoute(
  ({ request, url }) => request.destination === "font" || /\.woff2$/i.test(url.pathname),
  new CacheFirst({
    cacheName: "fellow-fonts",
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
    cacheName: "fellow-webp",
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

const SHARE_TARGET_CACHE = "fellow-share-target-v1";
const MAX_SHARED_FILES = 10;
const MAX_SHARED_FILE_BYTES = 25 * 1024 * 1024;
const MAX_SHARED_TEXT_LEN = 4000;

function createShareId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// Android 등 OS 공유 시트(share_target)에서 POST로 전달한 텍스트·파일을 임시 캐시에 보관 후 /share로 전환합니다.
swSelf.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "POST") return;
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== swSelf.location.origin || url.pathname !== "/share-target") return;

  event.respondWith(
    (async () => {
      try {
        const formData = await request.formData();
        const title = String(formData.get("title") ?? "").trim().slice(0, MAX_SHARED_TEXT_LEN);
        const text = String(formData.get("text") ?? "").trim().slice(0, MAX_SHARED_TEXT_LEN);
        const sharedUrl = String(formData.get("url") ?? "").trim().slice(0, MAX_SHARED_TEXT_LEN);

        const rawFiles = formData.getAll("files");
        const acceptedFiles: File[] = [];
        for (const item of rawFiles) {
          if (acceptedFiles.length >= MAX_SHARED_FILES) break;
          if (item instanceof File && item.size > 0 && item.size <= MAX_SHARED_FILE_BYTES) {
            acceptedFiles.push(item);
          }
        }

        const shareId = createShareId();
        const cache = await caches.open(SHARE_TARGET_CACHE);
        const filesMeta: Array<{ index: number; name: string; type: string; size: number }> = [];

        for (let i = 0; i < acceptedFiles.length; i += 1) {
          const file = acceptedFiles[i]!;
          filesMeta.push({
            index: i,
            name: file.name || `shared-file-${i + 1}`,
            type: file.type || "application/octet-stream",
            size: file.size,
          });
          await cache.put(
            `/__fellow_share_file/${shareId}/${i}`,
            new Response(file, {
              headers: {
                "content-type": file.type || "application/octet-stream",
              },
            }),
          );
        }

        await cache.put(
          `/__fellow_share_meta/${shareId}`,
          new Response(
            JSON.stringify({
              title,
              text,
              url: sharedUrl,
              files: filesMeta,
              createdAt: Date.now(),
            }),
            {
              headers: { "content-type": "application/json; charset=utf-8" },
            },
          ),
        );

        return Response.redirect(`/share?shareId=${encodeURIComponent(shareId)}`, 303);
      } catch {
        return Response.redirect("/share", 303);
      }
    })(),
  );
});

swSelf.addEventListener("message", (event) => {
  const data = event.data as {
    type?: string;
    roomId?: string | null;
    roomPublicId?: string | null;
  } | null;
  if (!data) return;
  if (data.type === "SKIP_WAITING") {
    void swSelf.skipWaiting();
    return;
  }
  if (
    data.type === "fellow:close-room-notifications" ||
    data.type === "cowork:close-room-notifications"
  ) {
    const roomId = typeof data.roomId === "string" ? data.roomId.trim() : "";
    const roomPublicId = typeof data.roomPublicId === "string" ? data.roomPublicId.trim() : "";
    if (!roomId && !roomPublicId) return;
    if (typeof swSelf.registration.getNotifications !== "function") return;
    event.waitUntil(
      (async () => {
        try {
          const notifications = await swSelf.registration.getNotifications();
          for (const notification of notifications) {
            const tag = typeof notification.tag === "string" ? notification.tag : "";
            // 승인 요청 알림(fellow:notif:* / 레거시 cowork:notif:*)은 방을 열어도 알림센터에 유지합니다.
            if (tag.startsWith("fellow:notif:") || tag.startsWith("cowork:notif:")) continue;
            const notifData = notification.data as
              | { roomId?: string | null; roomPublicId?: string | null }
              | undefined;
            const matchTag =
              (roomId && (tag === `fellow:room:${roomId}` || tag === `cowork:room:${roomId}`)) ||
              (roomPublicId &&
                (tag === `fellow:room:${roomPublicId}` || tag === `cowork:room:${roomPublicId}`));
            const matchData =
              (roomId && (notifData?.roomId === roomId || notifData?.roomPublicId === roomId)) ||
              (roomPublicId &&
                (notifData?.roomPublicId === roomPublicId || notifData?.roomId === roomPublicId));
            if (matchTag || matchData) {
              notification.close();
            }
          }
        } catch {
          // 알림센터 조회·정리 실패는 무시합니다.
        }
      })(),
    );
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

  const title = payload.title?.trim() || "Fellow";
  const body = payload.body ?? "";
  const tag = payload.tag?.trim() || undefined;
  const deepLinkPath = sanitizeDeepLinkPath(payload.deepLinkPath);
  const icon = payload.icon ?? "/brand/default-icon-192.png";
  const silent = Boolean(payload.silent);
  const renotify = silent ? false : (payload.renotify ?? true);

  // 서버가 활성 열람 억제와 연타 묶음을 이미 수행하므로 userVisibleOnly 규격에 따라 항상 1회 표시합니다.
  event.waitUntil(
    (async () => {
      await swSelf.registration.showNotification(title, {
        body,
        tag,
        icon,
        badge: "/brand/default-badge-96.png",
        silent,
        renotify,
        data: {
          deepLinkPath,
          roomId: payload.roomId ?? null,
          roomPublicId: payload.roomPublicId ?? null,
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
        targetClient.postMessage({ type: "fellow:navigate", path: deepLinkPath });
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
