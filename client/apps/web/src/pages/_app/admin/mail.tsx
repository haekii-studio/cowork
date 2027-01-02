import { createFileRoute } from "@tanstack/react-router";
import { AdminSmtpPanel } from "@/features/admin/admin-smtp-panel";
import { fellowApi, fellowQueryKeys } from "@/shared/api/fellow-api";
import { prefetchQuiet } from "@/shared/api/prefetch";

export const Route = createFileRoute("/_app/admin/mail")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: fellowQueryKeys.smtpSettings,
      queryFn: () => fellowApi.smtp.get(),
    }),
  component: AdminMailPage,
});

function AdminMailPage() {
  return <AdminSmtpPanel />;
}
