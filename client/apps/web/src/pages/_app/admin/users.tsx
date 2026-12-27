import { createFileRoute, redirect } from "@tanstack/react-router";

type AdminUsersTab = "users" | "roles" | "teams";

export const Route = createFileRoute("/_app/admin/users")({
  validateSearch: (search: Record<string, unknown>): { tab?: AdminUsersTab } => {
    if (search.tab === "roles" || search.tab === "teams" || search.tab === "users") {
      return { tab: search.tab };
    }
    if (search.tab === "groups") return { tab: "roles" };
    return {};
  },
  beforeLoad: ({ search }) => {
    if (search.tab === "teams") {
      throw redirect({ to: "/admin/teams" });
    }
    if (search.tab === "roles") {
      throw redirect({ to: "/admin/roles" });
    }
    throw redirect({ to: "/admin/members" });
  },
  component: () => null,
});
