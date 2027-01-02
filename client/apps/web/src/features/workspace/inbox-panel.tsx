import { useMemo, useRef, useState, type CSSProperties } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  ChatApprovalView,
  ChatRoomDetailView,
  NotificationView,
} from "@/shared/api/types";
import { formatIsoDatesInText, formatRelativeDate } from "@/shared/lib/format-date";
import {
  patchAllNotificationsRead,
  patchNotificationRead,
  restoreNotificationQueries,
  snapshotNotificationQueries,
} from "@/shared/lib/optimistic-notifications";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { useResizablePanel, WorkspacePanelResizer } from "@/shared/ui/layout/panel-resizer";
import { WorkspaceAsideBackdrop } from "@/shared/ui/layout/workspace-aside-backdrop";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";
import {
  useRemoveMessageBookmark,
  useSavedBookmarks,
} from "./bookmarks-adapter";

type InboxTab = "all" | "approvals" | "mentions" | "saved";

interface InboxPanelProps {
  mode: "panel" | "mobile";
  overlay?: boolean;
  onClose?: () => void;
}

interface ApprovalInboxItem {
  approval: ChatApprovalView;
  roomTitle: string;
}

/**
 * 글로벌 받은함 (C-3 데스크톱 우측 340px L1 패널 · C-2M 모바일 전체 화면).
 */
export function InboxPanel({ mode, overlay = false, onClose }: InboxPanelProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { setPanelResizing } = useWorkspaceShell();
  const { setPanelNode, width, resizerProps } = useResizablePanel({
    storageKey: "cowork:ws:aside-inbox-width:v2",
    defaultWidth: 560,
    minWidth: 320,
    maxWidth: 640,
    edge: "start",
    overlay,
    maxViewportRatio: 0.5,
    onResizingChange: setPanelResizing,
  });
  const [activeTab, setActiveTab] = useState<InboxTab>("all");
  const bookmarks = useSavedBookmarks();
  const removeMessageBookmark = useRemoveMessageBookmark();
  const markingIdsRef = useRef<Set<string>>(new Set());

  const notificationsQuery = useQuery({
    queryKey: coworkQueryKeys.notifications(false, 80),
    queryFn: () => coworkApi.notifications.list({ limit: 80 }),
    staleTime: 15_000,
  });

  const roomsQuery = useQuery({
    queryKey: coworkQueryKeys.messagingRooms,
    queryFn: () => coworkApi.messaging.listRooms(),
    staleTime: 15_000,
  });

  const botRooms = useMemo(
    () => (roomsQuery.data ?? []).filter((r) => r.botCount > 0).slice(0, 8),
    [roomsQuery.data],
  );

  const approvalsQuery = useQuery({
    queryKey: ["inbox", "pending-approvals", botRooms.map((r) => r.id).join(",")],
    enabled: botRooms.length > 0,
    staleTime: 20_000,
    queryFn: async (): Promise<ApprovalInboxItem[]> => {
      const now = Date.now();
      const results = await Promise.allSettled(
        botRooms.map((room) => {
          const roomKey = coworkQueryKeys.messagingRoom(room.id);
          const cached = queryClient.getQueryData<ChatRoomDetailView>(roomKey);
          const state = queryClient.getQueryState(roomKey);
          if (cached && state && now - state.dataUpdatedAt < 20_000) {
            return Promise.resolve(cached);
          }
          return coworkApi.messaging.getRoom(room.id);
        }),
      );
      const items: ApprovalInboxItem[] = [];
      for (const res of results) {
        if (res.status !== "fulfilled") continue;
        for (const approval of res.value.pendingApprovals) {
          if (approval.status === "pending") {
            items.push({ approval, roomTitle: res.value.title });
          }
        }
      }
      return items.sort(
        (a, b) =>
          new Date(b.approval.createdAt).getTime() -
          new Date(a.approval.createdAt).getTime(),
      );
    },
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => coworkApi.notifications.markRead(id),
    onMutate: async (id: string) => {
      await queryClient.cancelQueries({ queryKey: coworkQueryKeys.notificationsListRoot });
      const snapshot = snapshotNotificationQueries(queryClient);
      patchNotificationRead(queryClient, id);
      return { snapshot };
    },
    onError: (err, _id, context) => {
      if (context) {
        restoreNotificationQueries(queryClient, context.snapshot);
      }
      toast.show({
        title:
          err instanceof ProblemDetailsError
            ? err.message
            : "읽음 처리를 하지 못했어요. 잠시 후 다시 시도해 주세요.",
        color: "danger",
      });
    },
    onSettled: (_data, _err, id) => {
      markingIdsRef.current.delete(id);
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.notificationsListRoot });
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => coworkApi.notifications.markAllRead(),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: coworkQueryKeys.notificationsListRoot });
      const snapshot = snapshotNotificationQueries(queryClient);
      patchAllNotificationsRead(queryClient);
      return { snapshot };
    },
    onError: (err, _vars, context) => {
      if (context) {
        restoreNotificationQueries(queryClient, context.snapshot);
      }
      toast.show({
        title:
          err instanceof ProblemDetailsError
            ? err.message
            : "모두 읽음 처리를 하지 못했어요. 잠시 후 다시 시도해 주세요.",
        color: "danger",
      });
    },
    onSuccess: (res) => {
      if (res.markedCount > 0) {
        toast.show({ title: `${res.markedCount}건을 모두 읽음 처리했어요.`, color: "success" });
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.notificationsListRoot });
    },
  });

  const notifications = useMemo(
    () => notificationsQuery.data?.items ?? [],
    [notificationsQuery.data],
  );
  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;
  const pendingApprovals = useMemo(
    () => approvalsQuery.data ?? [],
    [approvalsQuery.data],
  );

  const mentionNotifications = useMemo(
    () =>
      notifications.filter(
        (n) =>
          !n.appSlug ||
          n.title.includes("멘션") ||
          n.body.includes("@"),
      ),
    [notifications],
  );

  const totalCount = pendingApprovals.length + notifications.length;

  const visibleNotifications: NotificationView[] =
    activeTab === "all"
      ? notifications
      : activeTab === "mentions"
        ? mentionNotifications
        : [];

  const showApprovals = activeTab === "all" || activeTab === "approvals";
  const showSaved = activeTab === "all" || activeTab === "saved";

  const handleOpenNotification = (item: NotificationView) => {
    if (item.readAt === null && !markingIdsRef.current.has(item.id)) {
      markingIdsRef.current.add(item.id);
      markReadMutation.mutate(item.id);
    }
    if (item.appSlug) {
      void navigate({
        to: "/apps/$slug",
        params: { slug: item.appSlug },
        search: { path: item.deepLinkPath ?? undefined },
      });
      onClose?.();
      return;
    }
    if (item.deepLinkPath && item.deepLinkPath.startsWith("/messages/")) {
      const roomId = item.deepLinkPath.replace("/messages/", "").split(/[?#]/)[0];
      if (roomId) {
        void navigate({ to: "/messages/$roomId", params: { roomId } });
        onClose?.();
      }
    }
  };

  const tabs: Array<{ id: InboxTab; label: string; count?: number }> = [
    { id: "all", label: "전체", count: totalCount || undefined },
    { id: "approvals", label: "승인", count: pendingApprovals.length || undefined },
    { id: "mentions", label: "멘션", count: mentionNotifications.length || undefined },
    { id: "saved", label: "저장됨", count: bookmarks.length || undefined },
  ];

  const isEmpty =
    (!showApprovals || pendingApprovals.length === 0) &&
    visibleNotifications.length === 0 &&
    (!showSaved || bookmarks.length === 0);

  const renderContent = () => (
    <div className="flex flex-col gap-2">
      {showApprovals
        ? pendingApprovals.map(({ approval, roomTitle }) => (
            <div
              key={approval.id}
              className="rounded-[10px] bg-warning-quiet/75 p-3 flex flex-col gap-2"
            >
              <div className="flex items-center justify-between text-[11px] gap-2">
                <span className="font-semibold text-warning-on-quiet truncate">
                  에이전트 승인 대기 · {roomTitle}
                </span>
                <span className="text-quiet shrink-0">
                  {formatRelativeDate(approval.createdAt)}
                </span>
              </div>
              <p className="text-[12.5px] font-medium text-normal m-0">
                {approval.title}
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="h-7 px-2.5 rounded-[7px] bg-brand hover:opacity-90 text-brand-on-loud text-[11.5px] font-medium"
                  onClick={() => {
                    void navigate({
                      to: "/messages/$roomId",
                      params: { roomId: approval.roomId },
                    });
                    onClose?.();
                  }}
                >
                  승인 보기
                </button>
              </div>
            </div>
          ))
        : null}

      {visibleNotifications.length > 0 ? (
        <div className="flex flex-col divide-y divide-surface/70">
          {visibleNotifications.map((item) => {
            const isUnread = item.readAt === null;
            return (
              <button
                key={item.id}
                type="button"
                className="w-full py-3 flex flex-col gap-1 text-left hover:bg-surface-hover active:bg-surface-active transition-colors rounded-[6px] px-1 -mx-1"
                onClick={() => handleOpenNotification(item)}
              >
                <div className="flex items-center gap-1.5 text-[11px] w-full">
                  <span className="px-1.5 py-[1px] rounded-[4px] bg-brand-quiet text-normal font-medium">
                    {item.appSlug ? "외부 제품" : "알림"}
                  </span>
                  <span className="text-quiet truncate">
                    {item.appSlug ?? "워크스페이스"}
                  </span>
                  {isUnread ? (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-danger shrink-0"
                      aria-label="읽지 않음"
                    />
                  ) : null}
                  <span className="text-quiet ml-auto shrink-0">
                    {formatRelativeDate(item.createdAt)}
                  </span>
                </div>
                <p className="text-[12.5px] font-medium leading-[1.45] text-normal m-0 break-words">
                  {formatIsoDatesInText(item.title)}
                </p>
                {item.body ? (
                  <p className="text-[12px] leading-[1.45] text-quiet m-0 line-clamp-2 break-words">
                    {formatIsoDatesInText(item.body)}
                  </p>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {showSaved && bookmarks.length > 0 ? (
        <div className="flex flex-col divide-y divide-surface/70">
          {bookmarks.map((bm) => (
            <div key={bm.messageId} className="py-3 flex flex-col gap-1">
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="px-1.5 py-[1px] rounded-[4px] bg-brand-quiet text-normal font-medium">
                  저장됨
                </span>
                <span className="text-quiet truncate">{bm.roomTitle}</span>
                <button
                  type="button"
                  className="ml-auto text-quiet hover:text-normal p-0.5"
                  aria-label="저장 해제"
                  onClick={() => removeMessageBookmark(bm.messageId)}
                >
                  <Icon name="close" size={12} />
                </button>
              </div>
              <button
                type="button"
                className="text-left text-[12.5px] leading-[1.5] text-normal hover:underline m-0"
                onClick={() => {
                  if (!bm.roomId) return;
                  void navigate({
                    to: "/messages/$roomId",
                    params: { roomId: bm.roomId },
                  });
                  onClose?.();
                }}
              >
                <strong className="font-medium">{bm.senderName}</strong>{" "}
                <span className="text-quiet">{bm.bodyText}</span>
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {isEmpty && !notificationsQuery.isLoading ? (
        <div className="py-10">
          <CoworkEmptyState
            size="m"
            kind={activeTab === "saved" ? "empty" : "all-done"}
            title={
              activeTab === "saved"
                ? "저장한 메시지가 없어요"
                : activeTab === "approvals"
                  ? "대기 중인 승인 요청이 없어요"
                  : "새로운 알림이 없어요"
            }
            description={
              activeTab === "saved"
                ? "대화 중 필요한 메시지를 저장하면 여기서 바로 다시 볼 수 있어요."
                : "멘션과 에이전트 승인 요청, 외부 제품 알림이 이곳에 모여요."
            }
          />
        </div>
      ) : null}
    </div>
  );

  if (mode === "mobile") {
    return (
      <div className="h-dvh max-h-dvh bg-surface flex flex-col overflow-hidden">
        <header className="cowork-mobile-bar">
          <div className="cowork-mobile-bar-left">
            <h1 className="text-[20px] font-semibold tracking-[-0.025em] text-normal m-0 pl-1">
              알림
            </h1>
          </div>
          <div className="cowork-mobile-bar-right">
            <button
              type="button"
              className="text-[13px] font-medium text-quiet hover:text-normal inline-flex items-center min-h-9 px-2.5 -mr-1.5 disabled:opacity-45"
              disabled={unreadCount === 0 || markAllReadMutation.isPending}
              onClick={() => markAllReadMutation.mutate()}
            >
              모두 읽음
            </button>
          </div>
        </header>

        <div
          className="shrink-0 pt-[calc(64px+env(safe-area-inset-top,0px))] pb-2.5 px-5 flex items-center gap-1.5 overflow-x-auto bg-surface border-b border-surface/60"
          role="tablist"
          aria-label="알림 분류"
        >
          {tabs.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                className={`h-9 px-3.5 rounded-full text-[13px] font-medium inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer ${
                  selected
                    ? "bg-brand text-brand-on-loud"
                    : "bg-surface-lowered text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active"
                }`}
                onClick={() => setActiveTab(tab.id)}
              >
                <span>{tab.label}</span>
                {tab.count ? (
                  <span className="tabular-nums opacity-85">{tab.count}</span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pt-3 pb-[calc(96px+env(safe-area-inset-bottom,0px))] px-5">
          {renderContent()}
        </div>
      </div>
    );
  }

  return (
    <>
      {overlay ? (
        <WorkspaceAsideBackdrop open={overlay} label="받은함 닫기" onClose={() => onClose?.()} />
      ) : null}
      <aside
        ref={setPanelNode}
        className="cowork-inbox-panel"
        data-overlay={overlay ? "true" : undefined}
        style={{ "--cowork-aside-width": `${width}px` } as CSSProperties}
        aria-label="받은함"
      >
        <WorkspacePanelResizer
          {...resizerProps}
          label="받은함 패널 너비 조절"
        />
        <div className="h-14 px-4 border-b border-surface flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Icon name="inbox-line" variant="duotone" size={17} className="text-normal" />
            <span className="text-[13.5px] font-semibold text-normal">받은함</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="text-[11.5px] font-medium text-quiet hover:text-normal disabled:opacity-45"
              disabled={unreadCount === 0 || markAllReadMutation.isPending}
              onClick={() => markAllReadMutation.mutate()}
            >
              모두 읽음
            </button>
            {onClose ? (
              <button
                type="button"
                className="w-6 h-6 rounded-[6px] bg-surface-lowered hover:bg-surface-hover active:bg-surface-active text-quiet inline-flex items-center justify-center"
                aria-label="받은함 닫기"
                onClick={onClose}
              >
                <Icon name="close" size={13} />
              </button>
            ) : null}
          </div>
        </div>

        <div
          className="px-4 h-10 border-b border-surface flex items-center gap-4 text-[12px] shrink-0"
          role="tablist"
          aria-label="받은함 분류"
        >
          {tabs.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                className={`h-full border-b-2 inline-flex items-center gap-1 transition-colors ${
                  selected
                    ? "border-brand font-semibold text-normal"
                    : "border-transparent text-quiet hover:text-normal"
                }`}
                onClick={() => setActiveTab(tab.id)}
              >
                <span>{tab.label}</span>
                {tab.count ? (
                  <span className="tabular-nums text-[11px]">{tab.count}</span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="flex-1 min-h-0 cowork-sb-scroll px-4 py-3">
          {renderContent()}
        </div>
      </aside>
    </>
  );
}
