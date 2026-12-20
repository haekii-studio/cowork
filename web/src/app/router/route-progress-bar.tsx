import { useEffect, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";

/** 캐시 히트·호버 프리로드처럼 즉시 끝나는 전환에서는 바를 아예 띄우지 않는 지연 임계값(ms) */
const SHOW_AFTER_MS = 150;
/** 한 번 표시된 뒤 1프레임 깜박임 없이 인지되도록 유지하는 최소 시간(ms) */
const KEEP_AT_LEAST_MS = 280;
/** 완료 스윕 및 페이드아웃 정리 시간(ms) */
const FINISH_FADE_MS = 280;

type ProgressPhase = "idle" | "running" | "finishing";

/**
 * 브라우저 뷰포트 최상단 전체 너비(fixed top: 0)를 쓰는 SPA 라우트 전환 프로그레스 바.
 * - 최초 진입 부트 스플래시(#den-boot-cover) 중에는 표시하지 않습니다.
 * - 기존 화면을 유지한 채 다음 화면의 청크·데이터를 불러오는 동안 150ms를 넘기면 부드럽게 나타납니다.
 */
export function RouteProgressBar() {
  const isNavigating = useRouterState({
    select: (state) =>
      state.status === "pending" &&
      Boolean(state.resolvedLocation) &&
      state.location.href !== state.resolvedLocation?.href,
  });

  const [phase, setPhase] = useState<ProgressPhase>("idle");
  const phaseRef = useRef<ProgressPhase>("idle");
  const shownAtRef = useRef<number | null>(null);
  const showTimerRef = useRef<number>(0);
  const holdTimerRef = useRef<number>(0);

  const setPhaseSync = (next: ProgressPhase) => {
    phaseRef.current = next;
    setPhase(next);
  };

  useEffect(() => {
    window.clearTimeout(showTimerRef.current);
    window.clearTimeout(holdTimerRef.current);

    if (isNavigating) {
      if (document.getElementById("den-boot-cover")) {
        return;
      }

      if (phaseRef.current === "running") {
        return;
      }

      showTimerRef.current = window.setTimeout(() => {
        if (document.getElementById("den-boot-cover")) return;
        shownAtRef.current = performance.now();
        setPhaseSync("running");
      }, SHOW_AFTER_MS);
      return;
    }

    if (phaseRef.current === "running") {
      const elapsed =
        shownAtRef.current !== null ? performance.now() - shownAtRef.current : KEEP_AT_LEAST_MS;
      const wait = Math.max(0, KEEP_AT_LEAST_MS - elapsed);

      if (wait > 0) {
        holdTimerRef.current = window.setTimeout(() => {
          setPhaseSync("finishing");
        }, wait);
      } else {
        setPhaseSync("finishing");
      }
    }
  }, [isNavigating]);

  useEffect(() => {
    if (phase !== "finishing") return;
    const timer = window.setTimeout(() => {
      shownAtRef.current = null;
      setPhaseSync("idle");
    }, FINISH_FADE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    return () => {
      window.clearTimeout(showTimerRef.current);
      window.clearTimeout(holdTimerRef.current);
    };
  }, []);

  const visible = phase !== "idle";

  return (
    <div
      className="den-route-progress"
      data-phase={phase}
      role="progressbar"
      aria-label="페이지 전환 진행 중"
      aria-hidden={!visible}
    >
      <span className="den-route-progress-beam" aria-hidden="true" />
      <span className="den-sr-only" aria-live="polite">
        {phase === "running" ? "다음 화면을 불러오는 중입니다." : ""}
      </span>
    </div>
  );
}
