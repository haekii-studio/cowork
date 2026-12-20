import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/apps/$slug")({
  validateSearch: (search: Record<string, unknown>): { path?: string; consent?: string } => ({
    path:
      typeof search.path === "string" && search.path.startsWith("/") ? search.path : undefined,
    consent: String(search.consent ?? "") === "1" ? "1" : undefined,
  }),
  beforeLoad: ({ params, search }) => {
    throw redirect({
      to: "/explore",
      search: {
        app: params.slug,
        path: search.path,
        consent: search.consent,
      },
    });
  },
});
