import { createFileRoute, redirect } from "@tanstack/react-router";
import { LocalMcpSettingsView } from "@/features/local-providers/local-mcp-settings-view";
import { isLocalProvidersUiEnabled } from "@/shared/platform/runtime";

export const Route = createFileRoute("/_app/account/mcp")({
  beforeLoad: () => {
    if (!isLocalProvidersUiEnabled()) {
      throw redirect({ to: "/account" });
    }
  },
  component: LocalMcpSettingsView,
});
