import { createFileRoute } from "@tanstack/react-router";
import { MessagingWorkspace } from "@/features/messaging/messaging-workspace";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { prefetchQuiet } from "@/shared/api/prefetch";

export const Route = createFileRoute("/_app/")({
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.messagingRooms,
        queryFn: () => coworkApi.messaging.listRooms(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.messagingDirectory,
        queryFn: () => coworkApi.messaging.directory(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.teams,
        queryFn: () => coworkApi.teams.list(),
      }),
    ]),
  component: WorkspaceHomePage,
});

function WorkspaceHomePage() {
  return <MessagingWorkspace routeRoomId={null} />;
}
