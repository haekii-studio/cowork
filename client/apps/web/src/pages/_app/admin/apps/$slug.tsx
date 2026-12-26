import { createFileRoute } from "@tanstack/react-router";
import { InAppHost } from "@/features/apps/in-app-host";

export const Route = createFileRoute("/_app/admin/apps/$slug")({
  validateSearch: (search: Record<string, unknown>): { path?: string } => ({
    path:
      typeof search.path === "string" && search.path.startsWith("/") ? search.path : undefined,
  }),
  component: AdminAppHostPage,
});

function AdminAppHostPage() {
  const { slug } = Route.useParams();
  const { path } = Route.useSearch();
  return <InAppHost slug={slug} mode="admin" deepLinkPath={path} />;
}
