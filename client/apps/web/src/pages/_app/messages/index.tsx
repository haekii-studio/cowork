import { createFileRoute } from "@tanstack/react-router";
import { MessagingWorkspace } from "@/features/messaging/messaging-workspace";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";

export const Route = createFileRoute("/_app/messages/")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: denQueryKeys.messagingRooms,
      queryFn: () => denApi.messaging.listRooms(),
    }),
  component: MessagesIndexPage,
});

function MessagesIndexPage() {
  return <MessagingWorkspace routeRoomId={null} />;
}
