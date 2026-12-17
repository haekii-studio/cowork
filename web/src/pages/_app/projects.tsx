import { createFileRoute, redirect } from "@tanstack/react-router";
import { meQueryOptions } from "@/shared/api/den-api";
import { isAdminRole } from "@/shared/lib/permissions";

export const Route = createFileRoute("/_app/projects")({
  beforeLoad: async ({ context }) => {
    const user = await context.queryClient.ensureQueryData(meQueryOptions());
    throw redirect({ to: isAdminRole(user.role) ? "/admin/projects" : "/account/developer" });
  },
  component: () => null,
});
