import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Link, Outlet, type ErrorComponentProps } from "@tanstack/react-router";
import { Button, ToastProvider } from "@haekii-studio/ui-react";
import { BrandingHeadSync, useWorkspaceBranding } from "@/shared/model/branding-sync";
import { RouteProgressBar } from "@/app/router/route-progress-bar";
import { DesktopHostBridgeSync } from "@/features/hosts";
import { hasUsableActiveHost } from "@/features/hosts";
import { PwaStatusBanners } from "@/features/pwa";
import { brandingQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { isDesktopRuntime } from "@/shared/platform/runtime";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
// 코드 분할 보존: AppShell·사이드바가 초기 index 번들에 함께 묶이지 않도록 타이틀바를 직접 import합니다.
import { DesktopTitlebar } from "@/widgets/app-shell/desktop-titlebar";

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  loader: ({ context }) => {
    if (isDesktopRuntime() && !hasUsableActiveHost()) {
      return Promise.resolve();
    }
    return prefetchQuiet(context.queryClient, brandingQueryOptions());
  },
  component: RootLayout,
  notFoundComponent: RootNotFound,
  errorComponent: RootError,
});

function RootLayout() {
  const branding = useWorkspaceBranding();

  return (
    <ToastProvider label={`${branding.name} 알림`}>
      <DesktopTitlebar />
      <BrandingHeadSync />
      <DesktopHostBridgeSync />
      <RouteProgressBar />
      <PwaStatusBanners />
      <Outlet />
    </ToastProvider>
  );
}

function RootNotFound() {
  return (
    <div style={{ minHeight: "calc(100dvh - var(--cowork-titlebar-h, 0px))", display: "flex", alignItems: "center" }}>
      <CoworkEmptyState
        stage
        kind="not-found"
        title="페이지를 찾을 수 없습니다"
        description="주소가 잘못되었거나 이미 이동·삭제된 화면일 수 있습니다."
        actions={
          <Button color="brand" size="s" render={<Link to="/" />}>
            홈으로 돌아가기
          </Button>
        }
      />
    </div>
  );
}

function RootError({ error, reset }: ErrorComponentProps) {
  const offline = typeof navigator !== "undefined" && !navigator.onLine;
  const status = error instanceof ProblemDetailsError ? error.status : 0;
  const kind = offline ? "offline" : status === 403 ? "no-access" : status === 404 ? "not-found" : "error";
  const title = offline
    ? "네트워크 연결을 기다리고 있습니다"
    : status === 403
      ? "접근 권한이 필요합니다"
      : status === 404
        ? "요청한 항목을 찾을 수 없습니다"
        : "화면을 불러오는 중 문제가 생겼습니다";
  const description =
    error instanceof ProblemDetailsError
      ? error.message
      : offline
        ? "연결이 복구되면 다시 시도해 주세요."
        : "잠시 후 다시 시도하거나 홈으로 이동해 주세요.";

  return (
    <div style={{ minHeight: "calc(100dvh - var(--cowork-titlebar-h, 0px))", display: "flex", alignItems: "center" }}>
      <CoworkEmptyState
        stage
        kind={kind}
        title={title}
        description={description}
        actions={
          <>
            <Button color="brand" size="s" onClick={() => reset()}>
              다시 시도
            </Button>
            <Button variant="outlined" size="s" render={<Link to="/" />}>
              홈으로
            </Button>
          </>
        }
      />
    </div>
  );
}
