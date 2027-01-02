import { createFileRoute } from "@tanstack/react-router";
import { InboxPanel } from "@/features/workspace/inbox-panel";
import { fellowApi, fellowQueryKeys } from "@/shared/api/fellow-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { useIsMobile } from "@/shared/lib/use-is-mobile";

export const Route = createFileRoute("/_app/inbox")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: fellowQueryKeys.notifications(false, 80),
      queryFn: () => fellowApi.notifications.list({ limit: 80 }),
    }),
  component: InboxPage,
});

function InboxPage() {
  const isMobile = useIsMobile();
  if (isMobile) {
    return <InboxPanel mode="mobile" />;
  }
  return (
    <div className="flex-1 min-h-0 flex justify-center bg-surface-raised/50 p-6 overflow-y-auto">
      <div className="w-full max-w-[680px] rounded-[12px] border border-surface bg-surface overflow-hidden flex flex-col min-h-[540px]">
        <InboxPanel mode="panel" />
      </div>
    </div>
  );
}
