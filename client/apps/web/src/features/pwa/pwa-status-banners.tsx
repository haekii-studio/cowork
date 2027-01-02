import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button, useToast } from "@haekii-studio/ui-react";
import {
  applyPwaUpdate,
  dismissPwaUpdate,
  setPwaOnlineStatus,
  usePwaRuntimeState,
} from "@/shared/platform/pwa-runtime-store";
import { isDesktopRuntime } from "@/shared/platform/runtime";
import { Icon } from "@/shared/ui/icon";

/**
 * 웹/PWA 런타임 전용 오프라인 상단 슬림 배너와 플로팅 업데이트 알림 배너입니다.
 * - 네트워크가 끊기면 상단에 상태를 표시하고, 복구 시 쿼리 캐시를 자동 재동기화합니다.
 * - 새 Service Worker가 waiting 상태일 때 사용자가 직접 눌러 교체할 수 있는 비차단 배너를 띄웁니다.
 */
export function PwaStatusBanners() {
  const desktop = isDesktopRuntime();
  const queryClient = useQueryClient();
  const toast = useToast();
  const pwaState = usePwaRuntimeState();
  const wasOfflineRef = useRef(false);

  useEffect(() => {
    if (desktop || typeof window === "undefined") return;

    const syncOnline = () => {
      const online = navigator.onLine;
      setPwaOnlineStatus(online);
      if (!online) {
        wasOfflineRef.current = true;
        return;
      }
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        void queryClient.invalidateQueries();
        toast.show({
          title: "인터넷에 다시 연결됐어요",
          description: "최신 상태로 자동 동기화하고 있어요.",
          color: "success",
        });
      }
    };

    syncOnline();
    window.addEventListener("online", syncOnline);
    window.addEventListener("offline", syncOnline);
    return () => {
      window.removeEventListener("online", syncOnline);
      window.removeEventListener("offline", syncOnline);
    };
  }, [desktop, queryClient, toast]);

  if (desktop) {
    return null;
  }

  return (
    <>
      {!pwaState.online ? (
        <div
          className="fellow-pwa-offline-banner"
          role="status"
          aria-live="polite"
        >
          <Icon name="warning" variant="duotone" size={15} />
          <span>오프라인 상태예요 · 연결되면 자동으로 동기화돼요</span>
        </div>
      ) : null}

      {pwaState.updateAvailable && !pwaState.updateDismissed ? (
        <div
          className="fellow-pwa-update-banner"
          role="status"
          aria-live="polite"
        >
          <span className="fellow-pwa-update-banner-text">
            <Icon name="sparkles" variant="duotone" size={16} />
            <span>새 버전이 준비됐어요</span>
          </span>
          <span className="fellow-pwa-update-banner-actions">
            <Button
              variant="accent"
              color="brand"
              size="s"
              disabled={pwaState.updating}
              onClick={applyPwaUpdate}
            >
              {pwaState.updating ? "업데이트 중..." : "업데이트"}
            </Button>
            <Button
              variant="plain"
              size="s"
              aria-label="업데이트 알림 닫기"
              onClick={dismissPwaUpdate}
            >
              <Icon name="close" size={14} />
            </Button>
          </span>
        </div>
      ) : null}
    </>
  );
}
