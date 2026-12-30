import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Badge, Button, Select, Spinner, TextField, useToast } from "@haekii-studio/ui-react";
import {
  BuilderMobileHeader,
  countDiagnosticsBySeverity,
  formatShortSha,
  getBuilderCapabilitySummary,
  getBuilderPluginStatus,
  getBuilderSourceSubtitle,
} from "@/features/builder";
import { PluginIconTile } from "@/features/plugins";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type { PluginSummaryView } from "@/shared/api/types";
import { canViewBuilderSources, hasPermission } from "@/shared/lib/permissions";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";

type SortMode = "recent" | "name";

export const Route = createFileRoute("/_app/builder/plugins/")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: coworkQueryKeys.plugins({ source: "all", capability: "all" }),
      queryFn: () => coworkApi.plugins.list({ source: "all", capability: "all" }),
    }),
  component: BuilderPluginsPage,
});

function BuilderPluginsPage() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const { setTopbarMeta } = useWorkspaceShell();
  const queryClient = useQueryClient();
  const toast = useToast();

  const isAdmin = hasPermission(user, "apps.approve");
  const canViewSources = canViewBuilderSources(user);

  const [queryInput, setQueryInput] = useState("");
  const debouncedQuery = useDebouncedValue(queryInput.trim().toLowerCase(), 150);
  const [sortMode, setSortMode] = useState<SortMode>("recent");
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);

  useEffect(() => {
    setTopbarMeta({
      crumbs: [{ label: "에이전틱 빌더", to: "/builder" }, { label: "플러그인" }],
    });
    return () => setTopbarMeta(null);
  }, [setTopbarMeta]);

  useEffect(() => {
    if (!openMenuKey) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest("[data-builder-row-menu]")) {
        setOpenMenuKey(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMenuKey(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenuKey]);

  const pluginsQuery = useQuery({
    queryKey: coworkQueryKeys.plugins({ source: "all", capability: "all" }),
    queryFn: () => coworkApi.plugins.list({ source: "all", capability: "all" }),
  });

  const invalidateAll = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginsRoot }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.adminNavApps }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.builderSources }),
    ]);

  const syncMutation = useMutation({
    mutationFn: (plugin: PluginSummaryView) =>
      coworkApi.plugins.sync(plugin.slug, plugin.itemType),
    onSuccess: (res, plugin) => {
      void invalidateAll();
      setOpenMenuKey(null);
      const shortSha = formatShortSha(res.commitSha);
      toast.show({
        title: `'${plugin.title}' 동기화를 완료했어요${shortSha ? ` (${shortSha})` : ""}.`,
        color: res.warnings && res.warnings.length > 0 ? "warning" : "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "동기화에 실패했어요.",
        color: "danger",
      });
    },
  });

  const uninstallMutation = useMutation({
    mutationFn: (plugin: PluginSummaryView) =>
      coworkApi.plugins.uninstall(plugin.slug, plugin.itemType),
    onSuccess: (_res, plugin) => {
      void invalidateAll();
      setOpenMenuKey(null);
      toast.show({ title: `'${plugin.title}' 설치를 해제했어요.`, color: "neutral" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "설치 해제에 실패했어요.",
        color: "danger",
      });
    },
  });

  const filteredPlugins = useMemo(() => {
    const items = pluginsQuery.data?.items ?? [];
    const matched = debouncedQuery
      ? items.filter((item) => {
          const hay = `${item.title} ${item.slug} ${item.description} ${item.sourceRepoFullName ?? ""} ${item.tags.join(" ")}`.toLowerCase();
          return hay.includes(debouncedQuery);
        })
      : items;

    return [...matched].sort((a, b) => {
      if (sortMode === "name") {
        return a.title.localeCompare(b.title, "ko");
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [pluginsQuery.data?.items, debouncedQuery, sortMode]);

  const allCount = pluginsQuery.data?.items.length ?? 0;

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-surface">
      <BuilderMobileHeader />

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-[780px] mx-auto px-4 md:px-6 py-6 md:py-8 pb-24 md:pb-12 flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-[20px] leading-[26px] font-semibold tracking-[-0.025em] text-normal m-0">
                플러그인 진단
              </h1>
              <p className="text-[12.5px] text-quiet m-0 mt-1">
                모든 플러그인은 연결된 Git 저장소에서 읽기 전용으로 동기화됩니다. 생성·수정은 원본 저장소에서 진행해 주세요.
              </p>
            </div>
            {canViewSources ? (
              <Button
                variant="outlined"
                size="m"
                render={<Link to="/builder/sources" />}
                start={<Icon name="git-branch" size={14} />}
                className="shrink-0"
              >
                소스 연결
              </Button>
            ) : null}
          </div>

          {allCount > 0 ? (
            <div className="flex items-center gap-2.5">
              <div className="flex-1 min-w-0">
                <TextField
                  type="search"
                  variant="filled"
                  size="m"
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                  placeholder="플러그인 이름 · 저장소 검색..."
                  aria-label="플러그인 검색"
                  className="!rounded-full"
                  start={<Icon name="search" size={16} className="text-quiet" />}
                  end={
                    queryInput ? (
                      <Button
                        variant="plain"
                        size="xs"
                        aria-label="검색어 지우기"
                        onClick={() => setQueryInput("")}
                        className="!w-6 !h-6 !rounded-full"
                      >
                        <Icon name="close" size={12} />
                      </Button>
                    ) : undefined
                  }
                />
              </div>

              <div className="w-[132px] shrink-0">
                <Select
                  variant="filled"
                  size="m"
                  aria-label="정렬"
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as SortMode)}
                  className="!rounded-full"
                >
                  <option value="recent">최근 동기화순</option>
                  <option value="name">이름순</option>
                </Select>
              </div>
            </div>
          ) : null}

          {pluginsQuery.isLoading ? (
            <div className="py-16 flex items-center justify-center">
              <Spinner label="플러그인 목록 불러오는 중" />
            </div>
          ) : pluginsQuery.isError ? (
            <CoworkEmptyState
              kind="error"
              title="플러그인 목록을 불러오지 못했어요"
              description="잠시 후 다시 시도해 주세요."
            />
          ) : allCount === 0 ? (
            <CoworkEmptyState
              kind="empty"
              title="아직 동기화된 플러그인이 없어요"
              description={
                canViewSources
                  ? "소스 연결에서 GitHub · GitLab · Gitea 저장소 또는 공개 URL을 연결하면 여기에 표시돼요."
                  : "관리자가 Git 저장소를 연결하고 동기화하면 이곳에 표시됩니다."
              }
              actions={
                canViewSources ? (
                  <Button
                    color="brand"
                    size="m"
                    render={<Link to="/builder/sources" />}
                    start={<Icon name="git-branch" size={14} />}
                  >
                    소스 연결로 이동
                  </Button>
                ) : undefined
              }
            />
          ) : filteredPlugins.length === 0 ? (
            <CoworkEmptyState
              kind="search"
              title="검색 결과가 없어요"
              description="다른 키워드로 다시 검색해 보세요."
              actions={
                <Button variant="outlined" size="m" onClick={() => setQueryInput("")}>
                  검색 초기화
                </Button>
              }
            />
          ) : (
            <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-surface pt-1">
              {filteredPlugins.map((plugin) => {
                const statusMeta = getBuilderPluginStatus(plugin);
                const rowKey = `${plugin.itemType}:${plugin.slug}`;
                const menuOpen = openMenuKey === rowKey;
                const shortSha = formatShortSha(plugin.sourceCommitSha);
                const diagCounts = countDiagnosticsBySeverity(plugin.sourceDiagnostics);
                const warningTotal = diagCounts.error + diagCounts.warning;
                const hasGitSource = Boolean(
    plugin.sourceRepoId || plugin.sourceConnectionId || plugin.sourcePublicSlug,
  );
                const syncingThis =
                  syncMutation.isPending && syncMutation.variables?.canonicalKey === plugin.canonicalKey;

                return (
                  <div
                    key={plugin.canonicalKey}
                    className="py-3.5 flex items-center justify-between gap-4 group"
                  >
                    <Link
                      to="/builder/plugins/$slug"
                      params={{ slug: plugin.slug }}
                      search={{ itemType: plugin.itemType, tab: "overview" }}
                      className="flex items-center gap-3 min-w-0 flex-1"
                    >
                      <PluginIconTile
                        slug={plugin.slug}
                        title={plugin.title}
                        itemType={plugin.itemType}
                        iconUrl={plugin.iconUrl}
                        capabilities={plugin.capabilities}
                        tags={plugin.tags}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <p className="text-[13.5px] font-semibold text-normal truncate group-hover:underline m-0">
                            {plugin.title}
                          </p>
                          {warningTotal > 0 ? (
                            <Badge
                              color={diagCounts.error > 0 ? "danger" : "warning"}
                              variant="filled"
                              size="xs"
                              className="tabular-nums shrink-0"
                            >
                              경고 {warningTotal}
                            </Badge>
                          ) : null}
                          {plugin.sourceDisconnected ? (
                            <Badge color="warning" variant="outlined" size="xs" className="shrink-0">
                              원본 끊김
                            </Badge>
                          ) : null}
                        </div>
                        <p className="text-[12px] font-mono text-quiet truncate m-0 mt-0.5">
                          {plugin.sourceRepoFullName ?? getBuilderSourceSubtitle(plugin)}
                          {shortSha ? ` · ${shortSha}` : ""}
                        </p>
                      </div>
                    </Link>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-[12px] text-quiet hidden sm:inline">
                        {getBuilderCapabilitySummary(plugin)}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 text-[12px] justify-end min-w-[68px] whitespace-nowrap ${statusMeta.textClass}`}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: statusMeta.dotVar }}
                        />
                        {statusMeta.label}
                      </span>

                      {isAdmin && hasGitSource ? (
                        <Button
                          variant="plain"
                          size="xs"
                          loading={syncingThis}
                          aria-label={`${plugin.title} 지금 동기화`}
                          title="지금 동기화"
                          className="!w-7 !h-7 !p-0 text-quiet hover:text-normal"
                          onClick={() => syncMutation.mutate(plugin)}
                        >
                          <Icon name="refresh" size={14} />
                        </Button>
                      ) : null}

                      <div className="relative" data-builder-row-menu="">
                        <Button
                          variant="plain"
                          size="xs"
                          aria-label={`${plugin.title} 메뉴`}
                          aria-haspopup="menu"
                          aria-expanded={menuOpen}
                          onClick={() => setOpenMenuKey(menuOpen ? null : rowKey)}
                          className="!w-7 !h-7 !p-0 text-quiet hover:text-normal"
                        >
                          <Icon name="menu-dots-vertical" variant="solid" size={15} />
                        </Button>

                        {menuOpen ? (
                          <div
                            role="menu"
                            aria-label={`${plugin.title} 작업`}
                            className="cowork-menu-popover absolute right-0 top-8 z-40 min-w-[172px]"
                          >
                            <Link
                              to="/builder/plugins/$slug"
                              params={{ slug: plugin.slug }}
                              search={{ itemType: plugin.itemType, tab: "overview" }}
                              role="menuitem"
                              className="cowork-menu-item"
                              onClick={() => setOpenMenuKey(null)}
                            >
                              <Icon name="info" size={15} className="text-quiet" />
                              <span>진단 상세</span>
                            </Link>
                            {isAdmin && hasGitSource ? (
                              <button
                                type="button"
                                role="menuitem"
                                className="cowork-menu-item"
                                onClick={() => syncMutation.mutate(plugin)}
                              >
                                <Icon name="refresh" size={15} className="text-quiet" />
                                <span>지금 동기화</span>
                              </button>
                            ) : null}
                            <Link
                              to="/builder/tester"
                              search={{ slug: plugin.slug, itemType: plugin.itemType }}
                              role="menuitem"
                              className="cowork-menu-item"
                              onClick={() => setOpenMenuKey(null)}
                            >
                              <Icon name="workflow" size={15} className="text-quiet" />
                              <span>연결 테스트</span>
                            </Link>
                            <Link
                              to="/plugins/$slug"
                              params={{ slug: plugin.slug }}
                              search={{ itemType: plugin.itemType }}
                              role="menuitem"
                              className="cowork-menu-item"
                              onClick={() => setOpenMenuKey(null)}
                            >
                              <Icon name="external-link" size={15} className="text-quiet" />
                              <span>플러그인 페이지 보기</span>
                            </Link>
                            {isAdmin && plugin.installed ? (
                              <>
                                <div className="h-px bg-[var(--hkui-sys-color-surface-border)] my-1 mx-1.5" />
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="cowork-menu-item"
                                  onClick={() => uninstallMutation.mutate(plugin)}
                                >
                                  <Icon name="close" size={15} className="text-quiet" />
                                  <span>설치 해제</span>
                                </button>
                              </>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
