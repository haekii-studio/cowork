import { createFileRoute } from "@tanstack/react-router";
import { AdminSmtpPanel } from "@/features/admin/admin-smtp-panel";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { prefetchQuiet } from "@/shared/api/prefetch";

export const Route = createFileRoute("/_app/admin/mail")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: coworkQueryKeys.smtpSettings,
      queryFn: () => coworkApi.smtp.get(),
    }),
  component: AdminMailPage,
});

function AdminMailPage() {
  return <AdminSmtpPanel />;
}
