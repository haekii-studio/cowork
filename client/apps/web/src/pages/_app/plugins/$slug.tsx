import { useEffect, useId, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Divider,
  Popover,
  Spinner,
  Tabs,
  TabsList,
  TabsTab,
  useToast,
} from "@haekii-studio/ui-react";
import {
  buildPluginDetailTabs,
  formatContextTokens,
  InstallPluginDialog,
  PLUGIN_CAPABILITY_LABELS,
  PLUGIN_ITEM_TYPE_LABELS,
  PLUGIN_SOURCE_LABELS,
  PluginAgentEligibilityList,
  PluginIconTile,
  PluginSkillsExplorer,
  resolveActivePluginTab,
  resolveAgentEligibility,
  resolvePluginCapabilitiesFlags,
  summarizeSkillsRequires,
  type InstallPluginDialogResult,
  type PluginDetailTab,
} from "@/features/plugins";
import { ProfileCard, type ProfileCardProfile } from "@/features/profile-card";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type {
  CatalogItemType,
  PluginAgentBindingsView,
  PluginDetailView,
  PluginPermissionMode,
} from "@/shared/api/types";
import { APP_BROWSER_PERMISSION_LIST } from "@/shared/lib/app-browser-permissions";
import { OAUTH_SCOPE_MAP } from "@/shared/lib/oauth-scopes";
import { hasPermission } from "@/shared/lib/permissions";
import { formatRelativeDate } from "@/shared/lib/format-date";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { CodeSnippet } from "@/shared/ui/code-snippet";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { DestructiveConfirmDialog } from "@/shared/ui/destructive-confirm-dialog";
import { Icon } from "@/shared/ui/icon";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";
import { VisibilityBadge } from "@/shared/ui/status-badge";
import { UserAvatar } from "@/shared/ui/user-avatar";

const VALID_ITEM_TYPES = new Set<CatalogItemType>(["app", "skill", "mcp", "guide", "bundle"]);
const VALID_DETAIL_TABS = new Set<PluginDetailTab>([
  "overview",
  "components",
  "account",
  "skill",
  "mcp",
  "agents",
  "permissions",
]);

function parseItemType(value: unknown): CatalogItemType | undefined {
  return typeof value === "string" && VALID_ITEM_TYPES.has(value as CatalogItemType)
    ? (value as CatalogItemType)
    : undefined;
}

function parseDetailTab(value: unknown): PluginDetailTab | undefined {
  return typeof value === "string" && VALID_DETAIL_TABS.has(value as PluginDetailTab)
    ? (value as PluginDetailTab)
    : undefined;
}

function hidePopoverById(id: string) {
  const el = document.getElementById(id);
  if (el && typeof (el as HTMLElement & { hidePopover?: () => void }).hidePopover === "function") {
    (el as HTMLElement & { hidePopover: () => void }).hidePopover();
  }
}

function parseSearchText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export const Route = createFileRoute("/_app/plugins/$slug")({
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    tab?: PluginDetailTab;
    itemType?: CatalogItemType;
    skill?: string;
    dir?: string;
    path?: string;
  } => ({
    tab: parseDetailTab(search.tab),
    itemType: parseItemType(search.itemType),
    skill: parseSearchText(search.skill),
    dir: parseSearchText(search.dir),
    path: parseSearchText(search.path),
  }),
  loaderDeps: ({ search }) => ({ itemType: search.itemType }),
  loader: ({ context, params, deps }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.pluginDetail(params.slug, deps.itemType),
        queryFn: () => coworkApi.plugins.get(params.slug, deps.itemType),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.pluginAgents(params.slug, deps.itemType),
        queryFn: () => coworkApi.plugins.listAgents(params.slug, deps.itemType),
      }),
    ]),
  component: PluginDetailRoute,
});

function PluginDetailRoute() {
  const { slug } = Route.useParams();
  const { tab, itemType, skill, dir, path } = Route.useSearch();
  return (
    <PluginDetailContent
      key={`${slug}:${itemType ?? "auto"}`}
      slug={slug}
      requestedTab={tab}
      itemType={itemType}
      skillParam={skill}
      dirParam={dir}
      pathParam={path}
    />
  );
}

function PluginDetailContent({
  slug,
  requestedTab,
  itemType,
  skillParam,
  dirParam,
  pathParam,
}: {
  slug: string;
  requestedTab?: PluginDetailTab;
  itemType?: CatalogItemType;
  skillParam?: string;
  dirParam?: string;
  pathParam?: string;
}) {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = hasPermission(user, "apps.approve");
  const canManageAgents = hasPermission(user, "agents.manage");
  const canReadRoles = hasPermission(user, "roles.read");
  const canReadDirectory = hasPermission(user, "directory.read");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { setTopbarMeta } = useWorkspaceShell();

  const headerMenuId = `plugin-detail-menu-${useId().replace(/:/g, "")}`;
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [installDialogOpen, setInstallDialogOpen] = useState(false);
  const [issuedOAuth, setIssuedOAuth] = useState<{
    clientId: string;
    clientSecret: string;
  } | null>(null);
  const [expandedMcpServerKey, setExpandedMcpServerKey] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: coworkQueryKeys.pluginDetail(slug, itemType),
    queryFn: () => coworkApi.plugins.get(slug, itemType),
  });

  const agentsQuery = useQuery({
    queryKey: coworkQueryKeys.pluginAgents(slug, itemType),
    queryFn: () => coworkApi.plugins.listAgents(slug, itemType),
    enabled: detailQuery.isSuccess,
  });

  const plugin: PluginDetailView | undefined = detailQuery.data;
  const resolvedItemType = plugin?.itemType ?? itemType;

  const capabilityFlags = useMemo(
    () => (plugin ? resolvePluginCapabilitiesFlags(plugin) : null),
    [plugin],
  );

  const agentEnabledCount = agentsQuery.data
    ? agentsQuery.data.agents.filter((agent) => agent.enabled).length
    : capabilityFlags?.connectedEnabledCount;

  const visibleTabs = useMemo(
    () =>
      plugin
        ? buildPluginDetailTabs(plugin, { agentCountOverride: agentEnabledCount })
        : [],
    [plugin, agentEnabledCount],
  );

  const activeTab = useMemo(
    () => resolveActivePluginTab(requestedTab, visibleTabs),
    [requestedTab, visibleTabs],
  );

  const rolesQuery = useQuery({
    queryKey: coworkQueryKeys.roles,
    queryFn: () => coworkApi.roles.list(),
    enabled: Boolean(
      plugin && canReadRoles && plugin.allowedRoleIds.length > 0 && activeTab === "permissions",
    ),
  });

  useEffect(() => {
    setTopbarMeta({
      crumbs: [
        { label: "플러그인", to: "/plugins" },
        { label: plugin?.title ?? slug },
      ],
    });
    return () => setTopbarMeta(null);
  }, [plugin?.title, setTopbarMeta, slug]);

  const pluginFiles = useMemo(() => plugin?.files ?? [], [plugin?.files]);
  const pluginRefs = useMemo(() => plugin?.refs ?? [], [plugin?.refs]);
  const pluginSkills = useMemo(() => plugin?.skills ?? [], [plugin?.skills]);
  const pluginMcpServers = useMemo(() => plugin?.mcpServers ?? [], [plugin?.mcpServers]);

  const roleNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const role of rolesQuery.data ?? []) {
      map.set(role.id, role.name);
    }
    return map;
  }, [rolesQuery.data]);

  const invalidateAll = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginsRoot }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.appDetail(slug) }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.appFavorites }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.adminNavApps }),
    ]);

  const handleInstalled = (res: InstallPluginDialogResult) => {
    queryClient.setQueryData(coworkQueryKeys.pluginDetail(slug, itemType), res.plugin);
    void invalidateAll();
    void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginAgents(slug, itemType) });
    if (res.oauthCredentials) {
      setIssuedOAuth(res.oauthCredentials);
    }
  };

  const uninstallMutation = useMutation({
    mutationFn: () => coworkApi.plugins.uninstall(slug, resolvedItemType),
    onSuccess: () => {
      void invalidateAll();
      hidePopoverById(headerMenuId);
      toast.show({ title: "워크스페이스 설치를 해제했어요.", color: "neutral" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "설치 해제에 실패했어요.",
        color: "danger",
      });
    },
  });

  const approveMutation = useMutation({
    mutationFn: () => coworkApi.apps.approve(slug, { installForOrg: true }),
    onSuccess: (res) => {
      void invalidateAll();
      if (res.oauthCredentials) {
        setIssuedOAuth(res.oauthCredentials);
      }
      toast.show({ title: `'${res.app.title}' 승인을 완료했어요.`, color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "승인에 실패했어요.",
        color: "danger",
      });
    },
  });

  const rejectUpdateMutation = useMutation({
    mutationFn: () => coworkApi.apps.rejectUpdate(slug),
    onSuccess: () => {
      void invalidateAll();
      toast.show({ title: "변경 요청을 거절하고 기존 설정을 유지했어요.", color: "neutral" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "변경 거절에 실패했어요.",
        color: "danger",
      });
    },
  });

  const favoriteMutation = useMutation({
    mutationFn: async (currentlyFavorited: boolean) => {
      if (currentlyFavorited) {
        await coworkApi.apps.removeFavorite(slug);
      } else {
        await coworkApi.apps.addFavorite(slug);
      }
      return !currentlyFavorited;
    },
    onSuccess: (next) => {
      void invalidateAll();
      hidePopoverById(headerMenuId);
      toast.show({
        title: next ? "즐겨찾기에 고정했어요." : "즐겨찾기에서 해제했어요.",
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

  const deleteMutation = useMutation({
    mutationFn: () =>
      resolvedItemType === "app"
        ? coworkApi.apps.remove(slug)
        : coworkApi.catalog.remove(resolvedItemType!, slug),
    onSuccess: async () => {
      void invalidateAll();
      setDeleteDialogOpen(false);
      toast.show({ title: "플러그인을 삭제했어요.", color: "neutral" });
      await navigate({ to: "/plugins" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "삭제에 실패했어요.",
        color: "danger",
      });
    },
  });

  const openDmMutation = useMutation({
    mutationFn: (targetUserId: string) =>
      coworkApi.messaging.createOrOpenRoom({ kind: "dm", targetUserId }),
    onSuccess: async (room) => {
      await navigate({ to: "/messages/$roomId", params: { roomId: room.id } });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "대화를 열지 못했어요.",
        color: "danger",
      });
    },
  });

  const agentsQueryKey = coworkQueryKeys.pluginAgents(slug, itemType);

  const bindingMutation = useMutation({
    mutationFn: (vars: {
      agentId: string;
      enabled?: boolean;
      permissionMode?: PluginPermissionMode;
    }) =>
      coworkApi.plugins.updateAgentBinding(slug, vars.agentId, {
        itemType: resolvedItemType,
        enabled: vars.enabled,
        permissionMode: vars.permissionMode,
      }),
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: agentsQueryKey });
      const prev = queryClient.getQueryData<PluginAgentBindingsView>(agentsQueryKey);
      if (prev) {
        queryClient.setQueryData<PluginAgentBindingsView>(agentsQueryKey, {
          ...prev,
          agents: prev.agents.map((agent) =>
            agent.agentId === vars.agentId
              ? {
                  ...agent,
                  enabled: vars.enabled ?? agent.enabled,
                  permissionMode: vars.permissionMode ?? agent.permissionMode,
                }
              : agent,
          ),
        });
      }
      return { prev };
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<PluginAgentBindingsView>(agentsQueryKey, (prev) =>
        prev
          ? {
              ...prev,
              agents: prev.agents.map((agent) =>
                agent.agentId === updated.agentId ? updated : agent,
              ),
            }
          : prev,
      );
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginDetail(slug, itemType) });
      toast.show({ title: `${updated.name} 연결 설정을 저장했어요.`, color: "success" });
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(agentsQueryKey, ctx.prev);
      }
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "설정을 저장하지 못했어요.",
        color: "danger",
      });
    },
  });

  const refreshMcpMutation = useMutation({
    mutationFn: () =>
      coworkApi.plugins.refreshMcpTools(slug, { itemType: resolvedItemType }),
    onSuccess: (res) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginDetail(slug, itemType) }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginsRoot }),
      ]);
      toast.show({
        title: `MCP 도구 ${res.totalToolCount}개를 새로고침했어요.`,
        description: res.warnings.length > 0 ? res.warnings[0]?.reason : undefined,
        color: res.warnings.length > 0 ? "warning" : "success",
      });
    },
    onError: (err) => {
      toast.show({
        title:
          err instanceof ProblemDetailsError ? err.message : "MCP 도구 새로고침에 실패했어요.",
        color: "danger",
      });
    },
  });

  const switchTab = (next: PluginDetailTab) => {
    void navigate({
      to: "/plugins/$slug",
      params: { slug },
      search: {
        tab: next === "overview" ? undefined : next,
        itemType,
        skill: next === "skill" ? skillParam : undefined,
        dir: next === "skill" ? dirParam : undefined,
        path: next === "skill" ? pathParam : undefined,
      },
      replace: true,
    });
  };

  const copyText = async (text: string, successTitle: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.show({ title: successTitle, color: "success" });
    } catch {
      toast.show({ title: "클립보드 복사에 실패했어요.", color: "warning" });
    }
  };

  const copyInstallPrompt = () => {
    if (!plugin) return;
    void copyText(
      `Cowork 플러그인에서 '${plugin.canonicalKey}' 항목을 이 프로젝트에 설치해 줘`,
      "설치 안내 문구를 복사했어요.",
    );
  };

  const grantedBrowserPermissions = APP_BROWSER_PERMISSION_LIST.filter((item) =>
    (plugin?.browserPermissions ?? []).includes(item.permission),
  );

  const creatorProfile: ProfileCardProfile | null = useMemo(() => {
    if (!plugin?.creator) return null;
    const creator = plugin.creator;
    return {
      kind: "member",
      id: creator.userId,
      name: creator.displayName,
      handle: creator.handle ?? (creator.email.split("@")[0] || null),
      email: creator.email,
      roleLabel:
        creator.role === "owner"
          ? "소유자"
          : creator.role === "admin"
            ? "관리자"
            : "멤버",
      roleColor:
        creator.role === "owner"
          ? "brand"
          : creator.role === "admin"
            ? "info"
            : "neutral",
      title: creator.title || "에이전틱 빌더",
      status: creator.presenceStatus ?? null,
      statusMessage: creator.statusMessage ?? null,
      isSelf: creator.userId === user.id,
      avatarUrl: creator.avatarUrl,
      avatarDominantColor: creator.avatarDominantColor,
      avatarShape: creator.avatarMember,
      avatarColor: creator.avatarBgColor,
      avatarStyle: creator.avatarStyle,
      badges: [{ label: "에이전틱 빌더", color: "neutral" }],
      meta: [
        { label: "플러그인", value: plugin.title, icon: "grid" },
        { label: "버전", value: `v${plugin.version}`, icon: "git-branch" },
      ],
    };
  }, [plugin, user.id]);

  const contextTokensLabel = formatContextTokens(
    plugin?.preloadTokenEstimate ?? plugin?.contextTokenEstimate,
  );
  const skillRequiresSummary = useMemo(
    () => summarizeSkillsRequires(pluginSkills),
    [pluginSkills],
  );
  const primaryAgent = agentsQuery.data?.agents[0] ?? null;
  const primaryAgentEval = useMemo(
    () =>
      primaryAgent ? resolveAgentEligibility(primaryAgent, pluginSkills) : null,
    [primaryAgent, pluginSkills],
  );
  const resolvedAgentConnectable =
    typeof agentsQuery.data?.agentConnectable === "boolean"
      ? agentsQuery.data.agentConnectable
      : Boolean(capabilityFlags?.agentConnectable);
  const connectionStatus = plugin?.accountSummary ?? plugin?.connectionSummary;
  const connectedAgentsList = plugin?.connectedAgents ?? [];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-surface">
      <div className="max-w-[780px] mx-auto px-4 md:px-6 py-5 md:py-7 pb-24 md:pb-12 flex flex-col gap-5">
        <div>
          <Link
            to="/plugins"
            className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-quiet hover:text-normal transition-colors"
          >
            <Icon name="arrow-left" size={16} />
            <span>플러그인</span>
          </Link>
        </div>

        {detailQuery.isLoading ? (
          <div className="py-16 flex items-center justify-center">
            <Spinner label="플러그인 정보 불러오는 중" />
          </div>
        ) : detailQuery.isError || !plugin ? (
          <CoworkEmptyState
            kind="not-found"
            title="플러그인을 찾을 수 없어요"
            description="요청한 플러그인이 존재하지 않거나 삭제되었어요."
            actions={
              <Button variant="outlined" size="m" render={<Link to="/plugins" />}>
                플러그인 목록으로
              </Button>
            }
          />
        ) : (
          <>
            {/* 헤더 (P-2 · P-2M) */}
            <header className="flex items-start justify-between gap-3 md:gap-4">
              <div className="flex items-start gap-3.5 min-w-0">
                <PluginIconTile
                  slug={plugin.slug}
                  title={plugin.title}
                  itemType={plugin.itemType}
                  iconUrl={plugin.iconUrl}
                  capabilities={plugin.capabilities}
                  tags={plugin.tags}
                  size="md"
                />
                <div className="min-w-0">
                  <h1 className="text-[20px] leading-[26px] font-semibold tracking-[-0.025em] text-normal m-0 truncate">
                    {plugin.title}
                  </h1>
                  <p className="text-[13px] text-quiet mt-0.5 mb-0 break-keep">
                    {plugin.description}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {plugin.installStatus === "installed" ? (
                  <Badge color="success" variant="filled" size="s">
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-[var(--hkui-sys-color-success-fill-loud)]" />
                    사용 중
                  </Badge>
                ) : plugin.installStatus === "pending_reapproval" ? (
                  <Badge color="danger" variant="filled" size="s">
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-[var(--hkui-sys-color-danger-fill-loud)]" />
                    재승인 필요
                  </Badge>
                ) : plugin.installStatus === "pending_install" ? (
                  <Badge color="warning" variant="filled" size="s">
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-[var(--hkui-sys-color-warning-fill-loud)]" />
                    승인 대기
                  </Badge>
                ) : isAdmin ? (
                  <Button
                    color="brand"
                    size="m"
                    className="!rounded-full whitespace-nowrap"
                    onClick={() => setInstallDialogOpen(true)}
                  >
                    + 추가
                  </Button>
                ) : (
                  <Badge color="neutral" variant="filled" size="s">
                    미설치
                  </Badge>
                )}

                <Button
                  variant="plain"
                  size="xs"
                  popoverTarget={headerMenuId}
                  aria-label="플러그인 메뉴"
                  className="!w-8 !h-8 !p-0 text-quiet hover:text-normal shrink-0"
                >
                  <Icon name="menu-dots-vertical" variant="solid" size={15} />
                </Button>

                <Popover
                  id={headerMenuId}
                  label="플러그인 작업"
                  placement="bottom"
                  material="solid"
                  style={{ positionArea: "block-end span-inline-start" }}
                >
                  <div className="min-w-[180px] flex flex-col gap-0.5 py-0.5">
                    {plugin.hasUi && plugin.installed ? (
                      <Link
                        to="/apps/$slug"
                        params={{ slug: plugin.slug }}
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-field text-[13px] text-normal hover:bg-surface-hover transition-colors"
                        onClick={() => hidePopoverById(headerMenuId)}
                      >
                        <Icon name="external-link" size={15} className="text-quiet" />
                        <span>플러그인 열기</span>
                      </Link>
                    ) : null}
                    {plugin.hasUi && plugin.installed ? (
                      <button
                        type="button"
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-field text-[13px] text-normal hover:bg-surface-hover transition-colors text-left cursor-pointer"
                        onClick={() => favoriteMutation.mutate(plugin.favorited)}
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
                    <Link
                      to="/builder/plugins/$slug"
                      params={{ slug: plugin.slug }}
                      search={{ itemType: plugin.itemType, tab: "overview" }}
                      className="flex items-center gap-2.5 px-2.5 py-2 rounded-field text-[13px] text-normal hover:bg-surface-hover transition-colors"
                      onClick={() => hidePopoverById(headerMenuId)}
                    >
                      <Icon name="settings" size={15} className="text-quiet" />
                      <span>빌더 진단 보기</span>
                    </Link>
                    {plugin.adminUrl && isAdmin ? (
                      <Link
                        to="/admin/apps/$slug"
                        params={{ slug: plugin.slug }}
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-field text-[13px] text-normal hover:bg-surface-hover transition-colors"
                        onClick={() => hidePopoverById(headerMenuId)}
                      >
                        <Icon name="shield-lock" size={15} className="text-quiet" />
                        <span>전용 관리 화면</span>
                      </Link>
                    ) : null}
                    <button
                      type="button"
                      className="flex items-center gap-2.5 px-2.5 py-2 rounded-field text-[13px] text-normal hover:bg-surface-hover transition-colors text-left cursor-pointer"
                      onClick={() => {
                        hidePopoverById(headerMenuId);
                        copyInstallPrompt();
                      }}
                    >
                      <Icon name="copy" size={15} className="text-quiet" />
                      <span>설치 안내 복사</span>
                    </button>
                    {plugin.homepageUrl ? (
                      <a
                        href={plugin.homepageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-field text-[13px] text-normal hover:bg-surface-hover transition-colors"
                        onClick={() => hidePopoverById(headerMenuId)}
                      >
                        <Icon name="git-branch" size={15} className="text-quiet" />
                        <span>원본 저장소</span>
                      </a>
                    ) : null}
                    {isAdmin ? (
                      <>
                        <Divider decorative className="my-1" />
                        {plugin.installed ? (
                          <button
                            type="button"
                            className="flex items-center gap-2.5 px-2.5 py-2 rounded-field text-[13px] text-danger hover:bg-surface-hover transition-colors text-left cursor-pointer"
                            onClick={() => uninstallMutation.mutate()}
                          >
                            <Icon name="close" size={15} />
                            <span>설치 해제</span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="flex items-center gap-2.5 px-2.5 py-2 rounded-field text-[13px] text-danger hover:bg-surface-hover transition-colors text-left cursor-pointer"
                          onClick={() => {
                            hidePopoverById(headerMenuId);
                            setDeleteDialogOpen(true);
                          }}
                        >
                          <Icon name="trash" size={15} />
                          <span>플러그인 삭제</span>
                        </button>
                      </>
                    ) : null}
                  </div>
                </Popover>
              </div>
            </header>

            {/* 1줄 인라인 상태 메타 */}
            <div className="flex items-center justify-between gap-4 text-[12px] text-quiet pb-0.5">
              <span className="inline-flex items-center gap-2 min-w-0">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: plugin.connectionSummary.connected
                      ? "var(--hkui-sys-color-success-fill-loud)"
                      : plugin.installStatus === "pending_reapproval"
                        ? "var(--hkui-sys-color-danger-fill-loud)"
                        : plugin.installStatus === "pending_install"
                          ? "var(--hkui-sys-color-warning-fill-loud)"
                          : "var(--hkui-sys-color-neutral-border-normal)",
                  }}
                />
                <span className="truncate">
                  {plugin.connectionSummary.label}
                  {plugin.connectionSummary.detail ? (
                    <>
                      {" · "}
                      <span className="font-mono text-normal">
                        {plugin.connectionSummary.detail}
                      </span>
                    </>
                  ) : null}
                </span>
              </span>
              <span className="tabular-nums shrink-0">
                {contextTokensLabel ? `${contextTokensLabel} · v${plugin.version}` : `v${plugin.version}`}
              </span>
            </div>

            {/* 원본 연결 끊김 경고 */}
            {plugin.sourceDisconnected ? (
              <Callout color="warning" size="s">
                <strong>원본 Git 연결 끊김 경고</strong>
                <p className="m-0 mt-0.5 text-[12.5px]">
                  {plugin.sourceDisconnectedReason ??
                    "원본 저장소에서 플러그인 매니페스트를 찾지 못했어요."}{" "}
                  업무 중단을 막기 위해 기존 연결은 유지하고 있어요.
                </p>
              </Callout>
            ) : null}

            {/* 관리자 승인 / 재승인 게이트 */}
            {isAdmin &&
            (plugin.installStatus === "pending_install" ||
              plugin.installStatus === "pending_reapproval") ? (
              <Callout
                color={plugin.installStatus === "pending_reapproval" ? "danger" : "warning"}
                size="s"
              >
                <div className="flex flex-col gap-2.5">
                  <strong>
                    {plugin.installStatus === "pending_reapproval"
                      ? "보안 재승인이 필요해요"
                      : "최초 설치 승인이 필요해요"}
                  </strong>
                  <p className="m-0 text-[12.5px]">
                    {plugin.pendingManifest?.reasons?.length
                      ? plugin.pendingManifest.reasons.join(" · ")
                      : "Origin, OAuth 스코프, 기기 권한 설정을 확인한 뒤 워크스페이스에 활성화해 주세요."}
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      color="brand"
                      size="s"
                      loading={approveMutation.isPending}
                      onClick={() => approveMutation.mutate()}
                    >
                      {plugin.installStatus === "pending_reapproval"
                        ? "변경 재승인 및 반영"
                        : "설치 · SSO 활성화"}
                    </Button>
                    {plugin.installStatus === "pending_reapproval" ? (
                      <Button
                        variant="outlined"
                        size="s"
                        loading={rejectUpdateMutation.isPending}
                        onClick={() => rejectUpdateMutation.mutate()}
                      >
                        변경 거절
                      </Button>
                    ) : null}
                  </div>
                </div>
              </Callout>
            ) : null}

            {/* 1회성 OAuth 자격증명 표시 */}
            {issuedOAuth ? (
              <div className="flex flex-col gap-2">
                <Callout color="success" size="s">
                  <div className="flex items-center justify-between gap-3">
                    <strong className="text-[13px]">
                      OAuth 2.0 SSO 클라이언트가 발급되었어요
                    </strong>
                    <Button variant="plain" size="xs" onClick={() => setIssuedOAuth(null)}>
                      닫기
                    </Button>
                  </div>
                  <p className="text-[12.5px] m-0 mt-0.5">
                    Client Secret은 지금 1회만 표시됩니다. 서버 환경변수에 안전하게 저장하세요.
                  </p>
                </Callout>
                <CodeSnippet
                  title="발급된 OAuth 자격증명"
                  code={`COWORK_OAUTH_CLIENT_ID=${issuedOAuth.clientId}\nCOWORK_OAUTH_CLIENT_SECRET=${issuedOAuth.clientSecret}`}
                />
              </div>
            ) : null}

            {/* 기능(capability) 기반 동적 언더라인 탭 — 미지원 탭은 완전히 숨김 */}
            <div className="overflow-x-auto -mx-4 px-4 md:mx-0 md:px-0">
              <Tabs
                value={activeTab}
                onValueChange={(value) => switchTab(value as PluginDetailTab)}
                variant="plain"
                size="m"
                label="플러그인 상세 탭"
              >
                <TabsList className="gap-1.5 flex-nowrap min-w-max">
                  {visibleTabs.map((tab) => {
                    const isActive = activeTab === tab.value;
                    return (
                      <TabsTab
                        key={tab.value}
                        value={tab.value}
                        className="whitespace-nowrap inline-flex items-center gap-1.5"
                      >
                        <Icon
                          name={tab.icon}
                          variant={isActive ? "duotone" : "linear"}
                          size={15}
                        />
                        <span>{tab.label}</span>
                        {tab.badgeCount !== undefined ? (
                          <Badge
                            color={isActive ? "brand" : "neutral"}
                            variant="filled"
                            size="xs"
                          >
                            {tab.badgeCount}
                          </Badge>
                        ) : null}
                      </TabsTab>
                    );
                  })}
                </TabsList>
              </Tabs>
            </div>

            {/* 탭 1: 개요 */}
            {activeTab === "overview" ? (
              <div className="flex flex-col gap-6 pt-1">
                {/* 빠른 실행 바 (화면 제공 플러그인) */}
                {capabilityFlags?.hasUi && plugin.installed ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      color="brand"
                      size="m"
                      start={<Icon name="external-link" size={14} />}
                      render={<Link to="/apps/$slug" params={{ slug: plugin.slug }} />}
                    >
                      플러그인 열기
                    </Button>
                    <Button
                      variant="outlined"
                      size="m"
                      loading={favoriteMutation.isPending}
                      start={
                        <Icon
                          name="star"
                          variant={plugin.favorited ? "solid" : "linear"}
                          size={14}
                        />
                      }
                      onClick={() => favoriteMutation.mutate(plugin.favorited)}
                    >
                      {plugin.favorited ? "즐겨찾기됨" : "즐겨찾기"}
                    </Button>
                  </div>
                ) : null}

                {/* 활성 구성 요소 바로가기 요약 */}
                {(capabilityFlags?.hasSkill ||
                  capabilityFlags?.hasMcp ||
                  (capabilityFlags?.agentConnectable &&
                    connectedAgentsList.filter((a) => a.enabled).length > 0)) ? (
                  <section aria-label="구성 요소 요약" className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70">
                    {capabilityFlags?.hasSkill ? (
                      <div className="py-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-8 h-8 rounded-[9px] bg-surface-lowered text-normal inline-flex items-center justify-center shrink-0">
                            <Icon name="document" variant="duotone" size={16} />
                          </span>
                          <div className="min-w-0">
                            <p className="text-[13.5px] font-medium text-normal m-0 truncate tabular-nums">
                              포함된 스킬 · {capabilityFlags.skillCount}개
                            </p>
                            <p className="text-[12px] text-quiet m-0 truncate">
                              {pluginSkills.length > 0
                                ? pluginSkills
                                    .slice(0, 3)
                                    .map((s) => s.title)
                                    .join(", ") +
                                  (pluginSkills.length > 3 ? ` 외 ${pluginSkills.length - 3}개` : "")
                                : pluginFiles.length > 0
                                  ? `참조 파일 ${pluginFiles.length}개 포함`
                                  : "에이전트 절차 지침"}
                            </p>
                          </div>
                        </div>
                        <Button
                          variant="plain"
                          size="s"
                          className="shrink-0"
                          onClick={() => switchTab("skill")}
                        >
                          보기
                        </Button>
                      </div>
                    ) : null}

                    {capabilityFlags?.hasMcp ? (
                      <div className="py-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-8 h-8 rounded-[9px] bg-surface-lowered text-normal inline-flex items-center justify-center shrink-0">
                            <Icon name="plug" variant="duotone" size={16} />
                          </span>
                          <div className="min-w-0">
                            <p className="text-[13.5px] font-medium text-normal m-0 truncate tabular-nums">
                              MCP 도구 서버
                              {capabilityFlags.mcpServerCount > 0
                                ? ` · ${capabilityFlags.mcpServerCount}개`
                                : ""}
                              {capabilityFlags.mcpToolCount > 0
                                ? ` (도구 ${capabilityFlags.mcpToolCount}개)`
                                : ""}
                            </p>
                            <p className="text-[12px] font-mono text-quiet m-0 truncate">
                              {pluginMcpServers[0]?.mcpUrl ??
                                plugin.mcpUrl ??
                                plugin.connectionSummary.detail ??
                                "연결 설정 확인"}
                            </p>
                          </div>
                        </div>
                        <Button
                          variant="plain"
                          size="s"
                          className="shrink-0"
                          onClick={() => switchTab("mcp")}
                        >
                          보기
                        </Button>
                      </div>
                    ) : null}

                    {capabilityFlags?.agentConnectable &&
                    connectedAgentsList.filter((a) => a.enabled).length > 0 ? (
                      <div className="py-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="flex items-center -space-x-1.5 shrink-0">
                            {connectedAgentsList
                              .filter((a) => a.enabled)
                              .slice(0, 3)
                              .map((agent) => (
                                <BotAvatar
                                  key={agent.agentId}
                                  shape={agent.avatarShape}
                                  color={agent.avatarColor}
                                  avatarStyle={agent.avatarStyle}
                                  avatarUrl={agent.avatarUrl}
                                  dominantColor={agent.avatarDominantColor}
                                  name={agent.name}
                                  size="xs"
                                  className="!w-7 !h-7 !rounded-[8px]"
                                />
                              ))}
                          </div>
                          <div className="min-w-0">
                            <p className="text-[13.5px] font-medium text-normal m-0 truncate">
                              연결된 에이전트 {connectedAgentsList.filter((a) => a.enabled).length}명
                            </p>
                            <p className="text-[12px] text-quiet m-0 truncate">
                              {connectedAgentsList
                                .filter((a) => a.enabled)
                                .map((a) => a.name)
                                .join(", ")}
                            </p>
                          </div>
                        </div>
                        <Button
                          variant="plain"
                          size="s"
                          className="shrink-0"
                          onClick={() => switchTab("agents")}
                        >
                          관리
                        </Button>
                      </div>
                    ) : null}
                  </section>
                ) : null}

                {capabilityFlags?.hasSkill ? (
                  <Callout color="info" size="s">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-[12.5px] leading-[18px] break-keep">
                        {primaryAgent && primaryAgentEval ? (
                          <>
                            <strong>
                              웹 에이전트(
                              {primaryAgent.handle?.startsWith("@")
                                ? primaryAgent.handle
                                : `@${primaryAgent.handle ?? primaryAgent.name}`}
                              ) 기준
                            </strong>{" "}
                            즉시 활성{" "}
                            <strong className="tabular-nums">
                              {primaryAgentEval.eligibleSkillCount} /{" "}
                              {primaryAgentEval.totalSkillCount}
                            </strong>
                            {primaryAgentEval.ineligibleSkills.length > 0 ? (
                              <>
                                {" · "}나머지 {primaryAgentEval.ineligibleSkills.length}개는 추가
                                도구(
                                <span className="font-mono">
                                  {primaryAgentEval.missingUnion.join(", ")}
                                </span>
                                ) 필요
                              </>
                            ) : null}
                          </>
                        ) : (
                          <>
                            스킬 {skillRequiresSummary.total}개 포함 (
                            <span className="font-mono">requires: none</span>{" "}
                            {skillRequiresSummary.noneCount} · 도구 필요{" "}
                            {skillRequiresSummary.toolCount})
                          </>
                        )}
                      </span>
                      {resolvedAgentConnectable ? (
                        <Button
                          variant="outlined"
                          size="xs"
                          className="shrink-0"
                          onClick={() => switchTab("agents")}
                        >
                          에이전트 연결 보기
                        </Button>
                      ) : null}
                    </div>
                  </Callout>
                ) : null}

                {capabilityFlags && !capabilityFlags.hasSkill && !capabilityFlags.hasMcp ? (
                  <Callout color="neutral" size="s">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="m-0 text-[12.5px] break-keep">
                        등록된 스킬이나 MCP가 아직 없어요. 구성 요소에서 추가하면 에이전트에도
                        연결할 수 있어요.
                      </p>
                      <Button
                        variant="outlined"
                        size="xs"
                        className="shrink-0"
                        render={
                          <Link
                            to="/builder/plugins/$slug"
                            params={{ slug: plugin.slug }}
                            search={{ itemType: plugin.itemType, tab: "detected" }}
                          />
                        }
                      >
                        구성 요소 열기
                      </Button>
                    </div>
                  </Callout>
                ) : null}

                {/* 핵심 메타 (오픈 2열 키-값 행) */}
                <section className="flex flex-col gap-2">
                  <h2 className="text-[13px] font-semibold text-normal m-0">정보</h2>
                  <dl className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 m-0">
                    <div className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                      <dt className="text-quiet">유형</dt>
                      <dd className="m-0 text-normal font-medium">
                        {PLUGIN_ITEM_TYPE_LABELS[plugin.itemType]}
                      </dd>
                    </div>
                    {skillRequiresSummary.total > 0 ? (
                      <div className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                        <dt className="text-quiet">포함 스킬</dt>
                        <dd className="m-0 text-normal tabular-nums">
                          {skillRequiresSummary.total}개 (
                          <span className="font-mono text-[12px]">requires: none</span>{" "}
                          {skillRequiresSummary.noneCount} · 도구 필요{" "}
                          {skillRequiresSummary.toolCount})
                        </dd>
                      </div>
                    ) : null}
                    <div className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                      <dt className="text-quiet">버전 · 출처</dt>
                      <dd className="m-0 text-normal">
                        <span className="font-mono">v{plugin.version}</span> ·{" "}
                        {PLUGIN_SOURCE_LABELS[plugin.sourceOrigin]}
                      </dd>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                      <dt className="text-quiet">기능</dt>
                      <dd className="m-0 flex flex-wrap justify-end gap-1.5">
                        {plugin.capabilities.length > 0 ? (
                          plugin.capabilities.map((cap) => (
                            <Badge key={cap} color="neutral" variant="filled" size="xs">
                              {PLUGIN_CAPABILITY_LABELS[cap]}
                            </Badge>
                          ))
                        ) : (
                          <span className="text-quiet">-</span>
                        )}
                      </dd>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                      <dt className="text-quiet">공개 범위</dt>
                      <dd className="m-0">
                        <VisibilityBadge visibility={plugin.visibility} />
                      </dd>
                    </div>
                    {plugin.launchUrl ? (
                      <div className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                        <dt className="text-quiet shrink-0">실행 주소</dt>
                        <dd className="m-0 font-mono text-[12px] text-normal truncate">
                          {plugin.launchUrl}
                        </dd>
                      </div>
                    ) : null}
                    {plugin.mcpUrl ? (
                      <div className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                        <dt className="text-quiet shrink-0">MCP 주소</dt>
                        <dd className="m-0 font-mono text-[12px] text-normal truncate">
                          {plugin.mcpUrl}
                        </dd>
                      </div>
                    ) : null}
                    {plugin.adminUrl ? (
                      <div className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                        <dt className="text-quiet shrink-0">관리 주소</dt>
                        <dd className="m-0 font-mono text-[12px] text-normal truncate">
                          {plugin.adminUrl}
                        </dd>
                      </div>
                    ) : null}
                    {plugin.sourcePath ? (
                      <div className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                        <dt className="text-quiet shrink-0">원본 경로</dt>
                        <dd className="m-0 font-mono text-[12px] text-normal truncate">
                          {plugin.sourcePath}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                </section>

                {/* 연결된 지식 항목 */}
                {pluginRefs.length > 0 ? (
                  <section className="flex flex-col gap-2">
                    <h2 className="text-[13px] font-semibold text-normal m-0">연결된 지식 항목</h2>
                    <div className="flex flex-wrap gap-1.5">
                      {pluginRefs.map((ref) => (
                        <Link
                          key={`${ref.targetEntityKey}-${ref.refField}`}
                          to="/ontology/$entityKey"
                          params={{ entityKey: ref.targetEntityKey }}
                          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-surface-lowered hover:bg-surface-hover text-[12px] font-mono text-normal transition-colors"
                        >
                          <Icon name="layers" variant="duotone" size={12} />
                          <span>{ref.targetEntityKey}</span>
                        </Link>
                      ))}
                    </div>
                  </section>
                ) : null}

                {/* 로컬 에이전트 설치 안내 복사 */}
                <CodeSnippet
                  title="로컬 코딩 에이전트에서 설치"
                  description="Cowork MCP가 연결된 에이전트에 아래 문장을 붙여 넣어 주세요."
                  code={`Cowork 플러그인에서 '${plugin.canonicalKey}' 항목을 이 프로젝트에 설치해 줘`}
                />
              </div>
            ) : null}

            {/* 탭 2: 계정 (OAuth / 계정 연동 지원 시에만 노출) */}
            {activeTab === "account" ? (
              <div className="flex flex-col gap-5 pt-1">
                <section className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-[13px] font-semibold text-normal m-0">인증 및 연결 상태</h2>
                    <Badge
                      color={connectionStatus?.connected ? "success" : "neutral"}
                      variant="filled"
                      size="s"
                    >
                      {connectionStatus?.connected ? "연결됨" : "설정 필요"}
                    </Badge>
                  </div>
                  <dl className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 m-0">
                    <div className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                      <dt className="text-quiet">인증 방식</dt>
                      <dd className="m-0 text-normal font-medium">
                        {plugin.accountSummary?.authMode === "oauth" || plugin.authMode === "oauth"
                          ? "OAuth 2.0 PKCE SSO"
                          : "무인증"}
                      </dd>
                    </div>
                    <div className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                      <dt className="text-quiet">상태 요약</dt>
                      <dd className="m-0 text-normal text-right">
                        {connectionStatus?.label ?? "-"}
                        {connectionStatus?.detail ? (
                          <span className="text-quiet font-mono text-[12px]">
                            {" · "}
                            {connectionStatus.detail}
                          </span>
                        ) : null}
                      </dd>
                    </div>
                    {plugin.accountSummary?.oauthClientId || plugin.oauthClientId ? (
                      <div className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                        <dt className="text-quiet shrink-0">OAuth Client ID</dt>
                        <dd className="m-0 flex items-center gap-2 min-w-0">
                          <span className="font-mono text-[12px] text-normal truncate">
                            {plugin.accountSummary?.oauthClientId ?? plugin.oauthClientId}
                          </span>
                          <Button
                            variant="plain"
                            size="xs"
                            aria-label="Client ID 복사"
                            onClick={() =>
                              void copyText(
                                (plugin.accountSummary?.oauthClientId ?? plugin.oauthClientId)!,
                                "OAuth Client ID를 복사했어요.",
                              )
                            }
                          >
                            <Icon name="copy" size={14} />
                          </Button>
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                </section>

                {plugin.requestedScopes.length > 0 ? (
                  <section className="flex flex-col gap-2">
                    <h2 className="text-[13px] font-semibold text-normal m-0">
                      연결 시 요청하는 계정 정보
                    </h2>
                    <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70">
                      {plugin.requestedScopes.map((scope) => {
                        const meta = OAUTH_SCOPE_MAP[scope];
                        return (
                          <div key={scope} className="py-2.5 flex items-start gap-3">
                            <span className="w-7 h-7 rounded-[8px] bg-surface-lowered text-quiet inline-flex items-center justify-center shrink-0 mt-0.5">
                              <Icon name={meta?.icon ?? "shield"} size={14} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center flex-wrap gap-1.5">
                                <span className="text-[13px] font-medium text-normal">
                                  {meta?.label ?? scope}
                                </span>
                                <span className="font-mono text-[11px] text-quiet">{scope}</span>
                              </div>
                              {meta?.description ? (
                                <p className="text-[12px] text-quiet m-0 mt-0.5">
                                  {meta.description}
                                </p>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ) : null}

                {plugin.allowedOrigins.length > 0 ? (
                  <section className="flex flex-col gap-2">
                    <h2 className="text-[13px] font-semibold text-normal m-0">허용 Origin</h2>
                    <div className="flex flex-col gap-1">
                      {plugin.allowedOrigins.map((origin) => (
                        <div
                          key={origin}
                          className="px-3 py-2 rounded-field bg-surface-lowered font-mono text-[12px] text-normal truncate"
                        >
                          {origin}
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}

                {isAdmin ? (
                  <div className="pt-1 flex justify-end">
                    <Button
                      variant="outlined"
                      size="s"
                      render={
                        <Link
                          to="/builder/plugins/$slug"
                          params={{ slug: plugin.slug }}
                          search={{ itemType: plugin.itemType, tab: "overview" }}
                        />
                      }
                    >
                      인증 설정 편집
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* 탭 3: 스킬 (단일 패키지 내 0..N 스킬 폴더 인라인 탐색) */}
            {activeTab === "skill" ? (
              <div className="pt-1">
                <PluginSkillsExplorer
                  pluginSlug={plugin.slug}
                  pluginTitle={plugin.title}
                  itemType={plugin.itemType}
                  skills={pluginSkills}
                  fallbackContentBody={plugin.contentBody}
                  fallbackFiles={pluginFiles}
                  sampleWebAgent={
                    primaryAgent
                      ? {
                          handle: primaryAgent.handle ?? primaryAgent.name,
                          capabilities: primaryAgent.agentCapabilities,
                        }
                      : null
                  }
                  selectedSkillSlug={skillParam}
                  currentDir={dirParam}
                  activeFilePath={pathParam}
                  onNavigate={(next) => {
                    void navigate({
                      to: "/plugins/$slug",
                      params: { slug },
                      search: {
                        tab: "skill",
                        itemType,
                        skill: next.skill,
                        dir: next.dir,
                        path: next.path,
                      },
                    });
                  }}
                />
              </div>
            ) : null}

            {/* 탭 4: MCP (소속 원격 MCP 서버 · 도구 캐시 새로고침) */}
            {activeTab === "mcp" ? (
              <div className="flex flex-col gap-5 pt-1">
                <section className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <h2 className="text-[13px] font-semibold text-normal m-0">
                      MCP 도구 서버
                      {pluginMcpServers.length > 0 ? ` (${pluginMcpServers.length})` : ""}
                    </h2>
                    <div className="flex items-center gap-2">
                      <Badge
                        color={plugin.connectionSummary.connected ? "success" : "neutral"}
                        variant="filled"
                        size="s"
                      >
                        {plugin.connectionSummary.connected ? "연결 가능" : "연결 확인 필요"}
                      </Badge>
                      <Button
                        variant="outlined"
                        size="xs"
                        loading={refreshMcpMutation.isPending}
                        start={<Icon name="refresh" size={13} />}
                        onClick={() => refreshMcpMutation.mutate()}
                      >
                        도구 새로고침
                      </Button>
                    </div>
                  </div>

                  {pluginMcpServers.length > 0 ? (
                    <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
                      {pluginMcpServers.map((server) => {
                        const isExpanded = expandedMcpServerKey === server.serverKey;
                        return (
                          <div
                            key={server.serverKey}
                            className="py-4 flex flex-col gap-2.5 min-w-0"
                          >
                            <div className="flex items-start justify-between gap-3 flex-wrap">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-[13.5px] font-semibold text-normal">
                                    {server.title}
                                  </span>
                                  <Badge color="neutral" variant="filled" size="xs" shape="rounded" className="font-mono">
                                    {server.serverKey} · {server.transport.toUpperCase()}
                                  </Badge>
                                </div>
                                <p className="text-[12px] font-mono text-quiet truncate m-0 mt-0.5">
                                  {server.mcpUrl}
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                                <Badge color="neutral" variant="filled" size="xs" shape="rounded">
                                  도구 {server.cachedToolCount}개
                                </Badge>
                                {server.cachedToolsTokenEstimate > 0 ? (
                                  <Badge color="neutral" variant="outlined" size="xs" shape="rounded" className="font-mono">
                                    ~{server.cachedToolsTokenEstimate.toLocaleString("en-US")} 토큰
                                  </Badge>
                                ) : null}
                                <Button
                                  variant="plain"
                                  size="xs"
                                  aria-label={`${server.title} 주소 복사`}
                                  onClick={() =>
                                    void copyText(server.mcpUrl, "MCP 주소를 복사했어요.")
                                  }
                                >
                                  <Icon name="copy" size={14} />
                                </Button>
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 text-[11.5px] text-quiet">
                              <span>
                                {server.toolsSyncedAt
                                  ? `마지막 동기화 · ${formatRelativeDate(server.toolsSyncedAt)}`
                                  : "아직 도구 캐시가 동기화되지 않았어요."}
                              </span>
                              {server.cachedTools.length > 0 ? (
                                <Button
                                  variant="plain"
                                  size="xs"
                                  className="!px-1.5 text-quiet hover:text-normal"
                                  aria-expanded={isExpanded}
                                  onClick={() =>
                                    setExpandedMcpServerKey(isExpanded ? null : server.serverKey)
                                  }
                                >
                                  {isExpanded
                                    ? "도구 목록 접기"
                                    : `도구 목록 ${server.cachedTools.length}개 보기`}
                                </Button>
                              ) : null}
                            </div>

                            {isExpanded && server.cachedTools.length > 0 ? (
                              <div className="border-t border-surface pt-2.5 flex flex-col divide-y divide-surface/70">
                                {server.cachedTools.map((tool) => (
                                  <div
                                    key={tool.name}
                                    className="py-1.5 flex items-start justify-between gap-3 text-[12px]"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <span className="font-mono text-normal font-medium">
                                        {tool.name}
                                      </span>
                                      {tool.description ? (
                                        <p className="m-0 text-quiet truncate">{tool.description}</p>
                                      ) : null}
                                    </div>
                                    <span className="font-mono text-quiet tabular-nums shrink-0">
                                      ~{tool.tokenEstimate}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <dl className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 m-0">
                      <div className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                        <dt className="text-quiet shrink-0">엔드포인트</dt>
                        <dd className="m-0 flex items-center gap-2 min-w-0">
                          <span className="font-mono text-[12px] text-normal truncate">
                            {plugin.mcpUrl ?? "-"}
                          </span>
                          {plugin.mcpUrl ? (
                            <Button
                              variant="plain"
                              size="xs"
                              aria-label="MCP 주소 복사"
                              onClick={() => void copyText(plugin.mcpUrl!, "MCP 주소를 복사했어요.")}
                            >
                              <Icon name="copy" size={14} />
                            </Button>
                          ) : null}
                        </dd>
                      </div>
                      <div className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                        <dt className="text-quiet">연결 상태</dt>
                        <dd className="m-0 text-normal">{plugin.connectionSummary.label}</dd>
                      </div>
                      <div className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                        <dt className="text-quiet">식별 키</dt>
                        <dd className="m-0 font-mono text-[12px] text-normal">
                          {plugin.canonicalKey}
                        </dd>
                      </div>
                    </dl>
                  )}
                </section>

                <CodeSnippet
                  title="로컬 코딩 에이전트에서 연결"
                  description="Cowork MCP가 연결된 에이전트에 아래 문장을 붙여 넣어 주세요."
                  code={`Cowork 플러그인에서 '${plugin.canonicalKey}' 항목을 이 프로젝트에 설치해 줘`}
                />

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <p className="text-[12.5px] text-quiet m-0">
                    에이전트별 연결 · 권한은{" "}
                    <button
                      type="button"
                      className="text-normal font-medium underline underline-offset-2 cursor-pointer"
                      onClick={() => switchTab("agents")}
                    >
                      연결된 에이전트
                    </button>{" "}
                    탭에서 관리할 수 있어요.
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outlined"
                      size="s"
                      render={<Link to="/builder/tester" />}
                    >
                      연결 테스터
                    </Button>
                    {isAdmin ? (
                      <Button
                        variant="filled"
                        size="s"
                        render={
                          <Link
                            to="/builder/plugins/$slug"
                            params={{ slug: plugin.slug }}
                            search={{ itemType: plugin.itemType, tab: "detected" }}
                          />
                        }
                      >
                        MCP 편집
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}

            {/* 탭 5: 연결된 에이전트 (항상 독립 탭) */}
            {activeTab === "agents" ? (
              <div className="flex flex-col gap-4 pt-1">
                {agentsQuery.isLoading ? (
                  <div className="py-12 flex items-center justify-center">
                    <Spinner label="에이전트 연결 목록 불러오는 중" />
                  </div>
                ) : agentsQuery.isError ? (
                  <CoworkEmptyState
                    kind="error"
                    title="에이전트 연결 목록을 불러오지 못했어요"
                    description="잠시 후 다시 시도해 주세요."
                  />
                ) : !agentsQuery.data || agentsQuery.data.agents.length === 0 ? (
                  <CoworkEmptyState
                    kind="empty"
                    title="워크스페이스 에이전트가 아직 없어요"
                    description="관리자 설정에서 에이전트를 만든 뒤 이곳에서 플러그인을 연결할 수 있어요."
                    actions={
                      canManageAgents ? (
                        <Button variant="outlined" size="s" render={<Link to="/admin/agents" />}>
                          에이전트 관리
                        </Button>
                      ) : null
                    }
                  />
                ) : (
                  <>
                    <PluginAgentEligibilityList
                      agents={agentsQuery.data.agents}
                      skills={pluginSkills}
                      hasMcp={Boolean(capabilityFlags?.hasMcp)}
                      mcpToolCount={capabilityFlags?.mcpToolCount ?? 0}
                      canManage={agentsQuery.data.canManage}
                      agentConnectable={resolvedAgentConnectable}
                      onUpdateBinding={(vars) => bindingMutation.mutate(vars)}
                    />

                    <p className="text-[12px] text-quiet pt-1 m-0">
                      플러그인은 자유롭게 연결하고, 에이전트가 충족하는 스킬만 자동 활성화돼요.
                      쓰기 작업은 기본적으로 대화방 승인 카드를 거쳐 실행돼요.
                    </p>
                  </>
                )}
              </div>
            ) : null}

            {/* 탭 6: 권한 (요청 스코프 · 허용 역할 존재 시에만 노출) */}
            {activeTab === "permissions" ? (
              <div className="flex flex-col gap-5 pt-1">
                <section className="flex flex-col gap-2">
                  <h2 className="text-[13px] font-semibold text-normal m-0">접근 범위</h2>
                  <dl className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 m-0">
                    <div className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                      <dt className="text-quiet">공개 범위</dt>
                      <dd className="m-0">
                        <VisibilityBadge visibility={plugin.visibility} />
                      </dd>
                    </div>
                    {plugin.allowedRoleIds.length > 0 ? (
                      <div className="py-2.5 flex items-start justify-between gap-4 text-[13px]">
                        <dt className="text-quiet shrink-0">허용 역할</dt>
                        <dd className="m-0 flex flex-wrap justify-end gap-1.5">
                          {plugin.allowedRoleIds.map((roleId) => (
                            <Badge key={roleId} color="neutral" variant="filled" size="xs">
                              {roleNameMap.get(roleId) ?? roleId}
                            </Badge>
                          ))}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                </section>

                {plugin.requestedScopes.length > 0 ? (
                  <section className="flex flex-col gap-2">
                    <h2 className="text-[13px] font-semibold text-normal m-0">
                      요청 스코프 ({plugin.requestedScopes.length})
                    </h2>
                    <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70">
                      {plugin.requestedScopes.map((scope) => {
                        const meta = OAUTH_SCOPE_MAP[scope];
                        return (
                          <div key={scope} className="py-2.5 flex items-start gap-3">
                            <span className="w-7 h-7 rounded-[8px] bg-surface-lowered text-quiet inline-flex items-center justify-center shrink-0 mt-0.5">
                              <Icon name={meta?.icon ?? "shield-lock"} size={14} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center flex-wrap gap-1.5">
                                <span className="text-[13px] font-medium text-normal">
                                  {meta?.label ?? scope}
                                </span>
                                <span className="font-mono text-[11px] text-quiet">{scope}</span>
                              </div>
                              {meta?.description ? (
                                <p className="text-[12px] text-quiet m-0 mt-0.5">
                                  {meta.description}
                                </p>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ) : null}

                {grantedBrowserPermissions.length > 0 ? (
                  <section className="flex flex-col gap-2">
                    <h2 className="text-[13px] font-semibold text-normal m-0">
                      기기 권한 ({grantedBrowserPermissions.length})
                    </h2>
                    <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70">
                      {grantedBrowserPermissions.map((item) => (
                        <div key={item.permission} className="py-2.5 flex items-start gap-3">
                          <span className="w-7 h-7 rounded-[8px] bg-surface-lowered text-quiet inline-flex items-center justify-center shrink-0 mt-0.5">
                            <Icon name={item.icon} size={14} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <span className="text-[13px] font-medium text-normal">
                              {item.label}
                            </span>
                            <p className="text-[12px] text-quiet m-0 mt-0.5">
                              {item.description}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}

                <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
                  <p className="text-[12px] text-quiet m-0">
                    권한 및 공개 범위는 워크스페이스 관리자만 변경할 수 있어요.
                  </p>
                  {isAdmin ? (
                    <Button
                      variant="outlined"
                      size="s"
                      render={
                        <Link
                          to="/builder/plugins/$slug"
                          params={{ slug: plugin.slug }}
                          search={{ itemType: plugin.itemType, tab: "overview" }}
                        />
                      }
                    >
                      권한 설정 편집
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* 하단 푸터: 에이전틱 빌더 (ProfileCard 연동) */}
            <Divider decorative className="mt-2" />
            <footer
              aria-label="에이전틱 빌더 정보"
              className="flex items-center justify-between gap-4 py-1 flex-wrap"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-[12px] font-medium text-quiet shrink-0">
                  에이전틱 빌더
                </span>
                {creatorProfile && plugin.creator ? (
                  <ProfileCard
                    profile={creatorProfile}
                    placement="top"
                    triggerLabel={`${plugin.creator.displayName} 프로필 보기`}
                    triggerClassName="inline-flex items-center gap-2 rounded-full pr-2.5 pl-1 py-1 hover:bg-surface-lowered transition-colors cursor-pointer"
                    onMessage={
                      plugin.creator.userId !== user.id
                        ? () => openDmMutation.mutate(plugin.creator!.userId)
                        : undefined
                    }
                    messageLoading={openDmMutation.isPending}
                    profileHref={
                      canReadDirectory ? `/admin/members/${plugin.creator.userId}` : undefined
                    }
                  >
                    <UserAvatar
                      seed={plugin.creator.userId}
                      member={plugin.creator.avatarMember}
                      avatarStyle={plugin.creator.avatarStyle}
                      bgColor={plugin.creator.avatarBgColor}
                      avatarUrl={plugin.creator.avatarUrl}
                      dominantColor={plugin.creator.avatarDominantColor}
                      name={plugin.creator.displayName}
                      size={24}
                    />
                    <span className="text-[13px] font-medium text-normal truncate">
                      {plugin.creator.displayName}
                    </span>
                    {creatorProfile.handle ? (
                      <span className="text-[12px] font-mono text-quiet hidden sm:inline truncate">
                        {creatorProfile.handle.startsWith("@")
                          ? creatorProfile.handle
                          : `@${creatorProfile.handle}`}
                      </span>
                    ) : null}
                  </ProfileCard>
                ) : (
                  <span className="inline-flex items-center gap-2 text-[13px] text-normal font-medium">
                    <span className="w-6 h-6 rounded-full bg-surface-lowered inline-flex items-center justify-center text-quiet shrink-0">
                      <Icon name="sparkles" variant="duotone" size={13} />
                    </span>
                    <span>
                      {plugin.sourceOrigin === "official"
                        ? "Haekii 공식"
                        : plugin.sourceOrigin === "external"
                          ? "외부 피드"
                          : "워크스페이스 빌더"}
                    </span>
                  </span>
                )}
              </div>

              <Button
                variant="plain"
                size="xs"
                render={
                  <Link
                    to="/builder/plugins/$slug"
                    params={{ slug: plugin.slug }}
                    search={{ itemType: plugin.itemType, tab: "detected" }}
                  />
                }
              >
                빌더에서 보기
              </Button>
            </footer>
          </>
        )}
      </div>

      {isAdmin && plugin ? (
        <>
          <InstallPluginDialog
            open={installDialogOpen}
            plugin={plugin}
            onClose={() => setInstallDialogOpen(false)}
            onInstalled={handleInstalled}
          />
          <DestructiveConfirmDialog
            open={deleteDialogOpen}
            title={`'${plugin.title}' 플러그인을 삭제할까요?`}
            description="목록에서 제거되며, 원본 Git 저장소에 파일이 남아 있으면 다음 동기화 때 다시 감지될 수 있어요."
            confirmWord="삭제"
            confirmLabel="플러그인 삭제"
            busy={deleteMutation.isPending}
            onConfirm={() => deleteMutation.mutate()}
            onClose={() => setDeleteDialogOpen(false)}
          />
        </>
      ) : null}
    </div>
  );
}
