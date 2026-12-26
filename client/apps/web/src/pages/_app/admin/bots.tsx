import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/admin/bots")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { tab?: "bots" | "llm"; botId?: string } => ({
    tab: search.tab === "bots" || search.tab === "llm" ? search.tab : undefined,
    botId: typeof search.botId === "string" ? search.botId : undefined,
  }),
  beforeLoad: ({ search }) => {
    if (search.tab === "llm") {
      throw redirect({ to: "/admin/agents", search: { tab: "settings" } });
    }
    if (search.botId) {
      throw redirect({ to: "/admin/agents/$botId", params: { botId: search.botId } });
    }
    throw redirect({ to: "/admin/agents" });
  },
  component: () => null,
});
