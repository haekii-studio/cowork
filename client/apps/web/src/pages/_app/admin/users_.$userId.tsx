import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/admin/users_/$userId")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/admin/members/$userId", params: { userId: params.userId } });
  },
  component: () => null,
});
