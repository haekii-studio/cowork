import { createFileRoute } from "@tanstack/react-router";
import { MessagingWorkspace } from "@/features/messaging/messaging-workspace";
import { fellowApi, fellowQueryKeys } from "@/shared/api/fellow-api";
import { prefetchQuiet } from "@/shared/api/prefetch";

export const Route = createFileRoute("/_app/")({
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: fellowQueryKeys.messagingRooms,
        queryFn: () => fellowApi.messaging.listRooms(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: fellowQueryKeys.messagingDirectory,
        queryFn: () => fellowApi.messaging.directory(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: fellowQueryKeys.teams,
        queryFn: () => fellowApi.teams.list(),
      }),
    ]),
  component: WorkspaceHomePage,
});

function WorkspaceHomePage() {
  return <MessagingWorkspace routeRoomId={null} />;
}
