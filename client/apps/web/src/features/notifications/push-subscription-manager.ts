import { coworkApi } from "@/shared/api/cowork-api";
import type { PushConfigView, PushSubscriptionView } from "@/shared/api/types";
import { getHostStorageItem, setHostStorageItem } from "@/shared/lib/host-storage";
import {
  arrayBufferToBase64Url,
  detectDeviceLabel,
  getBrowserNotificationPermission,
  isWebPushSupported,
  requestBrowserNotificationPermission,
  urlBase64ToUint8Array,
} from "@/shared/platform/notification-adapter";
import { isDesktopRuntime } from "@/shared/platform/runtime";

const PUSH_SYNC_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const PUSH_LAST_SYNC_KEY = "cowork:push:last-sync-at";

let cachedLocalPushActive = false;
let cachedLocalEndpoint: string | null = null;
let quietSyncInFlight = false;

function compareBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function getSubscriptionAppServerKey(subscription: PushSubscription): Uint8Array | null {
  const key = subscription.options?.applicationServerKey as unknown;
  if (!key) return null;
  if (key instanceof ArrayBuffer) return new Uint8Array(key);
  if (ArrayBuffer.isView(key)) {
    return new Uint8Array(key.buffer, key.byteOffset, key.byteLength);
  }
  return null;
}

async function getCurrentBrowserSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) return null;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration?.pushManager) return null;
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

async function waitForServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!isWebPushSupported()) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing) return existing;
    return await navigator.serviceWorker.ready;
  } catch {
    return null;
  }
}

function setCachedLocalPushState(active: boolean, endpoint: string | null): void {
  cachedLocalPushActive = active;
  cachedLocalEndpoint = endpoint;
}

/** 현재 브라우저가 Web Push 활성 구독 중인지(SW 전담 여부) 동기적으로 조회합니다. */
export function hasActiveLocalWebPushSubscription(): boolean {
  if (isDesktopRuntime()) return false;
  return cachedLocalPushActive && getBrowserNotificationPermission() === "granted";
}

export function getCachedLocalPushEndpoint(): string | null {
  return cachedLocalEndpoint;
}

/** 현재 브라우저의 실제 PushSubscription 존재 여부를 캐시에 반영합니다(권한 팝업 없음). */
export async function refreshLocalPushEndpointCache(): Promise<string | null> {
  if (isDesktopRuntime() || !isWebPushSupported()) {
    setCachedLocalPushState(false, null);
    return null;
  }
  if (getBrowserNotificationPermission() !== "granted") {
    setCachedLocalPushState(false, null);
    return null;
  }
  const sub = await getCurrentBrowserSubscription();
  const endpoint = sub?.endpoint ?? null;
  setCachedLocalPushState(Boolean(endpoint), endpoint);
  return endpoint;
}

async function registerSubscriptionOnServer(
  subscription: PushSubscription,
): Promise<PushSubscriptionView> {
  const saved = await coworkApi.notifications.upsertPushSubscription({
    provider: "web_push",
    endpoint: subscription.endpoint,
    p256dh: arrayBufferToBase64Url(subscription.getKey("p256dh")),
    auth: arrayBufferToBase64Url(subscription.getKey("auth")),
    deviceLabel: detectDeviceLabel(),
  });
  setCachedLocalPushState(saved.status === "active", saved.endpoint);
  setHostStorageItem(PUSH_LAST_SYNC_KEY, String(Date.now()));
  return saved;
}

async function ensureBrowserSubscriptionMatchesVapid(
  registration: ServiceWorkerRegistration,
  vapidPublicKey: string,
): Promise<PushSubscription> {
  const expectedKey = urlBase64ToUint8Array(vapidPublicKey);
  const existing = await registration.pushManager.getSubscription();

  if (existing) {
    const currentKey = getSubscriptionAppServerKey(existing);
    if (currentKey && compareBytes(currentKey, expectedKey)) {
      return existing;
    }
    try {
      await existing.unsubscribe();
    } catch {
      // 기존 구독 해제 실패 시에도 새 구독 생성을 시도합니다.
    }
  }

  return await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: expectedKey,
  });
}

export type SubscribePushResult =
  | { ok: true; subscription: PushSubscriptionView }
  | {
      ok: false;
      reason: "unsupported" | "denied" | "dismissed" | "server_disabled" | "sw_unavailable" | "error";
      message: string;
    };

/**
 * 사용자 제스처(버튼 클릭)로 호출합니다.
 * 권한 요청 -> VAPID 공개키 조회 -> 필요 시 재구독 -> 서버 PUT 등록까지 수행합니다.
 */
export async function subscribeCurrentBrowserPush(): Promise<SubscribePushResult> {
  if (!isWebPushSupported()) {
    return {
      ok: false,
      reason: "unsupported",
      message: "이 브라우저에서는 웹 푸시 알림을 지원하지 않아요.",
    };
  }

  const currentPermission = getBrowserNotificationPermission();
  if (currentPermission === "denied") {
    setCachedLocalPushState(false, null);
    return {
      ok: false,
      reason: "denied",
      message: "브라우저 설정에서 이 사이트의 알림 권한을 허용해 주세요.",
    };
  }

  const permission =
    currentPermission === "granted"
      ? "granted"
      : await requestBrowserNotificationPermission();

  if (permission === "denied") {
    setCachedLocalPushState(false, null);
    return {
      ok: false,
      reason: "denied",
      message: "브라우저에서 알림이 차단되었어요. 사이트 설정에서 다시 허용할 수 있어요.",
    };
  }
  if (permission !== "granted") {
    return {
      ok: false,
      reason: "dismissed",
      message: "알림 권한 요청이 취소되었어요.",
    };
  }

  try {
    const config = await coworkApi.notifications.getPushConfig();
    if (!config.enabled || !config.vapidPublicKey) {
      return {
        ok: false,
        reason: "server_disabled",
        message: "서버에 웹 푸시 설정이 아직 활성화되지 않았어요.",
      };
    }

    const registration = await waitForServiceWorkerRegistration();
    if (!registration?.pushManager) {
      return {
        ok: false,
        reason: "sw_unavailable",
        message: "서비스 워커가 아직 준비되지 않았어요. 페이지를 새로고침한 뒤 다시 시도해 주세요.",
      };
    }

    const subscription = await ensureBrowserSubscriptionMatchesVapid(
      registration,
      config.vapidPublicKey,
    );
    const saved = await registerSubscriptionOnServer(subscription);
    return { ok: true, subscription: saved };
  } catch {
    return {
      ok: false,
      reason: "error",
      message: "푸시 알림을 연결하지 못했어요. 잠시 후 다시 시도해 주세요.",
    };
  }
}

/** 현재 브라우저 구독을 해제하고 서버에서도 비활성화합니다. */
export async function unsubscribeCurrentBrowserPush(): Promise<void> {
  const existing = await getCurrentBrowserSubscription();
  const endpoint = existing?.endpoint ?? cachedLocalEndpoint;

  if (existing) {
    try {
      await existing.unsubscribe();
    } catch {
      // 브라우저 해제 실패 시에도 서버 해제를 계속 시도합니다.
    }
  }

  if (endpoint) {
    try {
      await coworkApi.notifications.unsubscribePush(endpoint);
    } catch {
      // 오프라인 또는 이미 삭제된 구독은 무시합니다.
    }
  }

  setCachedLocalPushState(false, null);
  setHostStorageItem(PUSH_LAST_SYNC_KEY, "0");
}

/** 로그아웃 시 현재 브라우저 푸시 엔드포인트를 best-effort로 해제합니다. */
export async function unsubscribeCurrentBrowserPushOnLogout(): Promise<void> {
  if (isDesktopRuntime() || !isWebPushSupported()) return;
  try {
    const existing = await getCurrentBrowserSubscription();
    const endpoint = existing?.endpoint ?? cachedLocalEndpoint;
    if (!endpoint) return;
    await coworkApi.notifications.unsubscribePush(endpoint);
  } catch {
    // 실패해도 로그아웃은 정상 진행합니다.
  } finally {
    setCachedLocalPushState(false, null);
    // 재로그인 직후 쿨다운 때문에 서버 revoked 상태가 최대 6시간 방치되지 않도록 즉시 초기화합니다.
    setHostStorageItem(PUSH_LAST_SYNC_KEY, "0");
  }
}

/**
 * 로그인된 웹/PWA 부팅 및 포그라운드 복귀 시 조용히 구독 상태를 재동기화합니다.
 * - 절대 브라우저 권한 팝업을 띄우지 않습니다.
 * - pushEnabled=true이고 권한이 이미 granted일 때만 6시간 쿨다운으로 실행합니다.
 * - VAPID 키 변경 시 자동 재구독하고, 만료(expired) 구독은 PUT upsert로 복구합니다.
 */
export async function syncPushSubscriptionQuietly(pushEnabled: boolean): Promise<void> {
  if (isDesktopRuntime() || !isWebPushSupported()) return;
  if (!pushEnabled) {
    await refreshLocalPushEndpointCache();
    return;
  }
  if (getBrowserNotificationPermission() !== "granted") {
    setCachedLocalPushState(false, null);
    return;
  }

  // 먼저 현재 구독 캐시를 즉시 갱신해 포그라운드 중복 방지 정확도를 높입니다.
  await refreshLocalPushEndpointCache();

  if (quietSyncInFlight) return;
  const lastSyncRaw = Number(getHostStorageItem(PUSH_LAST_SYNC_KEY) ?? "0");
  if (Number.isFinite(lastSyncRaw) && lastSyncRaw > 0 && Date.now() - lastSyncRaw < PUSH_SYNC_COOLDOWN_MS) {
    return;
  }

  quietSyncInFlight = true;
  try {
    const config = await coworkApi.notifications.getPushConfig();
    if (!config.enabled || !config.vapidPublicKey) return;

    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration?.pushManager) return;

    const existing = await registration.pushManager.getSubscription();
    if (!existing) {
      setCachedLocalPushState(false, null);
      return;
    }

    const subscription = await ensureBrowserSubscriptionMatchesVapid(
      registration,
      config.vapidPublicKey,
    );
    await registerSubscriptionOnServer(subscription);
  } catch {
    // 조용한 동기화 실패는 사용자 흐름을 방해하지 않습니다.
  } finally {
    quietSyncInFlight = false;
  }
}

export type LocalPushDeviceStatus =
  | "insecure_context"
  | "unsupported"
  | "ios_install_required"
  | "server_disabled"
  | "denied"
  | "needs_permission"
  | "active"
  | "expired"
  | "unsubscribed";

export function resolveLocalPushDeviceStatus(params: {
  supported: boolean;
  permission: NotificationPermission | "unsupported";
  secureContext?: boolean;
  iosInstallRequired?: boolean;
  config?: PushConfigView;
  subscriptions?: ReadonlyArray<PushSubscriptionView>;
  localEndpoint: string | null;
}): {
  status: LocalPushDeviceStatus;
  matchedSubscription: PushSubscriptionView | null;
} {
  if (!params.supported || params.permission === "unsupported") {
    if (params.secureContext === false) {
      return { status: "insecure_context", matchedSubscription: null };
    }
    if (params.iosInstallRequired) {
      return { status: "ios_install_required", matchedSubscription: null };
    }
    return { status: "unsupported", matchedSubscription: null };
  }
  if (params.config && !params.config.enabled) {
    return { status: "server_disabled", matchedSubscription: null };
  }
  if (params.permission === "denied") {
    return { status: "denied", matchedSubscription: null };
  }
  if (params.permission !== "granted") {
    return { status: "needs_permission", matchedSubscription: null };
  }

  const matched =
    params.localEndpoint && params.subscriptions
      ? params.subscriptions.find((item) => item.endpoint === params.localEndpoint) ?? null
      : null;

  if (matched?.status === "active") {
    return { status: "active", matchedSubscription: matched };
  }
  if (matched?.status === "expired") {
    return { status: "expired", matchedSubscription: matched };
  }
  return { status: "unsubscribed", matchedSubscription: matched };
}
