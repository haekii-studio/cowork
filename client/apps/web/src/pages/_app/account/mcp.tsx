import { createFileRoute } from "@tanstack/react-router";
import { LocalMcpSettingsView } from "@/features/local-providers/local-mcp-settings-view";

export const Route = createFileRoute("/_app/account/mcp")({
  component: LocalMcpSettingsView,
});
