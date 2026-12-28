import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Callout, Spinner, useToast } from "@haekii-studio/ui-react";
import { RegisterAppDialog } from "@/features/apps";
import {
  PLUGIN_CAPABILITY_LABELS,
  PLUGIN_CATEGORY_META,
  PLUGIN_CATEGORY_ORDER,
  PLUGIN_SOURCE_LABELS,
  PluginIconTile,
} from "@/features/plugins";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type {
  PluginCapabilityFilter,
  PluginCategory,
  PluginSourceFilter,
  PluginSummaryView,
  PluginTab,
} from "@/shared/api/types";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { hasPermission } from "@/shared/lib/permissions";
import { CodeSnippet } from "@/shared/ui/code-snippet";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";

const SOURCE_FILTER_OPTIONS: ReadonlyArray<{ value: PluginSourceFilter; label: string }> = [
  { value: "all", label: "전체" },
  { value: "official", label: "Haekii 공식" },
  { value: "org", label: "우리 워크스페이스" },
  { value: "external", label: "외부 피드" },
];

const CAPABILITY_FILTER_OPTIONS: ReadonlyArray<{ value: PluginCapabilityFilter; label: string }> = [
  { value: "all", label: "전체" },
  { value: "ui", label: "화면 UI" },
  { value: "mcp", label: "MCP" },
  { value: "a2ui", label: "A2UI" },
  { value: "skill", label: "스킬" },
];

export const Route = createFileRoute("/_app/plugins/")({
  validateSearch: (search: Record<string, unknown>): { tab?: PluginTab } => ({
    tab: search.tab === "installed" ? "installed" : search.tab === "browse" ? "browse" : undefined,
  }),
  loaderDeps: ({ search }) => ({ tab: search.tab ?? "browse" }),
  loader: ({ context, deps }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: coworkQueryKeys.plugins({
        tab: deps.tab,
        q: undefined,
        category: "all",
        capability: "all",
        source: "all",
      }),
      queryFn: () =>
        coworkApi.plugins.list({
          tab: deps.tab,
          category: "all",
          capability: "all",
          source: "all",
        }),
    }),
  component: PluginsListPage,
});

function PluginsListPage() {
  const search = Route.useSearch();
  const activeTab: PluginTab = search.tab === "installed" ? "installed" : "browse";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const branding = useWorkspaceBranding();
  const { setTopbarMeta } = useWorkspaceShell();
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = hasPermission(user, "apps.approve");

  const registerDialogRef = useRef<HTMLDialogElement>(null);
  const filterPopoverRef = useRef<HTMLDivElement>(null);

  const [queryInput, setQueryInput] = useState("");
  const debouncedQuery = useDebouncedValue(queryInput.trim(), 160);
  const [sourceFilter, setSourceFilter] = useState<PluginSourceFilter>("all");
  const [capabilityFilter, setCapabilityFilter] = useState<PluginCapabilityFilter>("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);
  const [issuedOAuth, setIssuedOAuth] = useState<{
    title: string;
    clientId: string;
    clientSecret: string;
  } | null>(null);

  useEffect(() => {
    setTopbarMeta({
      crumbs: [{ label: branding.name || "Cowork", to: "/" }, { label: "플러그인" }],
    });
    return () => setTopbarMeta(null);
  }, [branding.name, setTopbarMeta]);

  useEffect(() => {
    if (!filterOpen && !openMenuKey) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (filterOpen && filterPopoverRef.current && !filterPopoverRef.current.contains(target)) {
        setFilterOpen(false);
      }
      if (openMenuKey && !target.closest("[data-plugin-row-menu]")) {
        setOpenMenuKey(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setFilterOpen(false);
        setOpenMenuKey(null);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [filterOpen, openMenuKey]);

  const queryParams = useMemo(
    () => ({
      tab: activeTab,
      q: debouncedQuery || undefined,
      category: "all" as const,
      capability: capabilityFilter,
      source: sourceFilter,
    }),
    [activeTab, debouncedQuery, capabilityFilter, sourceFilter],
  );

  const pluginsQuery = useQuery({
    queryKey: coworkQueryKeys.plugins(queryParams),
    queryFn: () => coworkApi.plugins.list(queryParams),
    placeholderData: (prev) => prev,
  });

  // 관리자 승인 대기 목록은 탭/검색 필터와 무관하게 상단 배너에 표시하기 위해 별도로 조회합니다.
  const pendingCount = pluginsQuery.data?.pendingApprovalCount ?? 0;
  const pendingListQuery = useQuery({
    queryKey: coworkQueryKeys.plugins({ tab: "browse", pendingBanner: true }),
    queryFn: () => coworkApi.plugins.list({ tab: "browse" }),
    enabled: isAdmin && pendingCount > 0,
    staleTime: 20_000,
  });

  const invalidatePluginCaches = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginsRoot }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.appFavorites }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.adminNavApps }),
    ]);

  const installMutation = useMutation({
    mutationFn: (plugin: PluginSummaryView) =>
      coworkApi.plugins.install(plugin.slug, { itemType: plugin.itemType, pinned: true }),
    onSuccess: (res) => {
      void invalidatePluginCaches();
      if (res.oauthCredentials) {
        setIssuedOAuth({
          title: res.plugin.title,
          clientId: res.oauthCredentials.clientId,
          clientSecret: res.oauthCredentials.clientSecret,
        });
      }
      toast.show({
        title: `'${res.plugin.title}' 플러그인을 추가했어요.`,
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "플러그인을 추가하지 못했어요.",
        color: "danger",
      });
    },
  });

  const uninstallMutation = useMutation({
    mutationFn: (plugin: PluginSummaryView) =>
      coworkApi.plugins.uninstall(plugin.slug, plugin.itemType),
    onSuccess: (_res, plugin) => {
      void invalidatePluginCaches();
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

  const approveMutation = useMutation({
    mutationFn: (plugin: PluginSummaryView) =>
      coworkApi.apps.approve(plugin.slug, { installForOrg: true }),
    onSuccess: (res) => {
      void invalidatePluginCaches();
      if (res.oauthCredentials) {
        setIssuedOAuth({
          title: res.app.title,
          clientId: res.oauthCredentials.clientId,
          clientSecret: res.oauthCredentials.clientSecret,
        });
      }
      toast.show({
        title: `'${res.app.title}' 변경 사항을 재승인했어요.`,
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "재승인에 실패했어요.",
        color: "danger",
      });
    },
  });

  const rejectUpdateMutation = useMutation({
    mutationFn: (slug: string) => coworkApi.apps.rejectUpdate(slug),
    onSuccess: (app) => {
      void invalidatePluginCaches();
      toast.show({
        title: `'${app.title}' 변경 요청을 거절하고 기존 설정을 유지했어요.`,
        color: "neutral",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "변경 거절에 실패했어요.",
        color: "danger",
      });
    },
  });

  const favoriteMutation = useMutation({
    mutationFn: async (plugin: PluginSummaryView) => {
      if (plugin.favorited) {
        await coworkApi.apps.removeFavorite(plugin.slug);
      } else {
        await coworkApi.apps.addFavorite(plugin.slug);
      }
      return { title: plugin.title, next: !plugin.favorited };
    },
    onSuccess: ({ title, next }) => {
      void invalidatePluginCaches();
      setOpenMenuKey(null);
      toast.show({
        title: next
          ? `'${title}'을 즐겨찾기에 고정했어요.`
          : `'${title}' 즐겨찾기를 해제했어요.`,
        color: next ? "success" : "neutral",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "즐겨찾기를 변경하지 못했어요.",
        color: "danger",
      });
    },
  });

  const items = useMemo(() => pluginsQuery.data?.items ?? [], [pluginsQuery.data]);
  const featured = pluginsQuery.data?.featured ?? null;
  const hasActiveFilter =
    Boolean(queryInput.trim()) || sourceFilter !== "all" || capabilityFilter !== "all";
  const activeFilterCount = (sourceFilter !== "all" ? 1 : 0) + (capabilityFilter !== "all" ? 1 : 0);

  const pendingItems = useMemo(() => {
    const source = pendingListQuery.data?.items ?? items;
    return source.filter(
      (item) =>
        item.installStatus === "pending_install" || item.installStatus === "pending_reapproval",
    );
  }, [pendingListQuery.data, items]);

  const showFeaturedBanner =
    activeTab === "browse" && !hasActiveFilter && featured !== null;

  const groupedSections = useMemo(() => {
    const map = new Map<PluginCategory, PluginSummaryView[]>();
    for (const cat of PLUGIN_CATEGORY_ORDER) {
      map.set(cat, []);
    }
    for (const item of items) {
      const cat: PluginCategory = item.category in PLUGIN_CATEGORY_META ? item.category : "general";
      const bucket = map.get(cat) ?? [];
      bucket.push(item);
      map.set(cat, bucket);
    }
    return PLUGIN_CATEGORY_ORDER.map((category) => ({
      category,
      meta: PLUGIN_CATEGORY_META[category],
      items: map.get(category) ?? [],
    })).filter((group) => group.items.length > 0);
  }, [items]);

  // 데스크톱 추천 배너 좌측 무대는 실제 카탈로그 항목만으로 구성합니다(가짜 샘플 금지).
  const stagePlugins = useMemo(() => {
    if (!featured) return [];
    const rest = items.filter((it) => it.canonicalKey !== featured.canonicalKey).slice(0, 5);
    return [featured, ...rest];
  }, [featured, items]);

  const switchTab = (next: PluginTab) => {
    void navigate({
      to: "/plugins",
      search: next === "installed" ? { tab: "installed" } : {},
      replace: true,
    });
  };

  const resetFilters = () => {
    setQueryInput("");
    setSourceFilter("all");
    setCapabilityFilter("all");
    setFilterOpen(false);
  };

  const handleRowPlusClick = (plugin: PluginSummaryView) => {
    if (isAdmin) {
      installMutation.mutate(plugin);
      return;
    }
    void navigate({
      to: "/plugins/$slug",
      params: { slug: plugin.slug },
      search: { itemType: plugin.itemType },
    });
  };

  const renderSegment = (compact: boolean) => (
    <div
      className="inline-flex items-center p-0.5 rounded-full bg-surface-lowered shrink-0"
      role="tablist"
      aria-label="플러그인 보기 전환"
    >
      {(
        [
          { value: "browse", label: "둘러보기" },
          { value: "installed", label: "설치됨" },
        ] as const
      ).map((tab) => {
        const active = activeTab === tab.value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={`${
              compact ? "px-3 text-[11.5px]" : "px-3.5 text-[12.5px]"
            } py-1 rounded-full font-medium transition-colors cursor-pointer ${
              active
                ? "bg-surface text-normal shadow-sm"
                : "text-quiet hover:text-normal"
            }`}
            onClick={() => switchTab(tab.value)}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );

  const renderPluginRow = (plugin: PluginSummaryView) => {
    const rowKey = `${plugin.itemType}:${plugin.slug}`;
    const menuOpen = openMenuKey === rowKey;
    const isInstalling =
      installMutation.isPending &&
      installMutation.variables?.canonicalKey === plugin.canonicalKey;
    const isPending =
      plugin.installStatus === "pending_install" ||
      plugin.installStatus === "pending_reapproval";

    return (
      <div
        key={plugin.canonicalKey}
        className="relative flex items-center gap-3 min-w-0 py-2 md:py-1.5 group"
        data-installed={plugin.installed ? "true" : "false"}
      >
        <Link
          to="/plugins/$slug"
          params={{ slug: plugin.slug }}
          search={{ itemType: plugin.itemType }}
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
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <p className="text-[13.5px] font-semibold leading-[18px] text-normal truncate group-hover:underline">
                {plugin.title}
              </p>
              {isPending ? (
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{
                    backgroundColor:
                      plugin.installStatus === "pending_reapproval"
                        ? "var(--hkui-sys-color-danger-fill-loud)"
                        : "var(--hkui-sys-color-warning-fill-loud)",
                  }}
                  title={
                    plugin.installStatus === "pending_reapproval" ? "변경 재승인 대기" : "승인 대기"
                  }
                />
              ) : plugin.sourceDisconnected ? (
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: "var(--hkui-sys-color-warning-fill-loud)" }}
                  title="원본 연결 끊김"
                />
              ) : null}
            </div>
            <p className="text-[12px] leading-[16px] text-quiet truncate mt-0.5">
              {plugin.description}
            </p>
          </div>
        </Link>

        {plugin.installed ? (
          <div className="relative shrink-0" data-plugin-row-menu="">
            <button
              type="button"
              aria-label={`${plugin.title} 메뉴`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="w-7 h-7 rounded-[6px] hover:bg-surface-lowered flex items-center justify-center text-quiet hover:text-normal shrink-0 transition-colors cursor-pointer"
              onClick={() => setOpenMenuKey(menuOpen ? null : rowKey)}
            >
              <Icon name="menu-dots-vertical" variant="solid" size={15} />
            </button>

            {menuOpen ? (
              <div
                className="cowork-menu-popover absolute right-0 top-8 z-40 min-w-[164px]"
                role="menu"
                aria-label={`${plugin.title} 작업`}
              >
                <Link
                  to="/plugins/$slug"
                  params={{ slug: plugin.slug }}
                  search={{ itemType: plugin.itemType }}
                  className="cowork-menu-item"
                  role="menuitem"
                  onClick={() => setOpenMenuKey(null)}
                >
                  <Icon name="info" size={15} className="text-quiet" />
                  <span>세부정보</span>
                </Link>
                {plugin.hasUi ? (
                  <Link
                    to="/apps/$slug"
                    params={{ slug: plugin.slug }}
                    className="cowork-menu-item"
                    role="menuitem"
                    onClick={() => setOpenMenuKey(null)}
                  >
                    <Icon name="external-link" size={15} className="text-quiet" />
                    <span>열기</span>
                  </Link>
                ) : null}
                <Link
                  to="/plugins/$slug"
                  params={{ slug: plugin.slug }}
                  search={{ tab: "agents", itemType: plugin.itemType }}
                  className="cowork-menu-item"
                  role="menuitem"
                  onClick={() => setOpenMenuKey(null)}
                >
                  <Icon name="bot" size={15} className="text-quiet" />
                  <span>에이전트 연결</span>
                </Link>
                {plugin.hasUi ? (
                  <button
                    type="button"
                    className="cowork-menu-item"
                    role="menuitem"
                    onClick={() => favoriteMutation.mutate(plugin)}
                  >
                    <Icon
                      name="star"
                      variant={plugin.favorited ? "solid" : "linear"}
                      size={15}
                      className="text-quiet"
                    />
                    <span>{plugin.favorited ? "즐겨찾기 해제" : "즐겨찾기"}</span>
                  </button>
                ) : null}
                {isAdmin ? (
                  <>
                    <div className="h-px bg-[var(--hkui-sys-color-surface-border)] my-1 mx-1.5" />
                    <button
                      type="button"
                      className="cowork-menu-item"
                      data-danger=""
                      role="menuitem"
                      onClick={() => uninstallMutation.mutate(plugin)}
                    >
                      <Icon name="trash" size={15} />
                      <span>설치 해제</span>
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          <button
            type="button"
            disabled={isInstalling}
            aria-label={`${plugin.title} 추가`}
            className="w-7 h-7 rounded-[6px] hover:bg-surface-lowered flex items-center justify-center text-quiet hover:text-normal shrink-0 transition-colors cursor-pointer disabled:opacity-50"
            onClick={() => handleRowPlusClick(plugin)}
          >
            {isInstalling ? (
              <Spinner size="s" label="추가 중" />
            ) : (
              <Icon name="plus" size={16} />
            )}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-surface">
      {/* 모바일 상단 Flat 헤더 (P-1M) */}
      <header className="md:hidden h-12 px-4 border-b border-surface bg-surface flex items-center justify-between gap-2 shrink-0 z-20">
        <h1 className="text-[17px] font-semibold tracking-[-0.02em] text-normal m-0">
          플러그인
        </h1>
        {renderSegment(true)}
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-[700px] mx-auto px-4 md:px-6 pt-4 md:py-8 pb-24 md:pb-12 flex flex-col gap-5">
          {/* 데스크톱 1행 헤더 (P-1): 부제·중복 CTA 없음 */}
          <div className="hidden md:flex items-center justify-between gap-4">
            <h1 className="text-[20px] leading-[26px] font-semibold tracking-[-0.025em] text-normal m-0">
              플러그인
            </h1>
            {renderSegment(false)}
          </div>

          {/* 검색 + 원형 필터 버튼 */}
          <div className="flex items-center gap-2 md:gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Icon
                name="search"
                size={16}
                className="text-quiet absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                type="search"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="플러그인 검색..."
                aria-label="플러그인 검색"
                className="w-full h-10 pl-10 pr-9 rounded-full bg-surface-lowered border border-transparent hover:border-surface focus:bg-surface focus:border-[var(--hkui-sys-color-neutral-border-normal)] focus:outline-none text-[14px] md:text-[13.5px] text-normal placeholder:text-quiet transition-colors"
              />
              {queryInput ? (
                <button
                  type="button"
                  aria-label="검색어 지우기"
                  className="w-6 h-6 rounded-full hover:bg-surface-hover text-quiet hover:text-normal inline-flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                  onClick={() => setQueryInput("")}
                >
                  <Icon name="close" size={12} />
                </button>
              ) : null}
            </div>

            <div ref={filterPopoverRef} className="relative shrink-0">
              <button
                type="button"
                aria-label="필터"
                aria-expanded={filterOpen}
                aria-haspopup="dialog"
                className={`relative w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                  filterOpen || activeFilterCount > 0
                    ? "bg-surface-selected text-normal"
                    : "bg-surface-lowered hover:bg-surface-hover text-quiet hover:text-normal"
                }`}
                onClick={() => setFilterOpen((prev) => !prev)}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M4 7H20M7 12H17M10 17H14"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                </svg>
                {activeFilterCount > 0 ? (
                  <span
                    className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-brand"
                    aria-hidden="true"
                  />
                ) : null}
              </button>

              {filterOpen ? (
                <div
                  role="dialog"
                  aria-label="플러그인 필터"
                  className="cowork-menu-popover absolute right-0 top-12 z-40 w-[264px] p-3.5 flex flex-col gap-3.5"
                >
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11.5px] font-medium text-quiet">출처</span>
                    <div className="flex flex-wrap gap-1.5">
                      {SOURCE_FILTER_OPTIONS.map((opt) => {
                        const active = sourceFilter === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            className={`h-7 px-2.5 rounded-full text-[12px] font-medium transition-colors cursor-pointer ${
                              active
                                ? "bg-brand text-brand-on-loud"
                                : "bg-surface-lowered text-quiet hover:text-normal"
                            }`}
                            onClick={() => setSourceFilter(opt.value)}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11.5px] font-medium text-quiet">기능</span>
                    <div className="flex flex-wrap gap-1.5">
                      {CAPABILITY_FILTER_OPTIONS.map((opt) => {
                        const active = capabilityFilter === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            className={`h-7 px-2.5 rounded-full text-[12px] font-medium transition-colors cursor-pointer ${
                              active
                                ? "bg-brand text-brand-on-loud"
                                : "bg-surface-lowered text-quiet hover:text-normal"
                            }`}
                            onClick={() => setCapabilityFilter(opt.value)}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {activeFilterCount > 0 ? (
                    <button
                      type="button"
                      className="text-[12px] font-medium text-quiet hover:text-normal text-left pt-1 border-t border-surface cursor-pointer"
                      onClick={resetFilters}
                    >
                      필터 초기화
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {/* 활성 필터 요약 칩 */}
          {activeFilterCount > 0 ? (
            <div className="flex items-center flex-wrap gap-1.5 -mt-2">
              {sourceFilter !== "all" ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 h-6 px-2.5 rounded-full bg-surface-lowered text-[11.5px] font-medium text-normal cursor-pointer"
                  onClick={() => setSourceFilter("all")}
                >
                  <span>출처: {PLUGIN_SOURCE_LABELS[sourceFilter]}</span>
                  <Icon name="close" size={11} className="text-quiet" />
                </button>
              ) : null}
              {capabilityFilter !== "all" ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 h-6 px-2.5 rounded-full bg-surface-lowered text-[11.5px] font-medium text-normal cursor-pointer"
                  onClick={() => setCapabilityFilter("all")}
                >
                  <span>기능: {PLUGIN_CAPABILITY_LABELS[capabilityFilter]}</span>
                  <Icon name="close" size={11} className="text-quiet" />
                </button>
              ) : null}
            </div>
          ) : null}

          {/* 조용한 1줄 안내 (데스크톱) + 관리자 전용 조용한 텍스트 액션 */}
          <div className="hidden md:flex items-center justify-between gap-4 -mt-1.5 text-[12px] text-quiet">
            <p className="flex items-center gap-1.5 m-0 min-w-0">
              <Icon name="info" size={13} className="shrink-0 opacity-80" />
              <span className="truncate">추가된 플러그인은 워크스페이스와 동기화됩니다.</span>
            </p>
            {isAdmin ? (
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  className="hover:text-normal transition-colors cursor-pointer"
                  onClick={() => registerDialogRef.current?.showModal()}
                >
                  직접 등록
                </button>
                <Link to="/admin/git" className="hover:text-normal transition-colors">
                  Git 연동
                </Link>
              </div>
            ) : null}
          </div>

          {/* 1회성 OAuth 자격증명 표시 */}
          {issuedOAuth ? (
            <div className="flex flex-col gap-2">
              <Callout color="success" size="s">
                <div className="flex items-center justify-between gap-3">
                  <strong className="text-[13px]">
                    &lsquo;{issuedOAuth.title}&rsquo; OAuth 2.0 SSO 클라이언트가 발급되었어요
                  </strong>
                  <button
                    type="button"
                    className="text-[12px] font-medium hover:underline cursor-pointer shrink-0"
                    onClick={() => setIssuedOAuth(null)}
                  >
                    닫기
                  </button>
                </div>
                <p className="text-[12.5px] m-0 mt-0.5">
                  Client Secret은 보안을 위해 지금 1회만 표시됩니다. 서버 환경변수에 저장해 주세요.
                </p>
              </Callout>
              <CodeSnippet
                title="발급된 OAuth 자격증명"
                code={`COWORK_OAUTH_CLIENT_ID=${issuedOAuth.clientId}\nCOWORK_OAUTH_CLIENT_SECRET=${issuedOAuth.clientSecret}`}
              />
            </div>
          ) : null}

          {/* 관리자 승인 대기 토널 섹션 */}
          {isAdmin && pendingItems.length > 0 ? (
            <section
              aria-label="승인 대기 플러그인"
              className="rounded-[14px] bg-warning-quiet/70 px-4 py-3.5 flex flex-col gap-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[13px] font-semibold text-warning-on-quiet">
                  <Icon name="shield" variant="duotone" size={16} />
                  <span>승인이 필요한 플러그인 ({pendingItems.length})</span>
                </div>
                <span className="text-[11px] font-medium text-warning-on-quiet/80">
                  SSO 보안 경계
                </span>
              </div>
              <div className="flex flex-col divide-y divide-[var(--hkui-sys-color-surface-border)]">
                {pendingItems.map((pending) => {
                  const isReapproval = pending.installStatus === "pending_reapproval";
                  const busy =
                    (installMutation.isPending &&
                      installMutation.variables?.canonicalKey === pending.canonicalKey) ||
                    (approveMutation.isPending &&
                      approveMutation.variables?.canonicalKey === pending.canonicalKey) ||
                    (rejectUpdateMutation.isPending &&
                      rejectUpdateMutation.variables === pending.slug);
                  return (
                    <div
                      key={pending.canonicalKey}
                      className="pt-2.5 first:pt-0 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <PluginIconTile
                          slug={pending.slug}
                          title={pending.title}
                          itemType={pending.itemType}
                          iconUrl={pending.iconUrl}
                          capabilities={pending.capabilities}
                          tags={pending.tags}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <Link
                              to="/plugins/$slug"
                              params={{ slug: pending.slug }}
                              search={{ itemType: pending.itemType }}
                              className="text-[13px] font-semibold text-normal hover:underline truncate"
                            >
                              {pending.title}
                            </Link>
                            <span className="text-[11px] font-medium text-warning-on-quiet shrink-0">
                              {isReapproval ? "변경 재승인" : "미설치"}
                            </span>
                          </div>
                          <p className="text-[12px] text-quiet truncate m-0">
                            {pending.launchUrl ?? pending.mcpUrl ?? pending.description}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isReapproval ? (
                          <button
                            type="button"
                            disabled={busy}
                            className="h-7 px-3 rounded-full bg-surface text-normal text-[12px] font-medium hover:bg-surface-hover transition-colors cursor-pointer disabled:opacity-50"
                            onClick={() => rejectUpdateMutation.mutate(pending.slug)}
                          >
                            거절
                          </button>
                        ) : null}
                        <button
                          type="button"
                          disabled={busy}
                          className="h-7 px-3 rounded-full bg-brand text-brand-on-loud text-[12px] font-medium hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                          onClick={() =>
                            isReapproval
                              ? approveMutation.mutate(pending)
                              : installMutation.mutate(pending)
                          }
                        >
                          {isReapproval ? "변경 재승인" : "설치 · SSO 활성화"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* 보더리스 2단 추천 배너 (둘러보기 + 필터 미적용 + featured 존재 시) */}
          {showFeaturedBanner && featured ? (
            <>
              {/* 데스크톱 2단 추천 배너 (P-1) */}
              <section
                aria-label="추천 플러그인"
                className="hidden md:grid rounded-[16px] overflow-hidden grid-cols-[1.15fr_1fr] bg-surface-lowered"
              >
                <div
                  className="relative min-h-[188px] overflow-hidden p-5 flex items-center justify-center"
                  style={{
                    background:
                      "linear-gradient(135deg, color-mix(in oklch, var(--hkui-sys-color-info-fill-quiet) 72%, var(--hkui-sys-color-surface-lowered)) 0%, var(--hkui-sys-color-surface-lowered) 100%)",
                  }}
                >
                  <div
                    className={
                      stagePlugins.length <= 2
                        ? "flex items-center justify-center gap-6"
                        : "grid grid-cols-3 gap-x-6 gap-y-4 items-center justify-items-center"
                    }
                  >
                    {stagePlugins.map((it, idx) => (
                      <div
                        key={it.canonicalKey}
                        className={`flex items-center justify-center bg-surface rounded-[14px] ${
                          idx === 0
                            ? "w-12 h-12 shadow-md ring-2 ring-[var(--hkui-sys-color-brand-fill-loud)]/20 -translate-y-1"
                            : idx === 1
                              ? "w-10 h-10 shadow-sm translate-y-1 opacity-95"
                              : idx === 2
                                ? "w-11 h-11 shadow-sm -translate-y-0.5 opacity-95"
                                : idx === 3
                                  ? "w-10 h-10 shadow-sm translate-x-1 opacity-90"
                                  : idx === 4
                                    ? "w-10 h-10 shadow-sm translate-y-1.5 opacity-90"
                                    : "w-10 h-10 shadow-sm -translate-x-1 opacity-90"
                        }`}
                      >
                        <PluginIconTile
                          slug={it.slug}
                          title={it.title}
                          itemType={it.itemType}
                          iconUrl={it.iconUrl}
                          capabilities={it.capabilities}
                          tags={it.tags}
                          size="sm"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-6 flex flex-col justify-center gap-2.5 bg-surface-lowered">
                  <span className="text-[11.5px] font-medium text-quiet">추천</span>
                  <h2 className="text-[19px] leading-[24px] font-semibold tracking-[-0.02em] text-normal m-0 truncate">
                    {featured.title}
                  </h2>
                  <p className="text-[12.5px] leading-[18px] text-quiet break-keep line-clamp-2 m-0">
                    {featured.description}
                  </p>
                  <div className="flex items-center gap-2 pt-1.5">
                    {featured.installed && featured.hasUi ? (
                      <Link
                        to="/apps/$slug"
                        params={{ slug: featured.slug }}
                        className="h-8 px-3.5 rounded-full bg-brand text-brand-on-loud text-[12.5px] font-medium inline-flex items-center gap-1 hover:opacity-90 transition-opacity"
                      >
                        열기
                      </Link>
                    ) : !featured.installed ? (
                      <button
                        type="button"
                        disabled={
                          installMutation.isPending &&
                          installMutation.variables?.canonicalKey === featured.canonicalKey
                        }
                        className="h-8 px-3.5 rounded-full bg-brand text-brand-on-loud text-[12.5px] font-medium inline-flex items-center gap-1 hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                        onClick={() => handleRowPlusClick(featured)}
                      >
                        + 추가
                      </button>
                    ) : null}
                    <Link
                      to="/plugins/$slug"
                      params={{ slug: featured.slug }}
                      search={{ itemType: featured.itemType }}
                      className="h-8 px-3.5 rounded-full bg-neutral-quiet hover:bg-surface-active text-normal text-[12.5px] font-medium inline-flex items-center transition-colors"
                    >
                      세부정보
                    </Link>
                  </div>
                </div>
              </section>

              {/* 모바일 컴팩트 추천 카드 (P-1M) */}
              <section
                aria-label="추천 플러그인"
                className="md:hidden rounded-[14px] p-4 flex items-center gap-3.5"
                style={{
                  background:
                    "linear-gradient(135deg, color-mix(in oklch, var(--hkui-sys-color-info-fill-quiet) 58%, var(--hkui-sys-color-surface-lowered)) 0%, var(--hkui-sys-color-surface-lowered) 100%)",
                }}
              >
                <PluginIconTile
                  slug={featured.slug}
                  title={featured.title}
                  itemType={featured.itemType}
                  iconUrl={featured.iconUrl}
                  capabilities={featured.capabilities}
                  tags={featured.tags}
                  size="md"
                />
                <Link
                  to="/plugins/$slug"
                  params={{ slug: featured.slug }}
                  search={{ itemType: featured.itemType }}
                  className="min-w-0 flex-1"
                >
                  <span className="text-[11px] font-medium text-quiet block">추천</span>
                  <p className="text-[15px] font-semibold text-normal truncate m-0">
                    {featured.title}
                  </p>
                  <p className="text-[12px] text-quiet truncate m-0">{featured.description}</p>
                </Link>
                {featured.installed && featured.hasUi ? (
                  <Link
                    to="/apps/$slug"
                    params={{ slug: featured.slug }}
                    className="h-8 px-3 rounded-full bg-brand text-brand-on-loud text-[12px] font-medium inline-flex items-center shrink-0"
                  >
                    열기
                  </Link>
                ) : !featured.installed ? (
                  <button
                    type="button"
                    disabled={
                      installMutation.isPending &&
                      installMutation.variables?.canonicalKey === featured.canonicalKey
                    }
                    className="h-8 px-3 rounded-full bg-brand text-brand-on-loud text-[12px] font-medium shrink-0 cursor-pointer disabled:opacity-50"
                    onClick={() => handleRowPlusClick(featured)}
                  >
                    + 추가
                  </button>
                ) : (
                  <Link
                    to="/plugins/$slug"
                    params={{ slug: featured.slug }}
                    search={{ itemType: featured.itemType }}
                    className="h-8 px-3 rounded-full bg-surface text-normal text-[12px] font-medium inline-flex items-center shrink-0"
                  >
                    보기
                  </Link>
                )}
              </section>
            </>
          ) : null}

          {/* 본문 목록 / 로딩 / 0건 빈 상태 */}
          {pluginsQuery.isLoading ? (
            <div className="py-16 flex items-center justify-center">
              <Spinner label="플러그인 목록 불러오는 중" />
            </div>
          ) : pluginsQuery.isError ? (
            <CoworkEmptyState
              kind="error"
              title="플러그인 목록을 불러오지 못했어요"
              description="잠시 후 다시 시도해 주세요."
              actions={
                <button
                  type="button"
                  className="cowork-btn-secondary h-9 px-3.5"
                  onClick={() => void pluginsQuery.refetch()}
                >
                  다시 시도
                </button>
              }
            />
          ) : items.length === 0 ? (
            <div className="py-10">
              <CoworkEmptyState
                kind={hasActiveFilter ? "search" : "empty"}
                title={
                  hasActiveFilter
                    ? "조건에 맞는 플러그인이 없어요"
                    : activeTab === "installed"
                      ? "아직 설치된 플러그인이 없어요"
                      : "등록된 플러그인이 아직 없어요"
                }
                description={
                  hasActiveFilter
                    ? "검색어나 필터 조건을 바꿔 다시 찾아보세요."
                    : activeTab === "installed"
                      ? "둘러보기 탭에서 필요한 플러그인을 워크스페이스에 추가해 보세요."
                      : "Git 저장소를 연동하거나 플러그인을 직접 등록하면 이곳에 표시됩니다."
                }
                actions={
                  hasActiveFilter ? (
                    <button
                      type="button"
                      className="cowork-btn-secondary h-9 px-3.5"
                      onClick={resetFilters}
                    >
                      검색 · 필터 초기화
                    </button>
                  ) : activeTab === "installed" ? (
                    <button
                      type="button"
                      className="h-9 px-4 rounded-[8px] bg-brand text-brand-on-loud text-[13px] font-medium hover:opacity-90 cursor-pointer"
                      onClick={() => switchTab("browse")}
                    >
                      둘러보기로 이동
                    </button>
                  ) : isAdmin ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="h-9 px-4 rounded-[8px] bg-brand text-brand-on-loud text-[13px] font-medium hover:opacity-90 cursor-pointer"
                        onClick={() => registerDialogRef.current?.showModal()}
                      >
                        플러그인 등록
                      </button>
                      <Link to="/admin/git" className="cowork-btn-secondary h-9 px-3.5">
                        Git 연동
                      </Link>
                    </div>
                  ) : null
                }
              />
            </div>
          ) : (
            <div className="flex flex-col gap-6 pt-1">
              {groupedSections.map((group) => (
                <section
                  key={group.category}
                  className="flex flex-col gap-2 md:gap-3"
                  data-category={group.category}
                >
                  <div>
                    <h2 className="text-[13.5px] md:text-[14.5px] font-semibold text-normal tracking-[-0.015em] m-0">
                      {group.meta.label}
                    </h2>
                    <p className="hidden md:block text-[12px] text-quiet mt-0.5 mb-0">
                      {group.meta.description}
                    </p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-1 md:gap-y-3.5">
                    {group.items.map((plugin) => renderPluginRow(plugin))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>

      {isAdmin ? <RegisterAppDialog dialogRef={registerDialogRef} /> : null}
    </div>
  );
}
