import { createFileRoute } from "@tanstack/react-router";
import { MessagingWorkspace } from "@/features/messaging/messaging-workspace";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { prefetchQuiet } from "@/shared/api/prefetch";

export const Route = createFileRoute("/_app/messages/")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: coworkQueryKeys.messagingRooms,
      queryFn: () => coworkApi.messaging.listRooms(),
    }),
  component: MessagesIndexPage,
});

function MessagesIndexPage() {
  return <MessagingWorkspace routeRoomId={null} />;
}
