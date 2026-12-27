import { createFileRoute } from "@tanstack/react-router";
import { DesktopUpdatesSettingsView } from "@/features/updater/desktop-updates-settings-view";

export const Route = createFileRoute("/_app/account/updates")({
  component: AccountUpdatesPage,
});

function AccountUpdatesPage() {
  return <DesktopUpdatesSettingsView />;
}
