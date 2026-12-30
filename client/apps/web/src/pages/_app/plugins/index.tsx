import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Popover,
  Spinner,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { countDiagnosticsBySeverity, formatShortSha } from "@/features/builder";
import {
  AddPublicSourceDialog,
  InstallPluginDialog,
  PLUGIN_CAPABILITY_LABELS,
  PLUGIN_CATEGORY_META,
  PLUGIN_CATEGORY_ORDER,
  PLUGIN_SOURCE_LABELS,
  PluginIconTile,
  summarizeSkillsRequires,
  TeamSidebarDefaultsDialog,
  type InstallPluginDialogResult,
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
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { canViewBuilderSources, hasPermission } from "@/shared/lib/permissions";
import { CodeSnippet } from "@/shared/ui/code-snippet";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { DitherArtwork } from "@/shared/ui/dither-artwork";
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
  // 구 ?tab= 북마크가 오류 없이 단일 목록으로 진입하도록 선택 파라미터만 무해하게 허용합니다.
  validateSearch: (search: Record<string, unknown>): { tab?: PluginTab } => ({
    tab: search.tab === "installed" || search.tab === "browse" ? search.tab : undefined,
  }),
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: coworkQueryKeys.plugins({
        q: undefined,
        category: "all",
        capability: "all",
        source: "all",
      }),
      queryFn: () =>
        coworkApi.plugins.list({
          category: "all",
          capability: "all",
          source: "all",
        }),
    }),
  component: PluginsListPage,
});

function PluginsListPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const branding = useWorkspaceBranding();
  const { setTopbarMeta } = useWorkspaceShell();
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isMobile = useIsMobile();
  const isAdmin = hasPermission(user, "apps.approve");
  const canViewSources = canViewBuilderSources(user);

  const [queryInput, setQueryInput] = useState("");
  const debouncedQuery = useDebouncedValue(queryInput.trim(), 160);
  const [sourceFilter, setSourceFilter] = useState<PluginSourceFilter>("all");
  const [capabilityFilter, setCapabilityFilter] = useState<PluginCapabilityFilter>("all");
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);
  const [installTarget, setInstallTarget] = useState<PluginSummaryView | null>(null);
  const [addPublicOpen, setAddPublicOpen] = useState(false);
  const [teamSidebarOpen, setTeamSidebarOpen] = useState(false);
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
    if (!openMenuKey) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest("[data-plugin-row-menu]")) {
        setOpenMenuKey(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenuKey(null);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenuKey]);

  const queryParams = useMemo(
    () => ({
      q: debouncedQuery || undefined,
      category: "all" as const,
      capability: capabilityFilter,
      source: sourceFilter,
    }),
    [debouncedQuery, capabilityFilter, sourceFilter],
  );

  const pluginsQuery = useQuery({
    queryKey: coworkQueryKeys.plugins(queryParams),
    queryFn: () => coworkApi.plugins.list(queryParams),
    placeholderData: (prev) => prev,
  });

  const appsQuery = useQuery({
    queryKey: coworkQueryKeys.apps,
    queryFn: () => coworkApi.apps.list(),
    enabled: teamSidebarOpen,
  });

  const pendingCount = pluginsQuery.data?.pendingApprovalCount ?? 0;
  const pendingListQuery = useQuery({
    queryKey: coworkQueryKeys.plugins({ pendingBanner: true }),
    queryFn: () => coworkApi.plugins.list({}),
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

  const handleInstalled = (res: InstallPluginDialogResult) => {
    void invalidatePluginCaches();
    if (res.oauthCredentials) {
      setIssuedOAuth({
        title: res.plugin.title,
        clientId: res.oauthCredentials.clientId,
        clientSecret: res.oauthCredentials.clientSecret,
      });
    }
  };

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

  const resetFilters = () => {
    setQueryInput("");
    setSourceFilter("all");
    setCapabilityFilter("all");
  };

  const handleRowPlusClick = (plugin: PluginSummaryView) => {
    if (isAdmin) {
      setInstallTarget(plugin);
      return;
    }
    void navigate({
      to: "/plugins/$slug",
      params: { slug: plugin.slug },
      search: { itemType: plugin.itemType },
    });
  };

  const renderHeaderActions = (compact = false) => {
    if (!isAdmin) return null;
    return (
      <div className="flex items-center gap-1.5 shrink-0">
        {!compact ? (
          <Button
            variant="plain"
            size="s"
            onClick={() => setTeamSidebarOpen(true)}
            start={<Icon name="layout-list" size={14} />}
          >
            사이드바 기본 설정
          </Button>
        ) : null}
        <Button
          variant="outlined"
          size={compact ? "xs" : "s"}
          onClick={() => setAddPublicOpen(true)}
          start={<Icon name="link" size={13} />}
        >
          {compact ? "공개 URL" : "공개 URL · 인덱스 추가"}
        </Button>
      </div>
    );
  };

  const renderPluginRow = (plugin: PluginSummaryView) => {
    const rowKey = `${plugin.itemType}:${plugin.slug}`;
    const menuOpen = openMenuKey === rowKey;
    const isInstalling = installTarget?.canonicalKey === plugin.canonicalKey;
    const isPending =
      plugin.installStatus === "pending_install" ||
      plugin.installStatus === "pending_reapproval";
    const pluginSkills = plugin.skills ?? [];
    const reqSummary = summarizeSkillsRequires(pluginSkills);
    const skillCount =
      typeof plugin.skillCount === "number"
        ? plugin.skillCount
        : pluginSkills.length > 0
          ? pluginSkills.length
          : plugin.hasSkill
            ? 1
            : 0;
    const mcpCount =
      (plugin.mcpServers?.length ?? 0) > 0
        ? plugin.mcpServers!.length
        : plugin.hasMcp
          ? 1
          : 0;
    const agentConnectable =
      typeof plugin.agentConnectable === "boolean"
        ? plugin.agentConnectable
        : skillCount > 0 || mcpCount > 0 || plugin.hasSkill || plugin.hasMcp;
    const diagCounts = countDiagnosticsBySeverity(plugin.sourceDiagnostics);
    const shortSha = formatShortSha(plugin.sourceCommitSha);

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
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <p className="text-[13.5px] font-semibold leading-[18px] text-normal truncate group-hover:underline">
                {plugin.title}
              </p>
              {plugin.installed ? (
                <Badge color="success" variant="filled" size="xs" className="shrink-0">
                  사용 중
                </Badge>
              ) : null}
              {plugin.hasUi ? (
                <Badge color="neutral" variant="filled" size="xs" className="shrink-0">
                  앱 화면
                </Badge>
              ) : null}
              {skillCount > 0 ? (
                <Badge
                  color="neutral"
                  variant="filled"
                  size="xs"
                  className="shrink-0 tabular-nums"
                >
                  스킬 {skillCount}개
                </Badge>
              ) : null}
              {reqSummary.noneCount > 0 ? (
                <Badge
                  color="success"
                  variant="filled"
                  size="xs"
                  shape="rounded"
                  className="shrink-0 font-mono tabular-nums"
                >
                  requires: none · {reqSummary.noneCount}
                </Badge>
              ) : null}
              {reqSummary.toolCount > 0 ? (
                <Badge
                  color="info"
                  variant="filled"
                  size="xs"
                  shape="rounded"
                  className="shrink-0 tabular-nums"
                >
                  도구 필요 · {reqSummary.toolCount}
                </Badge>
              ) : null}
              {mcpCount > 0 ? (
                <Badge
                  color="neutral"
                  variant="filled"
                  size="xs"
                  className="shrink-0 tabular-nums"
                >
                  MCP {mcpCount}개
                </Badge>
              ) : null}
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
              ) : plugin.sourceDisconnected || diagCounts.error > 0 ? (
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{
                    backgroundColor:
                      diagCounts.error > 0
                        ? "var(--hkui-sys-color-danger-fill-loud)"
                        : "var(--hkui-sys-color-warning-fill-loud)",
                  }}
                  title={diagCounts.error > 0 ? "진단 오류 확인 필요" : "원본 연결 끊김"}
                />
              ) : null}
            </div>
            <p className="text-[12px] leading-[16px] text-quiet truncate mt-0.5">
              {plugin.description}
              {shortSha ? (
                <span className="ml-2 font-mono text-[11px] opacity-80">{shortSha}</span>
              ) : null}
            </p>
          </div>
        </Link>

        {plugin.installed ? (
          <div className="relative shrink-0" data-plugin-row-menu="">
            <Button
              variant="plain"
              size="xs"
              aria-label={`${plugin.title} 메뉴`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="!w-7 !h-7 !p-0 text-quiet hover:text-normal shrink-0"
              onClick={() => setOpenMenuKey(menuOpen ? null : rowKey)}
            >
              <Icon name="menu-dots-vertical" variant="solid" size={15} />
            </Button>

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
                {agentConnectable ? (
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
                ) : null}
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
          <Button
            variant="plain"
            size="xs"
            loading={isInstalling}
            aria-label={`${plugin.title} 추가`}
            className="!w-7 !h-7 !p-0 text-quiet hover:text-normal shrink-0"
            onClick={() => handleRowPlusClick(plugin)}
          >
            <Icon name="plus" size={16} />
          </Button>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-surface">
      {/* 모바일 상단 헤더 */}
      <header className="md:hidden h-12 px-4 border-b border-surface bg-surface flex items-center justify-between gap-2 shrink-0 z-20">
        <h1 className="text-[17px] font-semibold tracking-[-0.02em] text-normal m-0">
          플러그인
        </h1>
        {renderHeaderActions(true)}
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-[780px] mx-auto px-4 md:px-6 pt-4 md:py-8 pb-24 md:pb-12 flex flex-col gap-5">
          {/* 데스크톱 단일 목록 헤더 */}
          <div className="hidden md:flex items-center justify-between gap-4">
            <h1 className="text-[20px] leading-[26px] font-semibold tracking-[-0.025em] text-normal m-0">
              플러그인
            </h1>
            {renderHeaderActions(false)}
          </div>

          {/* 에이전틱 빌더 안내 배너 */}
          {!isMobile && !hasActiveFilter ? (
            <section
              aria-label="Git 소스 연결 안내"
              className="rounded-[16px] overflow-hidden bg-surface-lowered border border-surface hidden md:grid md:grid-cols-[168px_1fr]"
            >
              <div className="relative min-h-[124px] overflow-hidden">
                <DitherArtwork
                  src="/brand/login-art.webp"
                  dominantColor="#3f86c6"
                  pixelSize={2}
                  focalX={0.44}
                  focalY={0.58}
                  fadeRight
                  shimmer
                />
              </div>
              <div className="px-5 py-4 flex flex-col justify-center gap-1.5 min-w-0">
                <h2 className="text-[16px] leading-[22px] font-semibold tracking-[-0.02em] text-normal m-0">
                  {canViewSources
                    ? "Git 저장소를 연결해 플러그인을 동기화하세요"
                    : "팀 플러그인과 에이전트를 연결해 보세요"}
                </h2>
                <p className="text-[12.5px] leading-[18px] text-quiet m-0">
                  {canViewSources
                    ? "GitHub · GitLab · Gitea 토큰 연결 또는 공개 URL 1줄로 팀 전용 플러그인을 자동 동기화합니다."
                    : "로컬 에이전트 연결 가이드와 플러그인 진단 상태를 빌더에서 확인할 수 있습니다."}
                </p>
                <div className="pt-1.5 flex flex-wrap items-center gap-2">
                  {canViewSources ? (
                    <>
                      <Button
                        color="brand"
                        size="m"
                        render={<Link to="/builder/sources" />}
                      >
                        소스 연결
                      </Button>
                      <Button
                        variant="outlined"
                        size="m"
                        render={<Link to="/builder" />}
                      >
                        에이전틱 빌더
                      </Button>
                    </>
                  ) : (
                    <Button
                      color="brand"
                      size="m"
                      render={<Link to="/builder" />}
                    >
                      에이전틱 빌더
                    </Button>
                  )}
                </div>
              </div>
            </section>
          ) : null}

          {/* 검색 + 원형 필터 버튼 */}
          <div className="flex items-center gap-2 md:gap-2.5">
            <div className="flex-1 min-w-0">
              <TextField
                type="search"
                variant="filled"
                size="m"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="플러그인 검색..."
                aria-label="플러그인 검색"
                className="!rounded-full"
                start={<Icon name="search" size={16} className="text-quiet" />}
                end={
                  queryInput ? (
                    <Button
                      variant="plain"
                      size="xs"
                      aria-label="검색어 지우기"
                      className="!w-6 !h-6 !rounded-full !p-0"
                      onClick={() => setQueryInput("")}
                    >
                      <Icon name="close" size={12} />
                    </Button>
                  ) : undefined
                }
              />
            </div>

            <div className="shrink-0">
              <Button
                variant="filled"
                size="m"
                popoverTarget="plugins-filter-popover"
                aria-label="필터"
                className={`relative !w-10 !h-10 !rounded-full !p-0 border-surface hover:border-surface shrink-0 ${
                  activeFilterCount > 0 ? "bg-surface-selected text-normal" : "text-quiet"
                }`}
              >
                <Icon name="filter" size={16} />
                {activeFilterCount > 0 ? (
                  <span
                    className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-brand"
                    aria-hidden="true"
                  />
                ) : null}
              </Button>

              <Popover
                id="plugins-filter-popover"
                label="플러그인 필터"
                placement="bottom"
                style={{ positionArea: "block-end span-inline-start" }}
              >
                <div className="w-[248px] flex flex-col gap-3.5">
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11.5px] font-medium text-quiet">출처</span>
                    <div className="flex flex-wrap gap-1.5">
                      {SOURCE_FILTER_OPTIONS.map((opt) => {
                        const active = sourceFilter === opt.value;
                        return (
                          <Button
                            key={opt.value}
                            color={active ? "brand" : "neutral"}
                            variant={active ? "accent" : "filled"}
                            size="xs"
                            className="!rounded-full"
                            onClick={() => setSourceFilter(opt.value)}
                          >
                            {opt.label}
                          </Button>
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
                          <Button
                            key={opt.value}
                            color={active ? "brand" : "neutral"}
                            variant={active ? "accent" : "filled"}
                            size="xs"
                            className="!rounded-full"
                            onClick={() => setCapabilityFilter(opt.value)}
                          >
                            {opt.label}
                          </Button>
                        );
                      })}
                    </div>
                  </div>

                  {activeFilterCount > 0 ? (
                    <div className="pt-2 border-t border-surface flex justify-start">
                      <Button variant="plain" size="xs" onClick={resetFilters}>
                        필터 초기화
                      </Button>
                    </div>
                  ) : null}
                </div>
              </Popover>
            </div>
          </div>

          {/* 활성 필터 요약 칩 */}
          {activeFilterCount > 0 ? (
            <div className="flex items-center flex-wrap gap-1.5 -mt-2">
              {sourceFilter !== "all" ? (
                <Button
                  variant="filled"
                  size="xs"
                  className="!rounded-full"
                  end={<Icon name="close" size={11} className="text-quiet" />}
                  onClick={() => setSourceFilter("all")}
                >
                  출처: {PLUGIN_SOURCE_LABELS[sourceFilter]}
                </Button>
              ) : null}
              {capabilityFilter !== "all" ? (
                <Button
                  variant="filled"
                  size="xs"
                  className="!rounded-full"
                  end={<Icon name="close" size={11} className="text-quiet" />}
                  onClick={() => setCapabilityFilter("all")}
                >
                  기능: {PLUGIN_CAPABILITY_LABELS[capabilityFilter]}
                </Button>
              ) : null}
            </div>
          ) : null}

          {/* 1회성 OAuth 자격증명 표시 */}
          {issuedOAuth ? (
            <div className="flex flex-col gap-2">
              <Callout color="success" size="s">
                <div className="flex items-center justify-between gap-3">
                  <strong className="text-[13px]">
                    &lsquo;{issuedOAuth.title}&rsquo; OAuth 2.0 SSO 클라이언트가 발급되었어요
                  </strong>
                  <Button variant="plain" size="xs" onClick={() => setIssuedOAuth(null)}>
                    닫기
                  </Button>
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
                          <Button
                            variant="outlined"
                            size="xs"
                            disabled={busy}
                            className="!rounded-full"
                            onClick={() => rejectUpdateMutation.mutate(pending.slug)}
                          >
                            거절
                          </Button>
                        ) : null}
                        <Button
                          color="brand"
                          size="xs"
                          loading={busy}
                          className="!rounded-full"
                          onClick={() =>
                            isReapproval
                              ? approveMutation.mutate(pending)
                              : setInstallTarget(pending)
                          }
                        >
                          {isReapproval ? "변경 재승인" : "설치 · SSO 활성화"}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* 본문 단일 목록 / 로딩 / 0건 빈 상태 */}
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
                <Button variant="outlined" size="m" onClick={() => void pluginsQuery.refetch()}>
                  다시 시도
                </Button>
              }
            />
          ) : items.length === 0 ? (
            <div className="py-10">
              <CoworkEmptyState
                kind={hasActiveFilter ? "search" : "empty"}
                title={hasActiveFilter ? "검색 결과가 없어요" : "등록된 플러그인이 없어요"}
                description={
                  hasActiveFilter
                    ? "검색어나 필터를 바꿔 다시 찾아보세요."
                    : canViewSources
                      ? "빌더의 소스 연결에서 Git 저장소 또는 공개 URL을 연결해 보세요."
                      : "관리자가 Git 저장소를 연결하면 이곳에 플러그인이 표시됩니다."
                }
                actions={
                  hasActiveFilter ? (
                    <Button variant="outlined" size="m" onClick={resetFilters}>
                      검색 · 필터 초기화
                    </Button>
                  ) : canViewSources ? (
                    <Button color="brand" size="m" render={<Link to="/builder/sources" />}>
                      소스 연결
                    </Button>
                  ) : undefined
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
                  <h2 className="text-[13.5px] md:text-[14.5px] font-semibold text-normal tracking-[-0.015em] m-0">
                    {group.meta.label}
                  </h2>
                  <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
                    {group.items.map((plugin) => (
                      <div key={plugin.canonicalKey} className="py-1.5">
                        {renderPluginRow(plugin)}
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>

      <InstallPluginDialog
        open={Boolean(installTarget)}
        plugin={installTarget}
        onClose={() => setInstallTarget(null)}
        onInstalled={handleInstalled}
      />

      <AddPublicSourceDialog
        open={addPublicOpen}
        onClose={() => setAddPublicOpen(false)}
      />

      <TeamSidebarDefaultsDialog
        open={teamSidebarOpen}
        apps={appsQuery.data ?? []}
        onClose={() => setTeamSidebarOpen(false)}
      />
    </div>
  );
}
