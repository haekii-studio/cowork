import { createFileRoute } from "@tanstack/react-router";
import { LocalProvidersSettingsView } from "@/features/local-providers/local-providers-settings-view";

export const Route = createFileRoute("/_app/account/local-providers")({
  component: LocalProvidersSettingsView,
});
