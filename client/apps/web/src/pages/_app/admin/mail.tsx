import { createFileRoute } from "@tanstack/react-router";
import { AdminSmtpPanel } from "@/features/admin/admin-smtp-panel";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";

export const Route = createFileRoute("/_app/admin/mail")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: denQueryKeys.smtpSettings,
      queryFn: () => denApi.smtp.get(),
    }),
  component: AdminMailPage,
});

function AdminMailPage() {
  return <AdminSmtpPanel />;
}
