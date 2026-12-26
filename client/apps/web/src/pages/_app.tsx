import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import {
  hasUsableActiveHost,
  useHostCatalogState,
} from "@/features/hosts/host-catalog-store";
import { coworkApi, meQueryOptions } from "@/shared/api/cowork-api";
import { isDesktopRuntime } from "@/shared/platform/runtime";
import { AppShell } from "@/shared/ui/layout/app-shell";

export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ context }) => {
    if (isDesktopRuntime() && !hasUsableActiveHost()) {
      throw redirect({ to: "/connect" });
    }
    try {
      await context.queryClient.ensureQueryData(meQueryOptions());
      return;
    } catch {
      // 미인증 상태일 때 초기 설정 필요 여부를 확인합니다.
    }
    let needsSetup = false;
    try {
      const status = await coworkApi.auth.setupStatus();
      needsSetup = status.needsSetup;
    } catch {
      // 서버 일시 오류 시 로그인 화면으로 폴백합니다.
    }
    throw redirect({ to: needsSetup ? "/setup" : "/login" });
  },
  // 초기 진입은 index.html 부트 스플래시가 덮고, 페이지 전환은 직전 화면을 유지하므로 별도 스피너를 두지 않습니다.
  pendingComponent: () => null,
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const { catalog } = useHostCatalogState();

  return (
    <AppShell key={catalog.activeConnectionId ?? "web"} user={user}>
      <Outlet />
    </AppShell>
  );
}
