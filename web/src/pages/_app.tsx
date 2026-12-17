import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Spinner } from "@haekii-studio/ui-react";
import { meQueryOptions } from "@/shared/api/den-api";
import { AppShell } from "@/shared/ui/layout/app-shell";

export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ context }) => {
    try {
      await context.queryClient.ensureQueryData(meQueryOptions());
    } catch {
      throw redirect({ to: "/login" });
    }
  },
  pendingComponent: () => (
    <div className="den-login-wrap">
      <Spinner size="l" label="인증 상태 확인 중" />
    </div>
  ),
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
