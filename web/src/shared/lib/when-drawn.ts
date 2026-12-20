/**
 * React 커밋 직후 브라우저 페인트와 긴 메인 스레드 작업(longtask)이 진정된 뒤 콜백을 실행합니다.
 * 부트 스플래시 페이드아웃이 프레임 드롭으로 끊기는 현상을 방지합니다.
 */
export function whenDrawn(done: () => void, capMs = 800): () => void {
  if (typeof document === "undefined" || document.visibilityState === "hidden") {
    done();
    return () => undefined;
  }

  let settled = false;
  let raf1 = 0;
  let raf2 = 0;
  let idleId = 0;
  let quietTimer = 0;
  let capTimer = 0;
  let observer: PerformanceObserver | null = null;

  const finish = () => {
    if (settled) return;
    settled = true;
    cleanup();
    done();
  };

  const cleanup = () => {
    if (raf1) cancelAnimationFrame(raf1);
    if (raf2) cancelAnimationFrame(raf2);
    if (idleId && typeof cancelIdleCallback === "function") {
      cancelIdleCallback(idleId);
    }
    if (quietTimer) window.clearTimeout(quietTimer);
    if (capTimer) window.clearTimeout(capTimer);
    if (observer) {
      try {
        observer.disconnect();
      } catch {
        // 무시
      }
      observer = null;
    }
  };

  const scheduleAfterQuiet = () => {
    if (settled) return;
    if (quietTimer) window.clearTimeout(quietTimer);
    if (typeof requestIdleCallback === "function") {
      if (idleId && typeof cancelIdleCallback === "function") {
        cancelIdleCallback(idleId);
      }
      idleId = requestIdleCallback(() => finish(), { timeout: 140 });
    } else {
      quietTimer = window.setTimeout(finish, 48);
    }
  };

  // 어떤 상황에서도 상한(capMs) 이상 대기하지 않도록 보장합니다.
  capTimer = window.setTimeout(finish, capMs);

  // 최소 2 프레임 페인트를 거쳐 실제 화면 레이아웃이 그려진 뒤 유휴 상태를 확인합니다.
  raf1 = requestAnimationFrame(() => {
    raf2 = requestAnimationFrame(() => {
      if (settled) return;

      if (typeof PerformanceObserver !== "undefined") {
        try {
          observer = new PerformanceObserver((list) => {
            if (list.getEntries().length > 0) {
              scheduleAfterQuiet();
            }
          });
          observer.observe({ type: "longtask", buffered: false });
        } catch {
          observer = null;
        }
      }

      scheduleAfterQuiet();
    });
  });

  return cleanup;
}
