import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useToast } from "@haekii-studio/ui-react";
import { initLocalProvidersBridge } from "@/features/local-providers";
import { initDesktopUpdaterBridge } from "@/features/updater";
import { sanitizeDeepLinkPath } from "@/shared/lib/deep-link";
import { getDesktopNotificationsBridge } from "@/shared/platform/notification-adapter";
import { getDesktopBridge, isLocalProvidersUiEnabled } from "@/shared/platform/runtime";
import {
  setBackgroundHostState,
  switchActiveHost,
} from "./host-catalog-store";

/**
 * Electron Main 프로세스의 백그라운드 호스트 상태 변화와 OS 알림 클릭 이벤트를
 * 렌더러 라우터 및 호스트 카탈로그 스토어에 연결합니다.
 */
export function DesktopHostBridgeSync() {
  const navigate = useNavigate();
  const toast = useToast();

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge) return;

    const unsubBg = bridge.hosts.onBackgroundChanged?.((nextState) => {
      setBackgroundHostState(nextState);
    });

    const unsubActivated = bridge.hosts.onNotificationActivated?.((payload) => {
      void (async () => {
        const res = await switchActiveHost(payload.connectionId);
        if (!res.ok) {
          toast.show({
            title: "호스트 전환을 차단했어요",
            description: res.errorMessage,
            color: "danger",
          });
          await navigate({ to: "/connect" });
          return;
        }
        if (!res.hasCredential) {
          await navigate({ to: "/login" });
          return;
        }
        await navigate({ href: sanitizeDeepLinkPath(payload.deepLinkPath) });
      })();
    });

    const notificationsBridge = getDesktopNotificationsBridge();
    const unsubActiveNotice = notificationsBridge?.onActivated((payload) => {
      void navigate({ href: sanitizeDeepLinkPath(payload.deepLinkPath) });
    });

    const unsubProviders = isLocalProvidersUiEnabled()
      ? initLocalProvidersBridge()
      : () => undefined;
    const unsubUpdater = initDesktopUpdaterBridge();

    return () => {
      unsubBg?.();
      unsubActivated?.();
      unsubActiveNotice?.();
      unsubProviders();
      unsubUpdater();
    };
  }, [navigate, toast]);

  return null;
}
