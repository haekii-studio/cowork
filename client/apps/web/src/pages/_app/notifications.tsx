import { useMemo, useRef, useState, type CSSProperties } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Divider,
  Select,
  Spinner,
  TextField,
  Tooltip,
  useToast,
} from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type { NotificationView } from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import {
  patchAllNotificationsRead,
  patchNotificationRead,
  restoreNotificationQueries,
  snapshotNotificationQueries,
} from "@/shared/lib/optimistic-notifications";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { useResizablePaneWidth } from "@/shared/lib/use-resizable-pane-width";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { usePageChrome } from "@/shared/ui/layout/page-chrome";
import { SplitResizer } from "@/shared/ui/layout/split-resizer";
import { UnifiedFilterSheet } from "@/shared/ui/table-controls";

export const Route = createFileRoute("/_app/notifications")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: coworkQueryKeys.notifications(false, 80),
      queryFn: () => coworkApi.notifications.list({ limit: 80 }),
    }),
  component: NotificationsPage,
});

function NotificationsPage() {
  const { sidebarToggle } = usePageChrome();
  const queryClient = useQueryClient();
  const toast = useToast();

  const workspaceRef = useRef<HTMLDivElement>(null);
  const filterSheetRef = useRef<HTMLDialogElement>(null);
  const markingIdsRef = useRef<Set<string>>(new Set());
  const [readFilter, setReadFilter] = useState<"all" | "unread">("all");
  const [appFilter, setAppFilter] = useState<string>("all");
  const [searchText, setSearchText] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  const {
    width: listWidth,
    dragging: listDragging,
    minWidth: listMinWidth,
    maxWidth: listMaxWidth,
    handleResizeStart: handleListResizeStart,
    handleReset: handleListReset,
    handleKeyDown: handleListKeyDown,
  } = useResizablePaneWidth({
    storageKey: "cowork:list-width:notifications",
    defaultWidth: 340,
    minWidth: 260,
    maxWidth: 480,
    containerRef: workspaceRef,
    minRemainingWidth: 360,
  });

  const debouncedSearch = useDebouncedValue(searchText, 200);

  const listQuery = useQuery({
    queryKey: coworkQueryKeys.notifications(false, 80),
    queryFn: () => coworkApi.notifications.list({ limit: 80 }),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => coworkApi.notifications.markRead(id),
    onMutate: async (id: string) => {
      await queryClient.cancelQueries({ queryKey: ["notifications"] });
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
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () => coworkApi.notifications.markAllRead(),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ["notifications"] });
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
        toast.show({
          title: `${res.markedCount}건의 알림을 모두 읽음 처리했어요.`,
          color: "success",
        });
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const allItems = useMemo(() => listQuery.data?.items ?? [], [listQuery.data]);
  const unreadCount = listQuery.data?.unreadCount ?? 0;

  const appOptions = useMemo(() => {
    const slugs = new Set<string>();
    for (const item of allItems) {
      if (item.appSlug) slugs.add(item.appSlug);
    }
    return Array.from(slugs).sort();
  }, [allItems]);

  const filteredItems = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return allItems.filter((item) => {
      if (readFilter === "unread" && item.readAt !== null) return false;
      if (appFilter !== "all") {
        if (appFilter === "__system__" && item.appSlug !== null) return false;
        if (appFilter !== "__system__" && item.appSlug !== appFilter) return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.body.toLowerCase().includes(q) ||
        (item.appSlug ?? "").toLowerCase().includes(q)
      );
    });
  }, [allItems, readFilter, appFilter, debouncedSearch]);

  const activeItem: NotificationView | null = useMemo(() => {
    if (filteredItems.length === 0) return null;
    if (selectedId) {
      const found = filteredItems.find((item) => item.id === selectedId);
      if (found) return found;
    }
    return filteredItems[0] ?? null;
  }, [filteredItems, selectedId]);

  const handleSelectItem = (item: NotificationView) => {
    setSelectedId(item.id);
    setMobileDetailOpen(true);
    if (item.readAt === null && !markingIdsRef.current.has(item.id)) {
      markingIdsRef.current.add(item.id);
      markReadMutation.mutate(item.id);
    }
  };

  const mobileView = mobileDetailOpen && activeItem ? "detail" : "list";

  return (
    <div
      ref={workspaceRef}
      className="cowork-inbox-workspace"
      data-mobile-view={mobileView}
      data-dragging={listDragging ? "" : undefined}
      style={{ "--cowork-inbox-list-width": `${listWidth}px` } as CSSProperties}
    >
      {/* 모바일 전용 iOS 26 리퀴드 글래스 헤더 */}
      <header className="cowork-inbox-mobile-bar cowork-mobile-only">
        <div className="cowork-mobile-title-row">
          {mobileView === "detail" ? (
            <Button
              type="button"
              variant="plain"
              size="s"
              className="cowork-header-icon-btn cowork-inbox-glass-btn"
              aria-label="알림 목록으로 돌아가기"
              onClick={() => setMobileDetailOpen(false)}
            >
              <Icon name="chevron-left" size={18} />
            </Button>
          ) : null}
          {mobileView === "detail" ? (
            <span className="cowork-mobile-title">알림함</span>
          ) : (
            <h1 className="cowork-mobile-title">알림함</h1>
          )}
        </div>

        <div className="cowork-page-bar-glass-group cowork-inbox-mobile-actions">
          {mobileView === "list" ? (
            <Button
              variant="plain"
              size="s"
              className="cowork-header-icon-btn"
              aria-label="모든 알림 읽음 처리"
              disabled={unreadCount === 0}
              loading={markAllMutation.isPending}
              onClick={() => markAllMutation.mutate()}
            >
              <Icon name="check-circle" size={18} />
            </Button>
          ) : null}
          <Button
            variant="plain"
            size="s"
            className="cowork-header-icon-btn"
            aria-label="알림 새로고침"
            loading={listQuery.isFetching}
            onClick={() => void listQuery.refetch()}
          >
            <Icon name="refresh" size={18} />
          </Button>
        </div>
      </header>

      {/* 좌측 알림 목록 열 (풀블리드 틴트 면) */}
      <section className="cowork-inbox-list-pane" aria-label="알림 목록">
        <div className="cowork-inbox-pane-head cowork-desktop-only">
          <div className="cowork-inbox-pane-head-left">
            {sidebarToggle}
            <h1 className="cowork-inbox-pane-title">알림함</h1>
            {unreadCount > 0 ? (
              <Badge color="brand" variant="filled" size="xs">
                {unreadCount}
              </Badge>
            ) : null}
          </div>
        </div>

        <div className="cowork-inbox-list-controls">
          <div
            className="cowork-inbox-filter-row"
            data-has-select={appOptions.length > 0 ? "" : undefined}
          >
            <TextField
              variant="filled"
              size="s"
              aria-label="알림 검색"
              placeholder="제목 · 내용 검색..."
              start={<Icon name="search" size={14} />}
              end={
                searchText ? (
                  <button
                    type="button"
                    className="cowork-table-search-clear"
                    aria-label="검색어 지우기"
                    onClick={() => setSearchText("")}
                  >
                    <Icon name="close" size={13} />
                  </button>
                ) : undefined
              }
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
            {appOptions.length > 0 ? (
              <>
                <Select
                  variant="filled"
                  size="s"
                  className="cowork-desktop-only"
                  aria-label="발신 앱 필터"
                  value={appFilter}
                  onChange={(e) => setAppFilter(e.target.value)}
                >
                  <option value="all">모든 앱</option>
                  <option value="__system__">Cowork 시스템</option>
                  {appOptions.map((slug) => (
                    <option key={slug} value={slug}>
                      {slug}
                    </option>
                  ))}
                </Select>
                <button
                  type="button"
                  className="cowork-search-filter-circle cowork-mobile-only"
                  data-active={appFilter !== "all" ? "" : undefined}
                  aria-label="알림 필터"
                  aria-haspopup="dialog"
                  onClick={() => filterSheetRef.current?.showModal()}
                >
                  <Icon name="sliders" size={17} />
                  {appFilter !== "all" ? <span className="cowork-search-filter-badge">1</span> : null}
                </button>
              </>
            ) : null}
          </div>
          <div className="cowork-pill-filter-rail" role="tablist" aria-label="읽음 상태 필터">
            {(
              [
                { value: "all", label: `전체 (${allItems.length})` },
                { value: "unread", label: `안 읽음 (${unreadCount})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={readFilter === opt.value}
                className="cowork-pill-filter-chip"
                data-active={readFilter === opt.value ? "" : undefined}
                onClick={() => setReadFilter(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {appFilter !== "all" ? (
            <div className="cowork-inbox-mobile-active-filter cowork-mobile-only">
              <button
                type="button"
                className="cowork-filter-chip-active-pill"
                onClick={() => setAppFilter("all")}
              >
                <span>{appFilter === "__system__" ? "Cowork 시스템" : appFilter}</span>
                <Icon name="close" size={11} />
              </button>
            </div>
          ) : null}
        </div>

        <div className="cowork-inbox-list-scroll" role="listbox" aria-label="받은 알림">
          {listQuery.isLoading ? (
            <div className="cowork-inbox-center-state">
              <Spinner size="s" label="알림 불러오는 중" />
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="cowork-inbox-center-state">
              <CoworkEmptyState
                size="m"
                hideIllustration="desktop"
                kind={searchText.trim() ? "search" : "all-done"}
                title={
                  readFilter === "unread"
                    ? "읽지 않은 알림이 없습니다"
                    : searchText.trim()
                      ? "검색 결과가 없습니다"
                      : "도착한 알림이 없습니다"
                }
                description="연결된 인앱에서 알림을 보내면 여기에 모여 상세 내용을 보고 바로 이동할 수 있습니다."
              />
            </div>
          ) : (
            filteredItems.map((item) => {
              const isSelected = activeItem?.id === item.id;
              const isUnread = item.readAt === null;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className="cowork-inbox-row"
                  data-selected={isSelected ? "" : undefined}
                  data-unread={isUnread ? "" : undefined}
                  onClick={() => handleSelectItem(item)}
                >
                  <span className="cowork-inbox-row-dot-col" aria-hidden="true">
                    {isUnread ? <span className="cowork-inbox-unread-dot" /> : null}
                  </span>
                  <div className="cowork-inbox-row-content">
                    <div className="cowork-inbox-row-top">
                      <span className="cowork-inbox-row-title">{item.title}</span>
                      <span className="cowork-inbox-row-time">
                        {formatRelativeDate(item.createdAt)}
                      </span>
                    </div>
                    {item.body ? <p className="cowork-inbox-row-preview">{item.body}</p> : null}
                    <div className="cowork-inbox-row-meta">
                      <Badge variant="outlined" size="xs">
                        <Icon name={item.appSlug ? "grid" : "bell"} size={11} />
                        <span>{item.appSlug ?? "Cowork"}</span>
                      </Badge>
                      {item.deepLinkPath ? (
                        <span className="cowork-inbox-row-link cowork-mono">{item.deepLinkPath}</span>
                      ) : null}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      <SplitResizer
        label="알림 목록 너비 조절"
        active={listDragging}
        edge="between"
        className="cowork-desktop-only"
        valueNow={listWidth}
        valueMin={listMinWidth}
        valueMax={listMaxWidth}
        onResizeStart={handleListResizeStart}
        onReset={handleListReset}
        onKeyDown={handleListKeyDown}
      />

      {/* 우측 알림 상세 열 (풀블리드 본문 면) */}
      <article className="cowork-inbox-detail-pane" aria-label="선택한 알림 상세">
        <div className="cowork-inbox-pane-head cowork-desktop-only">
          <div className="cowork-inbox-pane-head-left">
            {activeItem ? (
              <>
                <Badge color="brand" variant="filled" size="s">
                  <Icon name={activeItem.appSlug ? "grid" : "bell"} size={13} />
                  <span>{activeItem.appSlug ?? "Cowork 시스템"}</span>
                </Badge>
                <Badge
                  color={activeItem.readAt ? "neutral" : "success"}
                  variant="outlined"
                  size="xs"
                >
                  {activeItem.readAt ? "읽음" : "안 읽음"}
                </Badge>
              </>
            ) : null}
          </div>

          <div className="cowork-inbox-pane-head-right">
            <Button
              variant="plain"
              size="s"
              disabled={unreadCount === 0}
              loading={markAllMutation.isPending}
              start={<Icon name="check-circle" size={14} />}
              onClick={() => markAllMutation.mutate()}
            >
              모두 읽음
            </Button>
            <Tooltip content="알림 새로고침">
              <Button
                variant="plain"
                size="s"
                className="cowork-header-icon-btn"
                aria-label="알림 새로고침"
                loading={listQuery.isFetching}
                onClick={() => void listQuery.refetch()}
              >
                <Icon name="refresh" size={16} />
              </Button>
            </Tooltip>
          </div>
        </div>

        <div className="cowork-inbox-detail-scroll">
          {!activeItem ? (
            <div className="cowork-inbox-center-state">
              <CoworkEmptyState
                size="m"
                stage
                kind={
                  filteredItems.length === 0
                    ? searchText.trim()
                      ? "search"
                      : "all-done"
                    : "unselected"
                }
                title={
                  filteredItems.length === 0
                    ? readFilter === "unread"
                      ? "모든 알림을 확인했습니다"
                      : searchText.trim()
                        ? "일치하는 알림이 없습니다"
                        : "도착한 알림이 없습니다"
                    : "알림을 선택해 내용을 확인하세요"
                }
                description={
                  filteredItems.length === 0
                    ? "연결된 인앱에서 알림을 보내면 이곳에서 상세 내용을 바로 확인할 수 있습니다."
                    : "왼쪽 목록에서 알림을 누르면 상세 내용과 인앱 바로가기 링크가 표시됩니다."
                }
              />
            </div>
          ) : (
            <div className="cowork-inbox-detail-inner">
              <header className="cowork-inbox-detail-head">
                <div className="cowork-inbox-detail-mobile-meta cowork-mobile-only">
                  <Badge color="brand" variant="filled" size="s">
                    <Icon name={activeItem.appSlug ? "grid" : "bell"} size={13} />
                    <span>{activeItem.appSlug ?? "Cowork 시스템"}</span>
                  </Badge>
                  <Badge
                    color={activeItem.readAt ? "neutral" : "success"}
                    variant="outlined"
                    size="xs"
                  >
                    {activeItem.readAt ? "읽음" : "안 읽음"}
                  </Badge>
                </div>

                <time
                  className="cowork-inbox-detail-time"
                  dateTime={activeItem.createdAt}
                  title={formatFullDateTime(activeItem.createdAt)}
                >
                  {formatFullDateTime(activeItem.createdAt)}
                </time>
                <h2 className="cowork-inbox-detail-title">{activeItem.title}</h2>
              </header>

              <Divider decorative />

              <div className="cowork-inbox-detail-body">
                {activeItem.body ? (
                  <p className="cowork-inbox-detail-text">{activeItem.body}</p>
                ) : (
                  <p className="cowork-muted">추가 본문 내용이 없는 알림입니다.</p>
                )}
              </div>

              {activeItem.appSlug ? (
                <div className="cowork-inbox-deeplink-box">
                  <div className="cowork-inbox-deeplink-meta">
                    <span className="cowork-inbox-deeplink-icon" aria-hidden="true">
                      <Icon name="compass" variant="duotone" size={18} />
                    </span>
                    <div className="cowork-table-entity-text">
                      <div className="cowork-table-title">
                        탐색 워크스페이스에서 바로 이어서 처리
                      </div>
                      <div className="cowork-table-sub cowork-mono">
                        {activeItem.appSlug}
                        {activeItem.deepLinkPath ? ` · ${activeItem.deepLinkPath}` : ""}
                      </div>
                    </div>
                  </div>
                  <Button
                    color="brand"
                    variant="accent"
                    size="s"
                    start={<Icon name="arrow-right" size={14} />}
                    render={
                      <Link
                        to="/explore"
                        search={{
                          app: activeItem.appSlug,
                          path: activeItem.deepLinkPath ?? undefined,
                        }}
                      />
                    }
                  >
                    인앱에서 열기
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </article>

      {appOptions.length > 0 ? (
        <UnifiedFilterSheet
          sheetRef={filterSheetRef}
          title="알림 필터"
          groups={[
            {
              id: "read",
              label: "읽음 상태",
              value: readFilter,
              defaultValue: "all",
              options: [
                { value: "all", label: `전체 (${allItems.length})` },
                { value: "unread", label: `안 읽음 (${unreadCount})` },
              ],
              onChange: (next) => setReadFilter(next as "all" | "unread"),
            },
            {
              id: "app",
              label: "발신 앱",
              value: appFilter,
              defaultValue: "all",
              options: [
                { value: "all", label: "모든 앱" },
                { value: "__system__", label: "Cowork 시스템" },
                ...appOptions.map((slug) => ({ value: slug, label: slug })),
              ],
              onChange: (next) => setAppFilter(next),
            },
          ]}
          resultCount={listQuery.isLoading ? undefined : filteredItems.length}
          resultUnit="건"
          hasActiveFilters={readFilter !== "all" || appFilter !== "all"}
          onResetAll={() => {
            setReadFilter("all");
            setAppFilter("all");
          }}
        />
      ) : null}
    </div>
  );
}
