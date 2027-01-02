import { useSyncExternalStore } from "react";
import { isStandaloneMode } from "@/shared/platform/pwa-shell";
import { isDesktopRuntime } from "@/shared/platform/runtime";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface RelatedApplication {
  platform?: string;
  url?: string;
  id?: string;
}

type NavigatorWithRelatedApps = Navigator & {
  getInstalledRelatedApps?: () => Promise<RelatedApplication[]>;
};

export type PwaDeviceKind = "ios" | "android" | "desktop";

export type PwaInstallEnvironment =
  | "standalone"
  | "installed_in_browser"
  | "in_app_browser"
  | "prompt_ready"
  | "ios_safari"
  | "manual_guide";

export interface PwaInstallState {
  desktop: boolean;
  standalone: boolean;
  installed: boolean;
  installedInBrowser: boolean;
  deviceKind: PwaDeviceKind;
  inAppBrowserName: string | null;
  environment: PwaInstallEnvironment;
  canNativePrompt: boolean;
  installBannerDismissed: boolean;
  pushBannerDismissed: boolean;
}

const DISMISS_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
const STORAGE_KEY_INSTALLED = "fellow:pwa:installed";
const STORAGE_KEY_INSTALL_DISMISSED = "fellow:pwa:install-banner-dismissed-at";
const STORAGE_KEY_PUSH_DISMISSED = "fellow:pwa:push-banner-dismissed-at";
const STANDALONE_MEDIA_QUERY = "(display-mode: standalone)";

function safeGetStorage(key: string): string | null {
  try {
    const primary = window.localStorage.getItem(key);
    if (primary !== null) return primary;
    if (key.startsWith("fellow:")) {
      const rest = key.slice("fellow:".length);
      return (
        window.localStorage.getItem(`cowork:${rest}`) ??
        window.localStorage.getItem(`coop:${rest}`) ??
        window.localStorage.getItem(`den:${rest}`)
      );
    }
    return null;
  } catch {
    return null;
  }
}

function safeSetStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 저장소가 차단된 프라이빗 모드 등에서는 조용히 무시합니다.
  }
}

function safeRemoveStorage(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // 저장소가 차단된 프라이빗 모드 등에서는 조용히 무시합니다.
  }
}

function isDismissedWithinWindow(key: string): boolean {
  if (typeof window === "undefined") return false;
  const raw = Number(safeGetStorage(key) ?? "0");
  if (!Number.isFinite(raw) || raw <= 0) return false;
  return Date.now() - raw < DISMISS_DURATION_MS;
}

export function detectIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent ?? "";
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  // iPadOS 13+ Safari는 데스크톱 MacIntel UA로 보고되므로 터치 포인트로 보완 판별합니다.
  return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
}

export function detectAndroidDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android/i.test(navigator.userAgent ?? "");
}

export function getPwaDeviceKind(): PwaDeviceKind {
  if (detectIosDevice()) return "ios";
  if (detectAndroidDevice()) return "android";
  return "desktop";
}

export function detectInAppBrowserName(): string | null {
  if (typeof navigator === "undefined") return null;
  const ua = navigator.userAgent ?? "";
  if (/KAKAOTALK/i.test(ua)) return "카카오톡";
  if (/NAVER\(inapp/i.test(ua)) return "네이버";
  if (/Line\//i.test(ua)) return "라인";
  if (/Instagram/i.test(ua)) return "인스타그램";
  if (/FBAN|FBAV/i.test(ua)) return "페이스북";
  if (/Slack/i.test(ua)) return "Slack";
  if (/Android/i.test(ua) && /; wv\)/i.test(ua)) return "인앱 브라우저";
  return null;
}

export function isIosBrowserTab(): boolean {
  if (typeof window === "undefined" || isDesktopRuntime()) return false;
  return detectIosDevice() && !isStandaloneMode();
}

/**
 * Android 인앱 브라우저에서 Chrome 외부 브라우저로 현재 주소를 여는 intent URL을 생성합니다.
 */
export function buildAndroidChromeIntentUrl(targetUrl: string): string | null {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const scheme = parsed.protocol.slice(0, -1);
    const fallback = encodeURIComponent(parsed.toString());
    return `intent://${parsed.host}${parsed.pathname}${parsed.search}${parsed.hash}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
  } catch {
    return null;
  }
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let relatedAppInstalled = false;
const listeners = new Set<() => void>();

function computeSnapshot(): PwaInstallState {
  const desktop = isDesktopRuntime();
  const standalone = !desktop && isStandaloneMode();
  const storedInstalled =
    !desktop && typeof window !== "undefined" && safeGetStorage(STORAGE_KEY_INSTALLED) === "1";
  const deviceKind = getPwaDeviceKind();
  const inAppBrowserName = desktop ? null : detectInAppBrowserName();
  const canNativePrompt = !desktop && !standalone && Boolean(deferredPrompt);

  let environment: PwaInstallEnvironment;
  if (standalone) {
    environment = "standalone";
  } else if (inAppBrowserName) {
    environment = "in_app_browser";
  } else if (canNativePrompt) {
    environment = "prompt_ready";
  } else if (relatedAppInstalled || storedInstalled) {
    environment = "installed_in_browser";
  } else if (deviceKind === "ios") {
    environment = "ios_safari";
  } else {
    environment = "manual_guide";
  }

  const installedInBrowser = !desktop && !standalone && environment === "installed_in_browser";
  const installed = standalone || installedInBrowser;

  return {
    desktop,
    standalone,
    installed,
    installedInBrowser,
    deviceKind,
    inAppBrowserName,
    environment,
    canNativePrompt,
    installBannerDismissed: isDismissedWithinWindow(STORAGE_KEY_INSTALL_DISMISSED),
    pushBannerDismissed: isDismissedWithinWindow(STORAGE_KEY_PUSH_DISMISSED),
  };
}

let currentSnapshot: PwaInstallState = computeSnapshot();

function notify(): void {
  currentSnapshot = computeSnapshot();
  for (const listener of listeners) {
    listener();
  }
}

async function checkInstalledRelatedApps(): Promise<void> {
  if (typeof navigator === "undefined" || isDesktopRuntime() || isStandaloneMode()) {
    return;
  }
  const nav = navigator as NavigatorWithRelatedApps;
  if (typeof nav.getInstalledRelatedApps !== "function") {
    return;
  }
  try {
    const apps = await nav.getInstalledRelatedApps();
    const hasInstalledWebApp =
      Array.isArray(apps) &&
      apps.some((app) => app?.platform === "webapp" || Boolean(app?.url || app?.id));
    if (hasInstalledWebApp && !relatedAppInstalled) {
      relatedAppInstalled = true;
      safeSetStorage(STORAGE_KEY_INSTALLED, "1");
      notify();
    }
  } catch {
    // 지원되지 않거나 권한/보안 컨텍스트 제한이 있으면 조용히 무시합니다.
  }
}

/**
 * 웹/PWA 런타임에서 설치 가능 이벤트(beforeinstallprompt), 설치 완료(appinstalled),
 * 그리고 이미 설치된 웹 앱(getInstalledRelatedApps)을 전역 보관합니다.
 */
export function initPwaInstallStore(): () => void {
  if (typeof window === "undefined" || isDesktopRuntime()) {
    return () => {};
  }

  const handleBeforeInstallPrompt = (event: Event) => {
    event.preventDefault();
    // 브라우저가 재설치 가능 이벤트를 보냈다면 기존 설치 플래그를 해제합니다.
    relatedAppInstalled = false;
    safeRemoveStorage(STORAGE_KEY_INSTALLED);
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify();
  };

  const handleAppInstalled = () => {
    deferredPrompt = null;
    relatedAppInstalled = true;
    safeSetStorage(STORAGE_KEY_INSTALLED, "1");
    notify();
  };

  const mediaQuery =
    typeof window.matchMedia === "function"
      ? window.matchMedia(STANDALONE_MEDIA_QUERY)
      : null;

  const handleDisplayModeChange = () => {
    notify();
  };

  notify();
  void checkInstalledRelatedApps();
  window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
  window.addEventListener("appinstalled", handleAppInstalled);
  mediaQuery?.addEventListener("change", handleDisplayModeChange);

  return () => {
    window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.removeEventListener("appinstalled", handleAppInstalled);
    mediaQuery?.removeEventListener("change", handleDisplayModeChange);
  };
}

export async function triggerNativeInstallPrompt(): Promise<
  "accepted" | "dismissed" | "unavailable"
> {
  const promptEvent = deferredPrompt;
  if (!promptEvent) {
    return "unavailable";
  }
  try {
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    deferredPrompt = null;
    if (outcome === "accepted") {
      relatedAppInstalled = true;
      safeSetStorage(STORAGE_KEY_INSTALLED, "1");
    }
    notify();
    return outcome;
  } catch {
    deferredPrompt = null;
    notify();
    return "unavailable";
  }
}

export function dismissInstallBanner(): void {
  if (typeof window === "undefined") return;
  safeSetStorage(STORAGE_KEY_INSTALL_DISMISSED, String(Date.now()));
  notify();
}

export function dismissPushOnboardingBanner(): void {
  if (typeof window === "undefined") return;
  safeSetStorage(STORAGE_KEY_PUSH_DISMISSED, String(Date.now()));
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): PwaInstallState {
  return currentSnapshot;
}

export function usePwaInstallState(): PwaInstallState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
