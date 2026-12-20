import { useEffect } from "react";
import type { AnyRouter } from "@tanstack/react-router";
import { whenDrawn } from "@/shared/lib/when-drawn";

const MIN_SHOWN_MS = 300;
const FALLBACK_REMOVE_MS = 640;
const MAX_WAIT_MS = 4500;

declare global {
  interface Window {
    __DEN_BOOT_START__?: number;
  }
}

function cleanupBootAttributes(): void {
  const root = document.documentElement;
  root.removeAttribute("data-den-boot-scheme");
  root.removeAttribute("data-den-boot-logo");
  root.style.removeProperty("--den-boot-logo-url");
  root.style.removeProperty("background-color");
  root.style.removeProperty("color-scheme");
}

function dismissBootCover(): () => void {
  const cover = document.getElementById("den-boot-cover");
  if (!cover) {
    cleanupBootAttributes();
    return () => undefined;
  }

  let removed = false;
  let removeTimer = 0;

  const removeNow = () => {
    if (removed) return;
    removed = true;
    if (removeTimer) window.clearTimeout(removeTimer);
    cover.removeEventListener("transitionend", onTransitionEnd);
    cover.remove();
    document.getElementById("den-boot-style")?.remove();
    cleanupBootAttributes();
  };

  const onTransitionEnd = (event: TransitionEvent) => {
    if (event.target === cover && event.propertyName === "opacity") {
      removeNow();
    }
  };

  cover.addEventListener("transitionend", onTransitionEnd);
  cover.setAttribute("data-leaving", "");

  const reduced =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  removeTimer = window.setTimeout(removeNow, reduced ? 200 : FALLBACK_REMOVE_MS);

  return () => {
    if (removeTimer) window.clearTimeout(removeTimer);
    cover.removeEventListener("transitionend", onTransitionEnd);
  };
}

interface BootCoverControllerProps {
  router: AnyRouter;
}

/**
 * index.html에 0ms부터 떠 있던 #den-boot-cover를 첫 라우트와 데이터가 준비된 시점에
 * 프레임 드롭 없이 부드럽게 걷어 내고 DOM/스타일을 깨끗이 정리합니다.
 */
export function BootCoverController({ router }: BootCoverControllerProps) {
  useEffect(() => {
    const cover = document.getElementById("den-boot-cover");
    if (!cover) {
      cleanupBootAttributes();
      return;
    }

    let triggered = false;
    let holdTimer = 0;
    let cancelDrawn: (() => void) | null = null;
    let cancelDismiss: (() => void) | null = null;

    const startRelease = () => {
      if (triggered) return;
      triggered = true;

      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      const startedAt = typeof window.__DEN_BOOT_START__ === "number" ? window.__DEN_BOOT_START__ : 0;
      const elapsed = Math.max(0, now - startedAt);
      const remaining = Math.max(0, MIN_SHOWN_MS - elapsed);

      const beginDrawnWait = () => {
        cancelDrawn = whenDrawn(() => {
          cancelDismiss = dismissBootCover();
        }, 800);
      };

      if (remaining > 0) {
        holdTimer = window.setTimeout(beginDrawnWait, remaining);
      } else {
        beginDrawnWait();
      }
    };

    const unsubscribe = router.subscribe("onResolved", () => {
      startRelease();
    });

    // 이미 첫 라우트 해석이 완료된 뒤 효과가 연결된 경우 즉시 해제 시퀀스를 시작합니다.
    if (router.state.resolvedLocation) {
      startRelease();
    }

    // 예외 상황에서도 사용자가 영구적으로 스플래시에 갇히지 않도록 상한 타이머를 둡니다.
    const maxTimer = window.setTimeout(startRelease, MAX_WAIT_MS);

    return () => {
      unsubscribe();
      window.clearTimeout(maxTimer);
      if (holdTimer) window.clearTimeout(holdTimer);
      cancelDrawn?.();
      cancelDismiss?.();
    };
  }, [router]);

  return null;
}
