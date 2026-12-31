import { createRouter } from "@tanstack/react-router";
import { DEFAULT_BOOT_COVER_ID } from "@haekii-studio/ui/core/page-transition";
import { queryClient } from "@/shared/api/query-client";
import { isDesktopRuntime } from "@/shared/platform/runtime";
import { spaceOf } from "@/shared/ui/layout/nav";
import { routeTree } from "./routeTree.gen";

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function supportsViewTransitionTypes(): boolean {
  return (
    typeof CSS !== "undefined" &&
    typeof CSS.supports === "function" &&
    CSS.supports("selector(:active-view-transition-type(hkui-content))")
  );
}

function isStandaloneAuthRoute(pathname: string): boolean {
  return pathname === "/login" || pathname === "/install" || pathname.startsWith("/invite/");
}

function hasBlockingOverlay(): boolean {
  if (typeof document === "undefined") return true;
  if (document.getElementById(DEFAULT_BOOT_COVER_ID)) return true;
  if (document.querySelector("dialog[open], .cowork-phone-more-sheet")) return true;
  return false;
}

export const router = createRouter({
  routeTree,
  context: {
    queryClient,
  },
  defaultPreload: "intent",
  defaultPreloadStaleTime: 0,
  // 페이지 전환 중 현재 화면을 유지해 스켈레톤 깜박임을 없애고, 느린 전환은 최상단 PageProgress로 안내합니다.
  defaultPendingMs: Number.POSITIVE_INFINITY,
  // 데이터 캐시의 단일 진실 원천은 TanStack Query에 위임합니다.
  defaultGcTime: 0,
  defaultViewTransition: {
    types: ({ fromLocation, toLocation, pathChanged }) => {
      if (!fromLocation || !pathChanged) return false;
      // Electron 35(Chromium 134) 합성기 블랙아웃 방지를 위해 데스크톱에서는 View Transitions를 끕니다.
      if (isDesktopRuntime()) return false;
      // 워크스페이스 ↔ 설정 셸 경계 전환은 루트 높이(100% ↔ auto)가 함께 바뀌어 스냅샷이 깨질 수 있으므로 제외합니다.
      if (spaceOf(fromLocation.pathname) !== spaceOf(toLocation.pathname)) return false;
      if (prefersReducedMotion()) return false;
      if (!supportsViewTransitionTypes()) return false;
      if (hasBlockingOverlay()) return false;
      if (
        isStandaloneAuthRoute(fromLocation.pathname) ||
        isStandaloneAuthRoute(toLocation.pathname)
      ) {
        return false;
      }
      if (
        typeof document !== "undefined" &&
        document.documentElement.matches(":active-view-transition")
      ) {
        return false;
      }
      return ["hkui-content"];
    },
  },
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
