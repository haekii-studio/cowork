import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/admin/llm")({
  beforeLoad: () => {
    throw redirect({ to: "/admin/agents", search: { tab: "settings" } });
  },
  component: () => null,
});
