import type { QueryClient } from "@tanstack/react-query";
import { coworkQueryKeys } from "@/shared/api/query-keys";
import type { NotificationListView } from "@/shared/api/types";

export type NotificationQuerySnapshot = Array<
  [readonly unknown[], NotificationListView | undefined]
>;

function isNotificationListView(value: unknown): value is NotificationListView {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as NotificationListView).items) &&
    typeof (value as NotificationListView).unreadCount === "number"
  );
}

export function snapshotNotificationQueries(
  queryClient: QueryClient,
): NotificationQuerySnapshot {
  return queryClient.getQueriesData<NotificationListView>({
    queryKey: coworkQueryKeys.notificationsListRoot,
  });
}

export function restoreNotificationQueries(
  queryClient: QueryClient,
  snapshot: NotificationQuerySnapshot,
): void {
  for (const [key, data] of snapshot) {
    queryClient.setQueryData(key, data);
  }
}

export function patchNotificationRead(
  queryClient: QueryClient,
  notificationId: string,
  readAtIso = new Date().toISOString(),
): void {
  queryClient.setQueriesData<NotificationListView>(
    { queryKey: coworkQueryKeys.notificationsListRoot },
    (prev) => {
      if (!isNotificationListView(prev)) return prev;
      let changedUnread = false;
      const items = prev.items.map((item) => {
        if (item.id !== notificationId || item.readAt !== null) return item;
        changedUnread = true;
        return { ...item, readAt: readAtIso };
      });
      if (!changedUnread) return prev;
      return {
        ...prev,
        unreadCount: Math.max(0, prev.unreadCount - 1),
        items,
      };
    },
  );
}

export function patchAllNotificationsRead(
  queryClient: QueryClient,
  readAtIso = new Date().toISOString(),
): void {
  queryClient.setQueriesData<NotificationListView>(
    { queryKey: coworkQueryKeys.notificationsListRoot },
    (prev) => {
      if (!isNotificationListView(prev)) return prev;
      const hasUnread = prev.unreadCount > 0 || prev.items.some((item) => item.readAt === null);
      if (!hasUnread) return prev;
      return {
        ...prev,
        unreadCount: 0,
        items: prev.items.map((item) =>
          item.readAt === null ? { ...item, readAt: readAtIso } : item,
        ),
      };
    },
  );
}
