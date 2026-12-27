import { createFileRoute, redirect } from "@tanstack/react-router";
import { LocalProvidersSettingsView } from "@/features/local-providers/local-providers-settings-view";
import { isLocalProvidersUiEnabled } from "@/shared/platform/runtime";

export const Route = createFileRoute("/_app/account/local-providers")({
  beforeLoad: () => {
    if (!isLocalProvidersUiEnabled()) {
      throw redirect({ to: "/account" });
    }
  },
  component: LocalProvidersSettingsView,
});
