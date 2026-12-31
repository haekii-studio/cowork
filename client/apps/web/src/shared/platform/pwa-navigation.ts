import { useCallback } from "react";
import { useNavigate } from "@tanstack/react-router";

/**
 * TanStack Router의 현재 세션 히스토리 인덱스(`__TSR_index`)로 앱 내부 뒤로가기 가능 여부를 판별합니다.
 * 알림·딥링크로 바로 진입한 경우 `window.history.length`는 1보다 클 수 있으나 앱 내부 기록은 0이므로
 * `__TSR_index > 0`을 기준으로 안전하게 분기합니다.
 */
export function canNavigateBackInApp(): boolean {
  if (typeof window === "undefined") return false;
  const state = window.history.state as { __TSR_index?: unknown } | null;
  if (!state || typeof state !== "object") return false;
  return typeof state.__TSR_index === "number" && state.__TSR_index > 0;
}

/**
 * 스탠드얼론 PWA 등 브라우저 툴바가 없는 환경에서 빈 히스토리 뒤로가기 먹통을 막는 공용 훅입니다.
 * 앱 내부 이전 기록이 있으면 `history.back()`, 없으면 지정된 폴백 경로로 이동합니다.
 */
export function useSafeBack(fallbackTo: "/" | "/inbox" | "/plugins" = "/"): () => void {
  const navigate = useNavigate();
  return useCallback(() => {
    if (canNavigateBackInApp()) {
      window.history.back();
      return;
    }
    void navigate({ to: fallbackTo });
  }, [fallbackTo, navigate]);
}
