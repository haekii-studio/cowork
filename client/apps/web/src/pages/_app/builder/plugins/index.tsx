import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Button, Select, Spinner, TextField, useToast } from "@haekii-studio/ui-react";
import {
  BuilderMobileHeader,
  CreatePluginDialog,
  getBuilderCapabilitySummary,
  getBuilderPluginStatus,
  getBuilderSourceSubtitle,
} from "@/features/builder";
import { PluginIconTile } from "@/features/plugins";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type { PluginSummaryView } from "@/shared/api/types";
import { hasPermission } from "@/shared/lib/permissions";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { DestructiveConfirmDialog } from "@/shared/ui/destructive-confirm-dialog";
import { Icon } from "@/shared/ui/icon";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";

type SortMode = "recent" | "name";

export const Route = createFileRoute("/_app/builder/plugins/")({
  validateSearch: (search: Record<string, unknown>): { create?: boolean } => ({
    create:
      search.create === true || search.create === "1" || search.create === "true"
        ? true
        : undefined,
  }),
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: coworkQueryKeys.plugins({ tab: "browse", source: "all", capability: "all" }),
      queryFn: () => coworkApi.plugins.list({ tab: "browse", source: "all", capability: "all" }),
    }),
  component: BuilderPluginsPage,
});

function BuilderPluginsPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const { setTopbarMeta } = useWorkspaceShell();
  const queryClient = useQueryClient();
  const toast = useToast();

  const isAdmin = hasPermission(user, "apps.approve");
  const canWriteKnowledge = hasPermission(user, "knowledge.write");
  const canCreateApp = isAdmin;
  const canCreateCatalog = true;

  const [queryInput, setQueryInput] = useState("");
  const debouncedQuery = useDebouncedValue(queryInput.trim().toLowerCase(), 150);
  const [sortMode, setSortMode] = useState<SortMode>("recent");
  const [createOpen, setCreateOpen] = useState(false);
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PluginSummaryView | null>(null);

  const skipSearchClearRef = useRef(false);
  const isCreateDialogOpen = createOpen || Boolean(search.create);

  const handleCloseCreate = (options?: { navigating?: boolean }) => {
    if (options?.navigating) {
      skipSearchClearRef.current = true;
      setCreateOpen(false);
      return;
    }
    const skipSearchClear = skipSearchClearRef.current;
    skipSearchClearRef.current = false;
    setCreateOpen(false);
    if (!skipSearchClear && search.create) {
      void navigate({ to: "/builder/plugins", search: {}, replace: true });
    }
  };

  useEffect(() => {
    setTopbarMeta({
      crumbs: [{ label: "에이전틱 빌더", to: "/builder" }, { label: "내 플러그인" }],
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
    queryKey: coworkQueryKeys.plugins({ tab: "browse", source: "all", capability: "all" }),
    queryFn: () => coworkApi.plugins.list({ tab: "browse", source: "all", capability: "all" }),
  });

  const invalidateAll = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginsRoot }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.adminNavApps }),
      queryClient.invalidateQueries({ queryKey: ["catalog"] }),
    ]);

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

  const deleteMutation = useMutation({
    mutationFn: (plugin: PluginSummaryView) =>
      plugin.itemType === "app"
        ? coworkApi.apps.remove(plugin.slug)
        : coworkApi.catalog.remove(plugin.itemType, plugin.slug),
    onSuccess: (_res, plugin) => {
      void invalidateAll();
      setDeleteTarget(null);
      toast.show({ title: `'${plugin.title}' 플러그인을 삭제했어요.`, color: "neutral" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "삭제에 실패했어요.",
        color: "danger",
      });
    },
  });

  const filteredPlugins = useMemo(() => {
    const items = pluginsQuery.data?.items ?? [];
    const matched = debouncedQuery
      ? items.filter((item) => {
          const hay =
            `${item.title} ${item.slug} ${item.description} ${item.tags.join(" ")}`.toLowerCase();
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
        <div className="max-w-[700px] mx-auto px-4 md:px-6 py-6 md:py-8 pb-24 md:pb-12 flex flex-col gap-5">
          <div className="flex items-center justify-between gap-4">
            <h1 className="text-[20px] leading-[26px] font-semibold tracking-[-0.025em] text-normal m-0">
              내 플러그인
            </h1>
            {!(allCount === 0 && !pluginsQuery.isLoading && !pluginsQuery.isError) ? (
              <Button
                color="brand"
                size="m"
                className="!rounded-full shrink-0"
                onClick={() => setCreateOpen(true)}
              >
                + 새 플러그인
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
                  placeholder="내 플러그인 검색..."
                  aria-label="내 플러그인 검색"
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
                  <option value="recent">최근 수정순</option>
                  <option value="name">이름순</option>
                </Select>
              </div>
            </div>
          ) : null}

          {!canCreateApp ? (
            <p className="text-[12px] text-quiet m-0 -mt-2">
              앱 · 화면 등록은 관리자 권한이 필요해요. MCP 커넥터와 스킬은 초안으로 만들 수 있습니다.
            </p>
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
              title="아직 등록된 플러그인이 없어요"
              description="앱 화면, 원격 MCP 커넥터, 또는 스킬을 만들어 팀과 함께 써 보세요."
              actions={
                <Button
                  color="brand"
                  size="m"
                  className="!rounded-full"
                  onClick={() => setCreateOpen(true)}
                >
                  + 첫 플러그인 만들기
                </Button>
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

                return (
                  <div
                    key={plugin.canonicalKey}
                    className="py-3.5 flex items-center justify-between gap-4 group"
                  >
                    <Link
                      to="/builder/plugins/$slug"
                      params={{ slug: plugin.slug }}
                      search={{ itemType: plugin.itemType, tab: "components" }}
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
                        <p className="text-[13.5px] font-semibold text-normal truncate group-hover:underline m-0">
                          {plugin.title}
                        </p>
                        <p className="text-[12px] font-mono text-quiet truncate m-0 mt-0.5">
                          {getBuilderSourceSubtitle(plugin)}
                        </p>
                      </div>
                    </Link>

                    <div className="flex items-center gap-4 shrink-0">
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
                              search={{ itemType: plugin.itemType, tab: "components" }}
                              role="menuitem"
                              className="cowork-menu-item"
                              onClick={() => setOpenMenuKey(null)}
                            >
                              <Icon name="sliders" size={15} className="text-quiet" />
                              <span>상세 설정</span>
                            </Link>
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
                            {(plugin.itemType === "app" ? isAdmin : canWriteKnowledge) ? (
                              <button
                                type="button"
                                role="menuitem"
                                data-danger=""
                                className="cowork-menu-item"
                                onClick={() => {
                                  setOpenMenuKey(null);
                                  setDeleteTarget(plugin);
                                }}
                              >
                                <Icon name="trash" size={15} />
                                <span>삭제</span>
                              </button>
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

      <CreatePluginDialog
        open={isCreateDialogOpen}
        canCreateApp={canCreateApp}
        canCreateCatalog={canCreateCatalog}
        onClose={handleCloseCreate}
      />

      <DestructiveConfirmDialog
        open={deleteTarget !== null}
        title={deleteTarget ? `'${deleteTarget.title}' 플러그인을 삭제할까요?` : "플러그인 삭제"}
        description="목록에서 제거되며, 원본 Git 저장소에 파일이 남아 있으면 다음 동기화 때 다시 감지될 수 있습니다."
        confirmWord="삭제"
        confirmLabel="플러그인 삭제"
        busy={deleteMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget);
        }}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
