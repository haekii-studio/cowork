import { sanitizeDeepLinkPath } from "@/shared/lib/deep-link";
import { isDesktopRuntime } from "@/shared/platform/runtime";

const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;

let initialized = false;

/**
 * 웹/PWA 런타임에서 Service Worker(/sw.js)를 직접 등록하고 최신 배포를 즉시 반영합니다.
 * - 최초 설치 시에는 불필요한 새로고침을 피합니다.
 * - 이미 실행 중인 구버전 SW가 새 SW로 교체되면(controllerchange) 1회 자동 새로고침합니다.
 * - 앱 복귀(visibilitychange)·네트워크 복구(online)·주기 점검으로 업데이트를 확인합니다.
 * - 알림 클릭으로 SW가 보낸 `{ type: "cowork:navigate", path }` 메시지를 라우터로 안전 전달합니다.
 */
export function registerCoworkPwa(onNavigate?: (path: string) => void): void {
  if (initialized || isDesktopRuntime()) return;
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  initialized = true;

  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloading) return;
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
        if (registration.waiting && hadController) {
          registration.waiting.postMessage({ type: "SKIP_WAITING" });
        }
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
