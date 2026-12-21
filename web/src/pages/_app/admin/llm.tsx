import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/admin/llm")({
  beforeLoad: () => {
    throw redirect({ to: "/admin/bots", search: { tab: "llm" } });
  },
  component: () => null,
});
