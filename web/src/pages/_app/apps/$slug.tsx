import { createFileRoute } from "@tanstack/react-router";
import { InAppHost } from "@/features/apps/in-app-host";

export const Route = createFileRoute("/_app/apps/$slug")({
  validateSearch: (search: Record<string, unknown>): { path?: string; consent?: string } => ({
    path:
      typeof search.path === "string" && search.path.startsWith("/") ? search.path : undefined,
    consent: String(search.consent ?? "") === "1" ? "1" : undefined,
  }),
  component: AppLaunchPage,
});

function AppLaunchPage() {
  const { slug } = Route.useParams();
  const { path, consent } = Route.useSearch();
  return <InAppHost slug={slug} mode="user" deepLinkPath={path} initialConsentPreview={consent === "1"} />;
}
