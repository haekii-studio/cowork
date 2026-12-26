import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useWorkspaceBranding } from "@/app/providers/branding-sync";
import { useCoworkTheme } from "@/app/providers/theme-store";
import {
  getPendingUpdateSummary,
  installAppUpdate,
  useDesktopUpdaterState,
} from "@/features/updater/desktop-updater-store";
import { getDesktopBridge, isDesktopRuntime } from "@/shared/platform/runtime";
import { Icon } from "@/shared/ui/icon";

function resolveColorScheme(scheme: "system" | "light" | "dark"): "light" | "dark" {
  if (scheme === "light" || scheme === "dark") return scheme;
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "dark";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/**
 * Electron 데스크톱 앱 전용 36px 슬림 타이틀바.
 * 네이티브 창 제어 버튼(— □ ✕ / macOS 신호등)이 패널 닫기·헤더 액션·토스트와 겹치지 않도록
 * 최상단 전용 드래그 영역을 확보하고 라이트·다크 심볼 색상을 동기화합니다.
 * 웹 브라우저에서는 아무것도 렌더링하지 않습니다.
 */
export function DesktopTitlebar() {
  if (!isDesktopRuntime()) return null;
  return <DesktopTitlebarInner />;
}

function DesktopTitlebarInner() {
  const branding = useWorkspaceBranding();
  const { scheme } = useCoworkTheme();
  const updaterSnapshot = useDesktopUpdaterState();
  const pending = getPendingUpdateSummary(updaterSnapshot);
  const [isFullScreen, setIsFullScreen] = useState(false);

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge) return;
    const root = document.documentElement;
    let disposed = false;

    void bridge
      .getInfo()
      .then((info) => {
        if (!disposed) {
          root.setAttribute("data-cowork-desktop", info.platform);
        }
      })
      .catch(() => undefined);

    void bridge.window
      .getState()
      .then((winState) => {
        if (!disposed) {
          setIsFullScreen(winState.isFullScreen);
        }
      })
      .catch(() => undefined);

    const unsub = bridge.window.onStateChanged((winState) => {
      setIsFullScreen(winState.isFullScreen);
    });

    return () => {
      disposed = true;
      unsub();
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (isFullScreen) {
      root.setAttribute("data-cowork-fullscreen", "true");
    } else {
      root.removeAttribute("data-cowork-fullscreen");
    }
    return () => {
      root.removeAttribute("data-cowork-fullscreen");
    };
  }, [isFullScreen]);

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge?.window.setTitleBarOverlay) return;

    const syncOverlay = () => {
      void bridge.window.setTitleBarOverlay?.({ scheme: resolveColorScheme(scheme) });
    };
    syncOverlay();

    if (scheme !== "system" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", syncOverlay);
    return () => {
      mq.removeEventListener("change", syncOverlay);
    };
  }, [scheme]);

  if (isFullScreen) return null;

  return (
    <header className="cowork-desktop-titlebar" aria-label="데스크톱 창 제목 표시줄">
      <div className="cowork-desktop-titlebar-left">
        <button
          type="button"
          className="cowork-desktop-titlebar-btn"
          aria-label="뒤로 가기"
          title="뒤로 가기"
          onClick={() => window.history.back()}
        >
          <Icon name="chevron-left" size={14} />
        </button>
        <button
          type="button"
          className="cowork-desktop-titlebar-btn"
          aria-label="앞으로 가기"
          title="앞으로 가기"
          onClick={() => window.history.forward()}
        >
          <Icon name="chevron-right" size={14} />
        </button>
      </div>

      <div className="cowork-desktop-titlebar-center">
        <span className="truncate">{branding.name || "Cowork"}</span>
      </div>

      <div className="cowork-desktop-titlebar-right">
        {pending.appDownloaded ? (
          <button
            type="button"
            className="cowork-desktop-titlebar-badge"
            onClick={() => void installAppUpdate()}
          >
            <Icon name="download" size={12} />
            <span>재시작하여 설치</span>
          </button>
        ) : pending.total > 0 ? (
          <Link to="/account/updates" className="cowork-desktop-titlebar-badge">
            <Icon name="download" size={12} />
            <span>업데이트 {pending.total}</span>
          </Link>
        ) : null}
      </div>
    </header>
  );
}
