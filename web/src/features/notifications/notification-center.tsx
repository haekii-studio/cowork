import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  ModalDialog,
  SegmentedControl,
  Spinner,
  useToast,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import type { NotificationView } from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";

interface NotificationCenterDialogProps {
  open: boolean;
  onClose: () => void;
}

export function NotificationCenterDialog({ open, onClose }: NotificationCenterDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [filter, setFilter] = useState<"all" | "unread">("all");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const listQuery = useQuery({
    queryKey: denQueryKeys.notifications(filter === "unread"),
    queryFn: () => denApi.notifications.list({ unreadOnly: filter === "unread", limit: 40 }),
    enabled: open,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => denApi.notifications.markRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () => denApi.notifications.markAllRead(),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      if (res.markedCount > 0) {
        toast.show({ title: `${res.markedCount}건의 알림을 모두 읽음 처리했습니다.`, color: "success" });
      }
    },
  });

  const handleClickItem = async (item: NotificationView) => {
    if (!item.readAt) {
      markReadMutation.mutate(item.id);
    }
    onClose();
    if (item.appSlug) {
      await navigate({
        to: "/apps/$slug",
        params: { slug: item.appSlug },
        search: item.deepLinkPath ? { path: item.deepLinkPath } : {},
      });
    }
  };

  const unreadCount = listQuery.data?.unreadCount ?? 0;
  const items = listQuery.data?.items ?? [];

  return (
    <ModalDialog
      id="den-notification-center"
      ref={dialogRef}
      size="m"
      placement="top"
      label="통합 알림 센터"
      onClose={onClose}
      className="den-notif-dialog"
    >
      <div className="den-notif-shell">
        <div className="den-notif-head">
          <div className="den-row" style={{ gap: "var(--hkui-sys-space-xs)" }}>
            <Icon name="bell" variant="duotone" size={18} />
            <h2 className="den-dialog-title">알림</h2>
            {unreadCount > 0 ? (
              <Badge color="brand" variant="filled" size="xs">
                {unreadCount}
              </Badge>
            ) : null}
          </div>

          <div className="den-row" style={{ gap: "var(--hkui-sys-space-2xs)" }}>
            {unreadCount > 0 ? (
              <Button
                type="button"
                variant="plain"
                size="xs"
                loading={markAllMutation.isPending}
                onClick={() => markAllMutation.mutate()}
              >
                모두 읽음
              </Button>
            ) : null}
            <Button
              type="button"
              variant="plain"
              size="xs"
              aria-label="알림 닫기"
              onClick={onClose}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>
        </div>

        <div className="den-notif-toolbar">
          <SegmentedControl
            size="s"
            fit="equal"
            label="알림 필터"
            value={filter}
            onValueChange={(next) => setFilter(next as "all" | "unread")}
            options={[
              { value: "all", label: "전체" },
              { value: "unread", label: `안 읽음${unreadCount > 0 ? ` (${unreadCount})` : ""}` },
            ]}
          />
        </div>

        <div className="den-notif-list" role="list" aria-label="알림 목록">
          {listQuery.isLoading ? (
            <div className="den-notif-loading">
              <Spinner size="s" label="알림 불러오는 중" />
            </div>
          ) : items.length === 0 ? (
            <div className="den-notif-empty">
              <DenEmptyState
                size="s"
                kind="empty"
                title={filter === "unread" ? "읽지 않은 알림이 없습니다" : "도착한 알림이 없습니다"}
                description="연결된 인앱에서 알림을 보내면 여기에 모여 바로 이동할 수 있습니다."
              />
            </div>
          ) : (
            items.map((item) => {
              const unread = item.readAt === null;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="listitem"
                  className="den-notif-item"
                  data-unread={unread ? "" : undefined}
                  onClick={() => void handleClickItem(item)}
                >
                  <span className="den-notif-dot-col" aria-hidden="true">
                    {unread ? <span className="den-notif-unread-dot" /> : null}
                  </span>
                  <div className="den-notif-item-body">
                    <div className="den-notif-item-top">
                      <span className="den-notif-item-title">{item.title}</span>
                      <span
                        className="den-notif-item-time"
                        title={formatFullDateTime(item.createdAt)}
                      >
                        {formatRelativeDate(item.createdAt)}
                      </span>
                    </div>
                    {item.body ? <p className="den-notif-item-desc">{item.body}</p> : null}
                    <div className="den-notif-item-meta">
                      {item.appSlug ? (
                        <Badge variant="outlined" size="xs">
                          <Icon name="grid" size={11} />
                          <span>{item.appSlug}</span>
                        </Badge>
                      ) : (
                        <Badge variant="outlined" size="xs">
                          Den
                        </Badge>
                      )}
                      {item.deepLinkPath ? (
                        <span className="den-notif-deeplink">
                          <span className="den-mono">{item.deepLinkPath}</span>
                          <Icon name="arrow-right" size={11} />
                        </span>
                      ) : null}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </ModalDialog>
  );
}
