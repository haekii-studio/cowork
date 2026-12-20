import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Divider,
  SegmentedControl,
  Select,
  Spinner,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import type { NotificationView } from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";

export const Route = createFileRoute("/_app/notifications")({
  component: NotificationsPage,
});

function NotificationsPage() {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [readFilter, setReadFilter] = useState<"all" | "unread">("all");
  const [appFilter, setAppFilter] = useState<string>("all");
  const [searchText, setSearchText] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  const debouncedSearch = useDebouncedValue(searchText, 200);

  const listQuery = useQuery({
    queryKey: denQueryKeys.notifications(false),
    queryFn: () => denApi.notifications.list({ limit: 80 }),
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
        toast.show({
          title: `${res.markedCount}건의 알림을 모두 읽음 처리했습니다.`,
          color: "success",
        });
      }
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
    if (item.readAt === null) {
      markReadMutation.mutate(item.id);
    }
  };

  return (
    <Page
      crumbs={[{ label: "알림함" }]}
      maxWidth="full"
      actions={
        <div className="den-row" style={{ gap: "var(--hkui-sys-space-2xs)" }}>
          <Button
            variant="outlined"
            size="s"
            disabled={unreadCount === 0}
            loading={markAllMutation.isPending}
            start={<Icon name="check-circle" size={14} />}
            onClick={() => markAllMutation.mutate()}
          >
            <span className="den-desktop-only">모두 읽음</span>
          </Button>
          <Button
            variant="plain"
            size="s"
            className="den-header-icon-btn"
            aria-label="알림 새로고침"
            loading={listQuery.isFetching}
            onClick={() => void listQuery.refetch()}
          >
            <Icon name="refresh" size={16} />
          </Button>
        </div>
      }
    >
      <div
        className="den-inbox-split"
        data-mobile-view={mobileDetailOpen && activeItem ? "detail" : "list"}
      >
        {/* 좌측 알림 목록 열 */}
        <section className="den-inbox-list-pane" aria-label="알림 목록">
          <div className="den-inbox-list-controls">
            <SegmentedControl
              size="s"
              fit="equal"
              label="읽음 상태 필터"
              value={readFilter}
              onValueChange={(next) => setReadFilter(next as "all" | "unread")}
              options={[
                { value: "all", label: `전체 (${allItems.length})` },
                { value: "unread", label: `안 읽음 (${unreadCount})` },
              ]}
            />
            <div
              className="den-inbox-filter-row"
              data-has-select={appOptions.length > 0 ? "" : undefined}
            >
              <TextField
                variant="filled"
                size="s"
                aria-label="알림 검색"
                placeholder="제목 · 내용 검색..."
                start={<Icon name="search" size={14} />}
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
              {appOptions.length > 0 ? (
                <Select
                  variant="filled"
                  size="s"
                  aria-label="발신 앱 필터"
                  value={appFilter}
                  onChange={(e) => setAppFilter(e.target.value)}
                >
                  <option value="all">모든 앱</option>
                  <option value="__system__">Den 시스템</option>
                  {appOptions.map((slug) => (
                    <option key={slug} value={slug}>
                      {slug}
                    </option>
                  ))}
                </Select>
              ) : null}
            </div>
          </div>

          <div className="den-inbox-list-scroll" role="listbox" aria-label="받은 알림">
            {listQuery.isLoading ? (
              <div className="den-inbox-center-state">
                <Spinner size="s" label="알림 불러오는 중" />
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="den-inbox-center-state">
                <DenEmptyState
                  size="s"
                  kind={searchText.trim() || readFilter === "unread" ? "search" : "empty"}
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
                    className="den-inbox-row"
                    data-selected={isSelected ? "" : undefined}
                    data-unread={isUnread ? "" : undefined}
                    onClick={() => handleSelectItem(item)}
                  >
                    <span className="den-inbox-row-dot-col" aria-hidden="true">
                      {isUnread ? <span className="den-inbox-unread-dot" /> : null}
                    </span>
                    <div className="den-inbox-row-content">
                      <div className="den-inbox-row-top">
                        <span className="den-inbox-row-title">{item.title}</span>
                        <span className="den-inbox-row-time">
                          {formatRelativeDate(item.createdAt)}
                        </span>
                      </div>
                      {item.body ? <p className="den-inbox-row-preview">{item.body}</p> : null}
                      <div className="den-inbox-row-meta">
                        <Badge variant="outlined" size="xs">
                          <Icon name={item.appSlug ? "grid" : "bell"} size={11} />
                          <span>{item.appSlug ?? "Den"}</span>
                        </Badge>
                        {item.deepLinkPath ? (
                          <span className="den-inbox-row-link den-mono">{item.deepLinkPath}</span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* 우측 알림 상세 열 */}
        <article className="den-inbox-detail-pane" aria-label="선택한 알림 상세">
          {!activeItem ? (
            <div className="den-inbox-center-state">
              <DenEmptyState
                size="s"
                kind="unselected"
                title="알림을 선택해 내용을 확인하세요"
                description="왼쪽 목록에서 알림을 누르면 상세 내용과 인앱 바로가기 링크가 표시됩니다."
              />
            </div>
          ) : (
            <div className="den-inbox-detail-inner">
              <div className="den-inbox-detail-mobile-back den-mobile-only">
                <Button
                  type="button"
                  variant="plain"
                  size="s"
                  start={<Icon name="chevron-left" size={16} />}
                  onClick={() => setMobileDetailOpen(false)}
                >
                  알림 목록으로
                </Button>
              </div>

              <header className="den-inbox-detail-head">
                <div className="den-row" style={{ gap: "var(--hkui-sys-space-xs)", flexWrap: "wrap" }}>
                  <Badge color="brand" variant="filled" size="s">
                    <Icon name={activeItem.appSlug ? "grid" : "bell"} size={13} />
                    <span>{activeItem.appSlug ?? "Den 시스템"}</span>
                  </Badge>
                  <Badge
                    color={activeItem.readAt ? "neutral" : "success"}
                    variant="outlined"
                    size="xs"
                  >
                    {activeItem.readAt ? "읽음" : "안 읽음"}
                  </Badge>
                  <span
                    className="den-muted"
                    style={{ fontSize: "var(--hkui-sys-font-size-xs)", marginInlineStart: "auto" }}
                    title={formatFullDateTime(activeItem.createdAt)}
                  >
                    {formatFullDateTime(activeItem.createdAt)}
                  </span>
                </div>

                <h2 className="den-inbox-detail-title">{activeItem.title}</h2>
              </header>

              <Divider decorative />

              <div className="den-inbox-detail-body">
                {activeItem.body ? (
                  <p className="den-inbox-detail-text">{activeItem.body}</p>
                ) : (
                  <p className="den-muted">추가 본문 내용이 없는 알림입니다.</p>
                )}
              </div>

              {activeItem.appSlug ? (
                <div className="den-inbox-deeplink-box">
                  <div className="den-inbox-deeplink-meta">
                    <span className="den-inbox-deeplink-icon" aria-hidden="true">
                      <Icon name="compass" variant="duotone" size={18} />
                    </span>
                    <div className="den-table-entity-text">
                      <div className="den-table-title">
                        탐색 워크스페이스에서 바로 이어서 처리
                      </div>
                      <div className="den-table-sub den-mono">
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
        </article>
      </div>
    </Page>
  );
}
