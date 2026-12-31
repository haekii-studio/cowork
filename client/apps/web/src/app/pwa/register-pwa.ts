import { markPwaUpdateReady } from "@/shared/platform/pwa-runtime-store";
import { sanitizeDeepLinkPath } from "@/shared/lib/deep-link";
import { isDesktopRuntime } from "@/shared/platform/runtime";

const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;

let initialized = false;

/**
 * 웹/PWA 런타임에서 Service Worker(/sw.js)를 직접 등록하고 사용자 확인 기반으로 업데이트합니다.
 * - 최초 설치 시에는 업데이트 배너와 자동 새로고침을 모두 생략합니다.
 * - 이미 실행 중인 구버전 SW가 있을 때 새 SW가 waiting 상태에 도달하면 플로팅 배너를 노출합니다.
 * - 사용자가 [업데이트]를 눌러 SKIP_WAITING을 보낸 뒤에만 controllerchange에서 1회 새로고침합니다.
 * - 앱 복귀(visibilitychange)·네트워크 복구(online)·주기 점검으로 업데이트를 확인합니다.
 * - 알림 클릭으로 SW가 보낸 `{ type: "cowork:navigate", path }` 메시지를 라우터로 안전 전달합니다.
 */
export function registerCoworkPwa(onNavigate?: (path: string) => void): void {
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
    if (!data || data.type !== "cowork:navigate") return;
    const safePath = sanitizeDeepLinkPath(data.path);
    if (onNavigate) {
      onNavigate(safePath);
    }
  });

  const checkForUpdate = (registration: ServiceWorkerRegistration) => {
    void registration.update().catch(() => {
      // 오프라인 또는 일시적 네트워크 오류 시 다음 주기에 재시도합니다.
    });
  };

  const register = () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((registration) => {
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
            checkForUpdate(registration);
          }
        });
        window.addEventListener("online", () => {
          checkForUpdate(registration);
        });
        window.setInterval(() => {
          if (document.visibilityState === "visible") {
            checkForUpdate(registration);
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
