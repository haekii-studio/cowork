import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/admin/smtp")({
  beforeLoad: () => {
    throw redirect({ to: "/admin/mail" });
  },
  component: () => null,
});
