import { createFileRoute } from "@tanstack/react-router";
import { MessagingWorkspace } from "@/features/messaging/messaging-workspace";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";

export const Route = createFileRoute("/_app/messages/$roomId")({
  loader: ({ context, params }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.messagingRooms,
        queryFn: () => denApi.messaging.listRooms(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.messagingRoom(params.roomId),
        queryFn: () => denApi.messaging.getRoom(params.roomId),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.messagingMessages(params.roomId),
        queryFn: () => denApi.messaging.listMessages(params.roomId, { limit: 50 }),
      }),
    ]),
  component: MessagesRoomPage,
});

function MessagesRoomPage() {
  const { roomId } = Route.useParams();
  return <MessagingWorkspace routeRoomId={roomId} />;
}
