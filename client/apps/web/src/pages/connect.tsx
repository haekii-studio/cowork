import { createFileRoute, redirect } from "@tanstack/react-router";
import { ConnectHostView } from "@/features/hosts/connect-host-view";
import { isDesktopRuntime } from "@/shared/platform/runtime";

export const Route = createFileRoute("/connect")({
  beforeLoad: () => {
    if (!isDesktopRuntime()) {
      throw redirect({ to: "/login" });
    }
  },
  component: ConnectHostView,
});
