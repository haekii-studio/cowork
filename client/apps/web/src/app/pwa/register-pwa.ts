import { markPwaUpdateReady, registerPwaUpdateChecker } from "@/shared/platform/pwa-runtime-store";
import { sanitizeDeepLinkPath } from "@/shared/lib/deep-link";
import { isDesktopRuntime } from "@/shared/platform/runtime";

const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;
const UPDATE_CHECK_COOLDOWN_MS = 30 * 1000;

let initialized = false;
let activeRegistration: ServiceWorkerRegistration | null = null;
let lastUpdateCheckAtMs = 0;
let scheduledCheckTimer: number | null = null;

function runRegistrationUpdate(registration: ServiceWorkerRegistration, force = false): void {
  const now = Date.now();
  if (!force && now - lastUpdateCheckAtMs < UPDATE_CHECK_COOLDOWN_MS) {
    return;
  }
  lastUpdateCheckAtMs = now;
  void registration.update().catch(() => {
    // 오프라인 또는 일시적 네트워크 오류 시 다음 트리거에서 재시도합니다.
  });
}

/**
 * 실시간 소켓(WebSocket) 재연결 등 서버 재배포 직후 시점에 PWA 업데이트 점검을 트리거합니다.
 * 짧은 지연(기본 1.5초)과 30초 쿨다운으로 연속 재연결 시 중복 요청을 방지합니다.
 */
export function triggerFellowPwaUpdateCheck(options?: {
  delayMs?: number;
  force?: boolean;
}): void {
  if (typeof window === "undefined" || isDesktopRuntime()) return;
  const registration = activeRegistration;
  if (!registration) return;

  const delayMs = Math.max(0, options?.delayMs ?? 0);
  const force = Boolean(options?.force);

  if (delayMs === 0) {
    runRegistrationUpdate(registration, force);
    return;
  }

  if (scheduledCheckTimer !== null) {
    window.clearTimeout(scheduledCheckTimer);
  }
  scheduledCheckTimer = window.setTimeout(() => {
    scheduledCheckTimer = null;
    if (activeRegistration) {
      runRegistrationUpdate(activeRegistration, force);
    }
  }, delayMs);
}

/**
 * 웹/PWA 런타임에서 Service Worker(/sw.js)를 직접 등록하고 사용자 확인 기반으로 업데이트합니다.
 * - 최초 설치 시에는 업데이트 배너와 자동 새로고침을 모두 생략합니다.
 * - 이미 실행 중인 구버전 SW가 있을 때 새 SW가 waiting 상태에 도달하면 플로팅 배너를 노출합니다.
 * - 사용자가 [업데이트]를 눌러 SKIP_WAITING을 보낸 뒤에만 controllerchange에서 1회 새로고침합니다.
 * - 앱 복귀(visibilitychange)·네트워크 복구(online)·WebSocket 재연결·주기 점검으로 업데이트를 확인합니다.
 * - 알림 클릭으로 SW가 보낸 `{ type: "fellow:navigate", path }` 메시지를 라우터로 안전 전달합니다.
 */
export function registerFellowPwa(onNavigate?: (path: string) => void): void {
  if (initialized || isDesktopRuntime()) return;
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  initialized = true;

  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  let userRequestedReload = false;

  const notifyWaiting = (worker: ServiceWorker) => {
    markPwaUpdateReady(() => {
      userRequestedReload = true;
      worker.postMessage({ type: "SKIP_WAITING" });
    });
  };

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloading || !userRequestedReload) return;
    reloading = true;
    window.location.reload();
  });

  navigator.serviceWorker.addEventListener("message", (event) => {
    const data = event.data as { type?: string; path?: string | null } | null;
    if (!data || (data.type !== "fellow:navigate" && data.type !== "cowork:navigate")) return;
    const safePath = sanitizeDeepLinkPath(data.path);
    if (onNavigate) {
      onNavigate(safePath);
    }
  });

  const register = () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((registration) => {
        activeRegistration = registration;
        registerPwaUpdateChecker(triggerFellowPwaUpdateCheck);
        if (registration.waiting && navigator.serviceWorker.controller) {
          notifyWaiting(registration.waiting);
        }
        registration.addEventListener("updatefound", () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              notifyWaiting(registration.waiting ?? installing);
            }
          });
        });
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") {
            runRegistrationUpdate(registration);
          }
        });
        window.addEventListener("online", () => {
          runRegistrationUpdate(registration);
        });
        window.setInterval(() => {
          if (document.visibilityState === "visible") {
            runRegistrationUpdate(registration, true);
          }
        }, UPDATE_CHECK_INTERVAL_MS);
      })
      .catch(() => {
        // 비보안 컨텍스트 등 등록 불가 환경에서는 무시합니다.
      });
  };

  if (document.readyState === "complete") {
    register();
  } else {
    window.addEventListener("load", register, { once: true });
  }
}
