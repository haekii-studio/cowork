import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { meQueryOptions } from "@/shared/api/cowork-api";
import { hasAnyAdminPermission } from "@/shared/lib/permissions";

export const Route = createFileRoute("/_app/admin")({
  beforeLoad: async ({ context }) => {
    const user = await context.queryClient.ensureQueryData(meQueryOptions());
    if (!hasAnyAdminPermission(user)) {
      throw redirect({ to: "/messages" });
    }
  },
  component: AdminLayout,
});

function AdminLayout() {
  return <Outlet />;
}
