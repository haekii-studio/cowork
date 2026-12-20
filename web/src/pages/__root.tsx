import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import { ToastProvider } from "@haekii-studio/ui-react";
import { BrandingHeadSync, useWorkspaceBranding } from "@/app/providers/branding-sync";
import { RouteProgressBar } from "@/app/router/route-progress-bar";
import { brandingQueryOptions } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  loader: ({ context }) => prefetchQuiet(context.queryClient, brandingQueryOptions()),
  component: RootLayout,
});

function RootLayout() {
  const branding = useWorkspaceBranding();

  return (
    <ToastProvider label={`${branding.name} 알림`}>
      <BrandingHeadSync />
      <RouteProgressBar />
      <Outlet />
    </ToastProvider>
  );
}
