import { useEffect } from "react";
import type { AnyRouter } from "@tanstack/react-router";
import { dismissBootCover } from "@haekii-studio/ui/core/page-transition";

const MAX_WAIT_MS = 4500;

interface BootCoverControllerProps {
  router: AnyRouter;
}

/**
 * index.html에 0ms부터 떠 있던 Haekii UI 부트 스플래시(#hkui-boot-cover)를
 * 첫 라우트와 필수 데이터가 준비된 시점에 페인트 안정 후 걷어 내고 정리합니다.
 */
export function BootCoverController({ router }: BootCoverControllerProps) {
  useEffect(() => {
    let cancelDismiss: (() => void) | null = null;

    const release = () => {
      if (!cancelDismiss) {
        cancelDismiss = dismissBootCover();
      }
    };

    const unsubscribe = router.subscribe("onResolved", release);
    if (router.state.resolvedLocation) {
      release();
    }

    const maxTimer = window.setTimeout(release, MAX_WAIT_MS);

    return () => {
      unsubscribe();
      window.clearTimeout(maxTimer);
      cancelDismiss?.();
    };
  }, [router]);

  return null;
}
