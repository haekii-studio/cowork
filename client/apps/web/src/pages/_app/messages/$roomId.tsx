import { createFileRoute } from "@tanstack/react-router";
import { MessagingWorkspace } from "@/features/messaging/messaging-workspace";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { prefetchQuiet } from "@/shared/api/prefetch";

export const Route = createFileRoute("/_app/messages/$roomId")({
  loader: ({ context, params }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.messagingRooms,
        queryFn: () => coworkApi.messaging.listRooms(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.messagingRoom(params.roomId),
        queryFn: () => coworkApi.messaging.getRoom(params.roomId),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.messagingMessages(params.roomId),
        queryFn: () => coworkApi.messaging.listMessages(params.roomId, { limit: 50 }),
      }),
    ]),
  component: MessagesRoomPage,
});

function MessagesRoomPage() {
  const { roomId } = Route.useParams();
  return <MessagingWorkspace routeRoomId={roomId} />;
}
