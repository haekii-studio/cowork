import { createFileRoute } from "@tanstack/react-router";
import { MessagingWorkspace } from "@/features/messaging/messaging-workspace";
import { fellowApi, fellowQueryKeys } from "@/shared/api/fellow-api";
import { prefetchQuiet } from "@/shared/api/prefetch";

export const Route = createFileRoute("/_app/messages/$roomId")({
  loader: ({ context, params }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: fellowQueryKeys.messagingRooms,
        queryFn: () => fellowApi.messaging.listRooms(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: fellowQueryKeys.messagingRoom(params.roomId),
        queryFn: () => fellowApi.messaging.getRoom(params.roomId),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: fellowQueryKeys.messagingMessages(params.roomId),
        queryFn: () => fellowApi.messaging.listMessages(params.roomId, { limit: 50 }),
      }),
    ]),
  component: MessagesRoomPage,
});

function MessagesRoomPage() {
  const { roomId } = Route.useParams();
  return <MessagingWorkspace routeRoomId={roomId} />;
}
