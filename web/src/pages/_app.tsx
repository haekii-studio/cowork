import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { denApi, meQueryOptions } from "@/shared/api/den-api";
import { AppShell } from "@/shared/ui/layout/app-shell";

export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ context }) => {
    try {
      await context.queryClient.ensureQueryData(meQueryOptions());
    } catch {
      try {
        const status = await denApi.auth.setupStatus();
        if (status.needsSetup) {
          throw redirect({ to: "/setup" });
        }
      } catch (err) {
        if (err && typeof err === "object" && "to" in err) {
          throw err;
        }
      }
      throw redirect({ to: "/login" });
    }
  },
  // 초기 진입은 index.html 부트 스플래시가 덮고, 페이지 전환은 직전 화면을 유지하므로 별도 스피너를 두지 않습니다.
  pendingComponent: () => null,
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { data: user } = useSuspenseQuery(meQueryOptions());

  return (
    <AppShell user={user}>
      <Outlet />
    </AppShell>
  );
}
