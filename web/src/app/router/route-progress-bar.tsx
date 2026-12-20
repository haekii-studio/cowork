import { useRouterState } from "@tanstack/react-router";
import { PageProgress } from "@haekii-studio/ui-react";

/**
 * 브라우저 뷰포트 최상단 전체 너비(fixed top: 0)를 쓰는 SPA 라우트 전환 프로그레스 바.
 * 지연 임계(150ms)·최소 유지(280ms)·완료 스윕·부트 스플래시 중 억제는 Haekii UI PageProgress가 처리합니다.
 */
export function RouteProgressBar() {
  const isNavigating = useRouterState({
    select: (state) =>
      state.status === "pending" &&
      Boolean(state.resolvedLocation) &&
      state.location.href !== state.resolvedLocation?.href,
  });

  return <PageProgress active={isNavigating} label="다음 화면을 불러오는 중입니다." />;
}
