import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/admin/groups")({
  beforeLoad: () => {
    throw redirect({ to: "/admin/users", search: { tab: "groups" } });
  },
  component: () => null,
});
