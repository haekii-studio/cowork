import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Checkbox,
  Field,
  Select,
  Spinner,
  Switch,
  Table,
  Tabs,
  TabsList,
  TabsTab,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import {
  BuilderMobileHeader,
  BuilderSkillSection,
  extractMcpEnvKeysFromSpec,
  extractMcpTransportFromSpec,
  extractMcpUrlFromSpec,
  getBuilderPluginStatus,
} from "@/features/builder";
import {
  PLUGIN_CAPABILITY_LABELS,
  PLUGIN_ITEM_TYPE_LABELS,
  PluginAgentEligibilityList,
  PluginIconTile,
  SkillRequiresBadges,
} from "@/features/plugins";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type {
  AppAuthMode,
  AppBrowserPermission,
  AppCapability,
  CatalogItemDetail,
  CatalogItemType,
  CatalogVisibility,
  OAuthScope,
  PluginAgentBindingsView,
  PluginDetailView,
  PluginPermissionMode,
} from "@/shared/api/types";
import { APP_BROWSER_PERMISSION_LIST } from "@/shared/lib/app-browser-permissions";
import { OAUTH_SCOPE_LIST } from "@/shared/lib/oauth-scopes";
import { hasPermission } from "@/shared/lib/permissions";
import { CodeSnippet } from "@/shared/ui/code-snippet";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { DestructiveConfirmDialog } from "@/shared/ui/destructive-confirm-dialog";
import { Icon } from "@/shared/ui/icon";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";

type BuilderPluginTab = "basic" | "components" | "auth" | "agents" | "deploy";

const APP_OAUTH_SCOPES: ReadonlySet<OAuthScope> = new Set<OAuthScope>([
  "identity:read",
  "org:read",
  "notifications:write",
  "calendar:write",
  "files:read",
  "files:write",
  "ontology:read",
]);

const APP_SELECTABLE_SCOPES = OAUTH_SCOPE_LIST.filter((item) =>
  APP_OAUTH_SCOPES.has(item.scope),
);

const VALID_ITEM_TYPES = new Set<CatalogItemType>(["app", "skill", "mcp", "guide", "bundle"]);
const VALID_TABS = new Set<BuilderPluginTab>(["basic", "components", "auth", "agents", "deploy"]);

function parseItemType(value: unknown): CatalogItemType | undefined {
  return typeof value === "string" && VALID_ITEM_TYPES.has(value as CatalogItemType)
    ? (value as CatalogItemType)
    : undefined;
}

function parseTab(value: unknown): BuilderPluginTab | undefined {
  return typeof value === "string" && VALID_TABS.has(value as BuilderPluginTab)
    ? (value as BuilderPluginTab)
    : undefined;
}

interface BuilderPluginDraft {
  title: string;
  description: string;
  version: string;
  homepageUrl: string;
  tagsText: string;
  visibility: CatalogVisibility;
  // App fields
  launchUrl: string;
  adminUrl: string;
  mcpUrl: string;
  toolsEnabled: boolean;
  screenEnabled: boolean;
  skillEnabled: boolean;
  a2uiEnabled: boolean;
  authMode: AppAuthMode;
  allowedOriginsText: string;
  requestedScopes: OAuthScope[];
  browserPermissions: AppBrowserPermission[];
  allowedRoleIds: string[];
  // MCP catalog fields
  mcpTransport: "http" | "sse";
  mcpEndpointUrl: string;
  mcpEnvKeysText: string;
  // Skill/Guide fields (unified app SKILL.md 포함)
  contentBody: string;
}

function buildInitialDraft(
  plugin: PluginDetailView,
  catalogItem?: CatalogItemDetail | null,
): BuilderPluginDraft {
  const spec = catalogItem?.spec ?? {};
  const mcpEndpointUrl = extractMcpUrlFromSpec(spec) || plugin.mcpUrl || "";
  return {
    title: plugin.title,
    description: plugin.description,
    version: plugin.version,
    homepageUrl: plugin.homepageUrl ?? "",
    tagsText: plugin.tags.join(", "),
    visibility: plugin.visibility,
    launchUrl: plugin.launchUrl ?? "",
    adminUrl: plugin.adminUrl ?? "",
    mcpUrl: plugin.mcpUrl ?? "",
    toolsEnabled:
      plugin.itemType === "app"
        ? Boolean(plugin.mcpUrl?.trim() || plugin.capabilities.includes("mcp") || plugin.hasMcp)
        : plugin.itemType === "mcp"
          ? Boolean(mcpEndpointUrl.trim())
          : false,
    screenEnabled:
      plugin.itemType === "app"
        ? Boolean(plugin.capabilities.includes("ui") || plugin.hasUi)
        : false,
    skillEnabled:
      plugin.itemType === "app"
        ? Boolean(
            plugin.capabilities.includes("skill") ||
              plugin.hasSkill ||
              plugin.contentBody?.trim() ||
              plugin.files.length > 0,
          )
        : plugin.itemType === "skill" || plugin.itemType === "guide",
    a2uiEnabled:
      plugin.itemType === "app" ? plugin.capabilities.includes("a2ui") : false,
    authMode: plugin.authMode ?? "none",
    allowedOriginsText: plugin.allowedOrigins.join("\n"),
    requestedScopes: [...plugin.requestedScopes],
    browserPermissions: [...plugin.browserPermissions],
    allowedRoleIds: [...plugin.allowedRoleIds],
    mcpTransport: extractMcpTransportFromSpec(spec),
    mcpEndpointUrl,
    mcpEnvKeysText: extractMcpEnvKeysFromSpec(spec).join(", "),
    contentBody: catalogItem?.contentBody ?? plugin.contentBody ?? "",
  };
}

function serializeDraft(d: BuilderPluginDraft): string {
  return JSON.stringify({
    ...d,
    requestedScopes: [...d.requestedScopes].sort(),
    browserPermissions: [...d.browserPermissions].sort(),
    allowedRoleIds: [...d.allowedRoleIds].sort(),
  });
}

export const Route = createFileRoute("/_app/builder/plugins/$slug")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { tab?: BuilderPluginTab; itemType?: CatalogItemType } => ({
    tab: parseTab(search.tab),
    itemType: parseItemType(search.itemType),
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
  component: BuilderPluginDetailRoute,
});

function BuilderPluginDetailRoute() {
  const { slug } = Route.useParams();
  const { tab, itemType } = Route.useSearch();
  return (
    <BuilderPluginDetailContent
      key={`${slug}:${itemType ?? "auto"}`}
      slug={slug}
      activeTab={tab ?? "components"}
      itemType={itemType}
    />
  );
}

function BuilderPluginDetailContent({
  slug,
  activeTab,
  itemType,
}: {
  slug: string;
  activeTab: BuilderPluginTab;
  itemType?: CatalogItemType;
}) {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { setTopbarMeta } = useWorkspaceShell();

  const isAdmin = hasPermission(user, "apps.approve");
  const canWriteKnowledge = hasPermission(user, "knowledge.write");
  const canEditApp = isAdmin;
  const canEditCatalog = true;
  const canDeletePlugin = (item?: CatalogItemType) =>
    item === "app" ? isAdmin : canWriteKnowledge;

  const [draftOverrides, setDraftOverrides] = useState<Partial<BuilderPluginDraft>>({});
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [showUnusedComponents, setShowUnusedComponents] = useState(false);
  const [issuedOAuth, setIssuedOAuth] = useState<{
    clientId: string;
    clientSecret: string;
  } | null>(null);

  const detailQuery = useQuery({
    queryKey: coworkQueryKeys.pluginDetail(slug, itemType),
    queryFn: () => coworkApi.plugins.get(slug, itemType),
  });

  const plugin = detailQuery.data;
  const resolvedItemType = plugin?.itemType ?? itemType;
  const isApp = resolvedItemType === "app";
  const isMcp = resolvedItemType === "mcp";
  const isDoc = resolvedItemType === "skill" || resolvedItemType === "guide";
  const canSave = isApp ? canEditApp : isMcp || isDoc ? canEditCatalog : false;

  const catalogDetailQuery = useQuery({
    queryKey: coworkQueryKeys.catalogDetail(resolvedItemType ?? "skill", slug),
    queryFn: () => coworkApi.catalog.get(resolvedItemType!, slug),
    enabled: Boolean(plugin && !isApp && resolvedItemType && resolvedItemType !== "bundle"),
  });

  const agentsQuery = useQuery({
    queryKey: coworkQueryKeys.pluginAgents(slug, itemType),
    queryFn: () => coworkApi.plugins.listAgents(slug, itemType),
    enabled: activeTab === "agents" || detailQuery.isSuccess,
  });

  const rolesQuery = useQuery({
    queryKey: coworkQueryKeys.roles,
    queryFn: () => coworkApi.roles.list(),
    enabled: Boolean(isApp && (activeTab === "auth" || activeTab === "components")),
  });

  const baselineDraft = useMemo<BuilderPluginDraft | null>(() => {
    if (!plugin) return null;
    return buildInitialDraft(plugin, catalogDetailQuery.data ?? null);
  }, [plugin, catalogDetailQuery.data]);

  const draft = useMemo<BuilderPluginDraft | null>(() => {
    if (!baselineDraft) return null;
    return { ...baselineDraft, ...draftOverrides };
  }, [baselineDraft, draftOverrides]);

  const isDirty = useMemo(() => {
    if (!baselineDraft || !draft) return false;
    return serializeDraft(baselineDraft) !== serializeDraft(draft);
  }, [baselineDraft, draft]);

  const patchDraft = (patch: Partial<BuilderPluginDraft>) => {
    setDraftOverrides((prev) => ({ ...prev, ...patch }));
  };

  useEffect(() => {
    setTopbarMeta({
      crumbs: [
        { label: "내 플러그인", to: "/builder/plugins" },
        { label: plugin?.title ?? slug },
      ],
    });
    return () => setTopbarMeta(null);
  }, [plugin?.title, setTopbarMeta, slug]);

  const invalidateAll = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginsRoot }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.appDetail(slug) }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.adminNavApps }),
      queryClient.invalidateQueries({ queryKey: ["catalog"] }),
      queryClient.invalidateQueries({
        queryKey: coworkQueryKeys.builderTools(slug, resolvedItemType),
      }),
    ]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!plugin || !draft || !resolvedItemType) return null;
      const tags = draft.tagsText
        .split(",")
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);

      if (isApp) {
        const allowedOrigins = draft.allowedOriginsText
          .split(/[\n,]/)
          .map((item) => item.trim())
          .filter(Boolean);
        const normalizedMcpUrl =
          draft.toolsEnabled && draft.mcpUrl.trim() ? draft.mcpUrl.trim() : null;
        const nextCapabilities: AppCapability[] = [];
        if (draft.screenEnabled || (!normalizedMcpUrl && !draft.skillEnabled)) {
          nextCapabilities.push("ui");
        }
        if (normalizedMcpUrl) {
          nextCapabilities.push("mcp");
        }
        if (draft.skillEnabled) {
          nextCapabilities.push("skill");
        }
        if (draft.a2uiEnabled) {
          nextCapabilities.push("a2ui");
        }

        const res = await coworkApi.plugins.update(slug, {
          itemType: "app",
          title: draft.title.trim(),
          description: draft.description.trim(),
          version: draft.version.trim() || undefined,
          homepageUrl: draft.homepageUrl.trim() ? draft.homepageUrl.trim() : null,
          tags,
          visibility: draft.visibility,
          launchUrl: draft.launchUrl.trim() || undefined,
          adminUrl: draft.adminUrl.trim() ? draft.adminUrl.trim() : null,
          mcpUrl: normalizedMcpUrl,
          capabilities: nextCapabilities,
          authMode: draft.authMode,
          allowedOrigins,
          requestedScopes:
            draft.authMode === "oauth"
              ? draft.requestedScopes.filter((scope) => APP_OAUTH_SCOPES.has(scope))
              : [],
          browserPermissions: draft.browserPermissions,
          allowedRoleIds: draft.allowedRoleIds,
          contentBody: draft.skillEnabled ? draft.contentBody : undefined,
        });
        return { oauthCredentials: res.oauthCredentials, plugin: res.plugin };
      }

      if (isMcp) {
        const existingSpec = catalogDetailQuery.data?.spec ?? {};
        const { env: _removedEnv, ...baseSpec } = existingSpec;
        void _removedEnv;
        const envKeys = draft.mcpEnvKeysText
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean);
        const normalizedUrl = draft.toolsEnabled ? draft.mcpEndpointUrl.trim() : "";
        await coworkApi.catalog.update("mcp", slug, {
          title: draft.title.trim(),
          description: draft.description.trim(),
          version: draft.version.trim() || undefined,
          homepageUrl: draft.homepageUrl.trim() ? draft.homepageUrl.trim() : null,
          visibility: draft.visibility,
          tags,
          spec: {
            ...baseSpec,
            transport: draft.mcpTransport,
            url: normalizedUrl,
            ...(envKeys.length > 0 ? { env: envKeys } : {}),
          },
        });
        return { oauthCredentials: null, plugin: null };
      }

      if (isDoc) {
        await coworkApi.catalog.update(resolvedItemType, slug, {
          title: draft.title.trim(),
          description: draft.description.trim(),
          version: draft.version.trim() || undefined,
          homepageUrl: draft.homepageUrl.trim() ? draft.homepageUrl.trim() : null,
          visibility: draft.visibility,
          tags,
          contentBody: draft.contentBody,
        });
        return { oauthCredentials: null, plugin: null };
      }

      return null;
    },
    onSuccess: async (res) => {
      if (res?.plugin) {
        queryClient.setQueryData(coworkQueryKeys.pluginDetail(slug, itemType), res.plugin);
      }
      setDraftOverrides({});
      await invalidateAll();
      if (res?.oauthCredentials) {
        setIssuedOAuth(res.oauthCredentials);
      }
      toast.show({ title: "변경 사항을 저장했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "변경 사항을 저장하지 못했어요.",
        color: "danger",
      });
    },
  });

  const installMutation = useMutation({
    mutationFn: () =>
      coworkApi.plugins.install(slug, { itemType: resolvedItemType, pinned: true }),
    onSuccess: (res) => {
      queryClient.setQueryData(coworkQueryKeys.pluginDetail(slug, itemType), res.plugin);
      void invalidateAll();
      if (res.oauthCredentials) {
        setIssuedOAuth(res.oauthCredentials);
      }
      toast.show({ title: `'${res.plugin.title}' 플러그인을 설치했어요.`, color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "설치에 실패했어요.",
        color: "danger",
      });
    },
  });

  const uninstallMutation = useMutation({
    mutationFn: () => coworkApi.plugins.uninstall(slug, resolvedItemType),
    onSuccess: () => {
      void invalidateAll();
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
      toast.show({ title: `'${res.app.title}' 변경 사항을 승인했어요.`, color: "success" });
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
        title: err instanceof ProblemDetailsError ? err.message : "거절 처리에 실패했어요.",
        color: "danger",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () =>
      isApp
        ? coworkApi.apps.remove(slug)
        : coworkApi.catalog.remove(resolvedItemType!, slug),
    onSuccess: async () => {
      void invalidateAll();
      setDeleteDialogOpen(false);
      toast.show({ title: "플러그인을 삭제했어요.", color: "neutral" });
      await navigate({ to: "/builder/plugins" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "삭제에 실패했어요.",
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

  const switchTab = (next: BuilderPluginTab) => {
    void navigate({
      to: "/builder/plugins/$slug",
      params: { slug },
      search: {
        tab: next === "components" ? undefined : next,
        itemType,
      },
      replace: true,
    });
  };

  const toggleScope = (scope: OAuthScope, checked: boolean) => {
    if (!draft) return;
    const set = new Set(draft.requestedScopes);
    if (checked) set.add(scope);
    else set.delete(scope);
    patchDraft({ requestedScopes: Array.from(set) });
  };

  const toggleBrowserPermission = (permission: AppBrowserPermission, checked: boolean) => {
    if (!draft) return;
    const set = new Set(draft.browserPermissions);
    if (checked) set.add(permission);
    else set.delete(permission);
    patchDraft({ browserPermissions: Array.from(set) });
  };

  const toggleRole = (roleId: string, checked: boolean) => {
    if (!draft) return;
    const set = new Set(draft.allowedRoleIds);
    if (checked) set.add(roleId);
    else set.delete(roleId);
    patchDraft({ allowedRoleIds: Array.from(set) });
  };

  const authEnabled = isApp
    ? draft?.authMode === "oauth"
    : isMcp
      ? Boolean(draft?.mcpEnvKeysText.trim())
      : false;
  const toolsEnabled = isApp || isMcp ? Boolean(draft?.toolsEnabled) : false;
  const skillEnabled = isApp ? Boolean(draft?.skillEnabled) : isDoc;
  const screenEnabled = isApp ? Boolean(draft?.screenEnabled) : false;
  const a2uiEnabled = isApp ? Boolean(draft?.a2uiEnabled) : false;

  // 앱 플러그인은 MCP 또는 스킬 중 하나라도 켜져 있으면 UI(화면) 토글을 끌 수 있습니다.
  const screenToggleLocked =
    isApp &&
    screenEnabled &&
    !(toolsEnabled && draft?.mcpUrl.trim()) &&
    !skillEnabled;

  const statusMeta = plugin ? getBuilderPluginStatus(plugin) : null;
  const pluginSkills = plugin?.skills ?? [];
  const pluginMcpServers = plugin?.mcpServers ?? [];
  const hasMcpPayload = Boolean(
    pluginMcpServers.length > 0 || plugin?.hasMcp || plugin?.mcpUrl?.trim(),
  );
  const mcpToolCount =
    typeof plugin?.mcpToolCount === "number"
      ? plugin.mcpToolCount
      : pluginMcpServers.reduce((sum, srv) => sum + srv.cachedToolCount, 0);
  const resolvedAgentConnectable =
    typeof agentsQuery.data?.agentConnectable === "boolean"
      ? agentsQuery.data.agentConnectable
      : pluginSkills.length > 0 ||
        hasMcpPayload ||
        Boolean(plugin?.hasSkill || plugin?.contentBody?.trim() || (plugin?.files.length ?? 0) > 0);

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-surface overflow-x-hidden">
      <BuilderMobileHeader />

      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
        <div className="max-w-[1040px] mx-auto px-4 md:px-6 py-5 md:py-7 pb-24 md:pb-12 flex flex-col gap-5 min-w-0">
          <div className="flex items-center justify-between gap-3">
            <Link
              to="/builder/plugins"
              className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-quiet hover:text-normal transition-colors"
            >
              <Icon name="arrow-left" size={16} />
              <span>내 플러그인</span>
            </Link>

            {plugin ? (
              <Link
                to="/plugins/$slug"
                params={{ slug: plugin.slug }}
                search={{ itemType: plugin.itemType }}
                className="inline-flex items-center gap-1 text-[12px] text-quiet hover:text-normal transition-colors shrink-0"
              >
                <span>상세 보기</span>
                <Icon name="external-link" size={13} />
              </Link>
            ) : null}
          </div>

          {detailQuery.isLoading ? (
            <div className="py-16 flex items-center justify-center">
              <Spinner label="플러그인 설정 불러오는 중" />
            </div>
          ) : detailQuery.isError || !plugin || !draft ? (
            <CoworkEmptyState
              kind="not-found"
              title="플러그인을 찾을 수 없어요"
              description="요청한 플러그인이 존재하지 않거나 삭제되었습니다."
              actions={
                <Button variant="outlined" size="m" render={<Link to="/builder/plugins" />}>
                  내 플러그인으로
                </Button>
              }
            />
          ) : (
            <>
              {/* 헤더 (B-2D / B-2DM 반응형) */}
              <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 min-w-0">
                <div className="flex items-center gap-3.5 min-w-0">
                  <PluginIconTile
                    slug={plugin.slug}
                    title={plugin.title}
                    itemType={plugin.itemType}
                    iconUrl={plugin.iconUrl}
                    capabilities={plugin.capabilities}
                    tags={plugin.tags}
                    size="md"
                  />
                  <div className="min-w-0 flex flex-col gap-1">
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <h1 className="text-[20px] leading-[26px] font-semibold tracking-[-0.025em] text-normal m-0 truncate">
                        {plugin.title}
                      </h1>
                      {statusMeta ? (
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11.5px] font-medium shrink-0 whitespace-nowrap ${statusMeta.textClass}`}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: statusMeta.dotVar }}
                          />
                          {statusMeta.label}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[12px] font-mono text-quiet m-0 truncate">
                      {plugin.sourcePath || plugin.slug} · v{plugin.version}
                    </p>
                    {plugin.capabilities.length > 0 ? (
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        {plugin.capabilities.map((cap) => (
                          <Badge key={cap} size="xs" color="neutral" variant="filled">
                            {PLUGIN_CAPABILITY_LABELS[cap]}
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>

                {canSave ? (
                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    {isDirty ? (
                      <Button
                        variant="plain"
                        size="m"
                        onClick={() => setDraftOverrides({})}
                      >
                        되돌리기
                      </Button>
                    ) : null}
                    <Button
                      color="brand"
                      size="m"
                      loading={saveMutation.isPending}
                      disabled={!isDirty}
                      onClick={() => saveMutation.mutate()}
                      className="!rounded-full shrink-0"
                    >
                      변경 저장
                    </Button>
                  </div>
                ) : null}
              </header>

              {/* 1회성 OAuth 자격증명 */}
              {issuedOAuth ? (
                <div className="flex flex-col gap-2">
                  <Callout color="success" size="s">
                    <div className="flex items-center justify-between gap-3">
                      <strong className="text-[13px]">
                        OAuth 2.0 자격 증명이 발급되었어요
                      </strong>
                      <Button variant="plain" size="xs" onClick={() => setIssuedOAuth(null)}>
                        닫기
                      </Button>
                    </div>
                    <p className="text-[12.5px] m-0 mt-0.5">
                      Client Secret은 지금 1회만 표시됩니다. 서버 환경 변수에 저장해 주세요.
                    </p>
                  </Callout>
                  <CodeSnippet
                    title="발급된 OAuth 자격 증명"
                    code={`COWORK_OAUTH_CLIENT_ID=${issuedOAuth.clientId}\nCOWORK_OAUTH_CLIENT_SECRET=${issuedOAuth.clientSecret}`}
                  />
                </div>
              ) : null}

              {/* 5개 언더라인 탭 (모바일 가로 스크롤 격리) */}
              <div className="overflow-x-auto no-scrollbar -mx-4 px-4 md:mx-0 md:px-0">
                <Tabs
                  value={activeTab}
                  onValueChange={(value) => switchTab(value as BuilderPluginTab)}
                  variant="plain"
                  size="m"
                  label="빌더 플러그인 탭"
                >
                  <TabsList className="gap-2 w-max min-w-full">
                    <TabsTab value="basic" className="whitespace-nowrap shrink-0">
                      기본 정보
                    </TabsTab>
                    <TabsTab value="components" className="whitespace-nowrap shrink-0">
                      구성 요소
                    </TabsTab>
                    <TabsTab value="auth" className="whitespace-nowrap shrink-0">
                      인증 · 연결
                    </TabsTab>
                    <TabsTab value="agents" className="whitespace-nowrap shrink-0">
                      에이전트 연결
                    </TabsTab>
                    <TabsTab value="deploy" className="whitespace-nowrap shrink-0">
                      배포
                    </TabsTab>
                  </TabsList>
                </Tabs>
              </div>

              {/* 탭 1: 기본 정보 */}
              {activeTab === "basic" ? (
                <section className="flex flex-col gap-4">
                  {!canSave ? (
                    <p className="text-[12.5px] text-quiet m-0">
                      이 플러그인은 현재 읽기 전용으로 열려 있습니다.
                    </p>
                  ) : !isApp && !canWriteKnowledge ? (
                    <p className="text-[12.5px] text-quiet m-0">
                      수정 사항은 검토 대기 상태로 저장되며 관리자 승인 후 반영됩니다.
                    </p>
                  ) : null}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <Field label="이름" disabled={!canSave}>
                      <TextField
                        type="text"
                        variant="filled"
                        size="m"
                        value={draft.title}
                        onChange={(e) => patchDraft({ title: e.target.value })}
                      />
                    </Field>

                    <Field label="버전" disabled={!canSave}>
                      <TextField
                        type="text"
                        variant="filled"
                        size="m"
                        value={draft.version}
                        onChange={(e) => patchDraft({ version: e.target.value })}
                        className="font-mono text-[13px]"
                      />
                    </Field>
                  </div>

                  <Field label="설명" disabled={!canSave}>
                    <Textarea
                      variant="filled"
                      size="m"
                      resize="vertical"
                      rows={3}
                      value={draft.description}
                      onChange={(e) => patchDraft({ description: e.target.value })}
                    />
                  </Field>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <Field label="홈페이지 URL" disabled={!canSave}>
                      <TextField
                        type="url"
                        variant="filled"
                        size="m"
                        value={draft.homepageUrl}
                        onChange={(e) => patchDraft({ homepageUrl: e.target.value })}
                        placeholder="https://example.com"
                        className="font-mono text-[12.5px]"
                      />
                    </Field>

                    <Field label="공개 범위" disabled={!canSave}>
                      <Select
                        variant="filled"
                        size="m"
                        value={draft.visibility}
                        onChange={(e) =>
                          patchDraft({ visibility: e.target.value as CatalogVisibility })
                        }
                      >
                        <option value="org_private">워크스페이스 전용</option>
                        <option value="public">공개</option>
                      </Select>
                    </Field>
                  </div>

                  <Field label="태그 (쉼표로 구분)" disabled={!canSave}>
                    <TextField
                      type="text"
                      variant="filled"
                      size="m"
                      value={draft.tagsText}
                      onChange={(e) => patchDraft({ tagsText: e.target.value })}
                      placeholder="예: docs, release, ops"
                    />
                  </Field>

                  <div className="rounded-field bg-surface-lowered/65 px-3.5 py-2.5 flex items-center justify-between text-[12px] text-quiet">
                    <span>유형</span>
                    <span className="font-medium text-normal">
                      {PLUGIN_ITEM_TYPE_LABELS[plugin.itemType]}
                    </span>
                  </div>
                </section>
              ) : null}

              {/* 탭 2: 구성 요소 (오픈 헤어라인 + 번들 포함 스킬 테이블 + 접이식 기능 추가) */}
              {activeTab === "components" ? (
                <section
                  className="flex flex-col"
                  aria-label="플러그인 구성 요소"
                >
                  {!canSave ? (
                    <Callout color="neutral" size="s" className="mb-3">
                      <p className="m-0 text-[12.5px]">
                        앱 구성 요소 변경에는 관리자 승인 권한(apps.approve)이 필요해요. 현재 읽기
                        전용으로 표시됩니다.
                      </p>
                    </Callout>
                  ) : null}

                  {/* 번들·패키지 포함 스킬 전체 목록 (haekii-dev 포함 항상 노출) */}
                  {pluginSkills.length > 0 ? (
                    <div className="py-4 flex flex-col gap-3 border-b border-surface">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="text-[14px] font-semibold text-normal m-0 tabular-nums">
                            포함된 스킬 ({pluginSkills.length})
                          </h2>
                          <p className="text-[12px] text-quiet m-0 mt-0.5">
                            각 스킬의 <span className="font-mono">requires</span> 토큰이 에이전트
                            실행 자격을 결정해요.
                          </p>
                        </div>
                        <Button
                          variant="outlined"
                          size="xs"
                          start={<Icon name="document" size={13} />}
                          render={
                            <Link
                              to="/plugins/$slug"
                              params={{ slug: plugin.slug }}
                              search={{ itemType: plugin.itemType, tab: "skill" }}
                            />
                          }
                        >
                          스킬 탐색기
                        </Button>
                      </div>

                      <Table size="s" layout="fixed" className="w-full">
                        <thead>
                          <tr>
                            <th className="w-[44%]">스킬</th>
                            <th className="w-[32%]">requires</th>
                            <th className="w-[12%] whitespace-nowrap">버전</th>
                            <th className="w-[12%] whitespace-nowrap" data-align="end">
                              파일
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {pluginSkills.map((skill) => (
                            <tr key={skill.slug}>
                              <td className="min-w-0">
                                <div
                                  className="font-mono text-[12px] font-medium text-normal truncate"
                                  title={skill.slug}
                                >
                                  {skill.slug}
                                </div>
                                <div
                                  className="text-[12px] text-quiet truncate"
                                  title={skill.description}
                                >
                                  {skill.description}
                                </div>
                              </td>
                              <td>
                                <SkillRequiresBadges
                                  requires={skill.requires}
                                  runtime={skill.runtime}
                                />
                              </td>
                              <td className="font-mono text-[12px] text-quiet whitespace-nowrap">
                                v{plugin.version}
                              </td>
                              <td
                                className="text-[12px] text-quiet tabular-nums whitespace-nowrap"
                                data-align="end"
                              >
                                {Math.max(1, skill.fileCount + 1)}개
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </Table>
                    </div>
                  ) : null}

                  {/* 1. UI (전용 화면) — 활성이거나 앱 타입일 때 상단 노출 */}
                  {isApp || screenEnabled ? (
                    <div className="py-5 flex flex-col gap-3 border-b border-surface">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="w-7 h-7 rounded-[8px] bg-surface-lowered flex items-center justify-center text-normal shrink-0 mt-0.5">
                            <Icon
                              name="monitor"
                              variant={screenEnabled ? "duotone" : "linear"}
                              size={15}
                            />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-[13.5px] font-semibold text-normal m-0">
                                UI (전용 화면)
                              </p>
                              {screenEnabled ? (
                                <Badge size="xs" color="success" variant="filled">
                                  활성
                                </Badge>
                              ) : null}
                            </div>
                            <p className="text-[12.5px] text-quiet mt-0.5 mb-0">
                              사이드바에 전용 웹 화면을 노출하고 허용 Origin을 관리해요.
                            </p>
                          </div>
                        </div>
                        <Switch
                          size="s"
                          checked={screenEnabled}
                          aria-label="UI (전용 화면) 사용"
                          disabled={!canSave || !isApp || screenToggleLocked}
                          onChange={(e) => patchDraft({ screenEnabled: e.target.checked })}
                        />
                      </div>

                      {isApp && screenToggleLocked ? (
                        <p className="text-[12px] text-quiet m-0">
                          원격 MCP 또는 스킬 구성 요소가 없으면 UI 구성 요소를 끌 수 없어요.
                        </p>
                      ) : null}

                      {isApp && screenEnabled ? (
                        <div className="pt-2 flex flex-col gap-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            <Field label="실행 URL (launchUrl)" disabled={!canSave}>
                              <TextField
                                type="url"
                                variant="filled"
                                size="m"
                                value={draft.launchUrl}
                                onChange={(e) => patchDraft({ launchUrl: e.target.value })}
                                placeholder="https://app.example.com"
                                className="font-mono text-[12px]"
                              />
                            </Field>
                            <Field label="관리 URL (선택)" disabled={!canSave}>
                              <TextField
                                type="url"
                                variant="filled"
                                size="m"
                                value={draft.adminUrl}
                                onChange={(e) => patchDraft({ adminUrl: e.target.value })}
                                placeholder="https://app.example.com/admin"
                                className="font-mono text-[12px]"
                              />
                            </Field>
                          </div>

                          <Field
                            label="허용 Origin (줄바꿈 또는 쉼표로 구분)"
                            disabled={!canSave}
                          >
                            <Textarea
                              variant="filled"
                              size="m"
                              resize="vertical"
                              rows={2}
                              value={draft.allowedOriginsText}
                              onChange={(e) => patchDraft({ allowedOriginsText: e.target.value })}
                              placeholder="https://app.example.com"
                              className="font-mono text-[12px]"
                            />
                          </Field>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {/* 2. 스킬 본문 편집기 (앱·스킬·가이드 단일 SKILL.md) */}
                  {resolvedItemType !== "bundle" && (isApp || isDoc) ? (
                    <div className="py-5 flex flex-col gap-3 border-b border-surface">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="w-7 h-7 rounded-[8px] bg-surface-lowered flex items-center justify-center text-normal shrink-0 mt-0.5">
                            <Icon
                              name="sparkles"
                              variant={skillEnabled ? "duotone" : "linear"}
                              size={15}
                            />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-[13.5px] font-semibold text-normal m-0">
                                스킬 (SKILL.md)
                              </p>
                              {skillEnabled ? (
                                <Badge size="xs" color="success" variant="filled">
                                  활성
                                </Badge>
                              ) : null}
                            </div>
                            <p className="text-[12.5px] text-quiet mt-0.5 mb-0">
                              SKILL.md 본문과 참고 파일(references/*)을 에이전트 문맥에 포함해요.
                            </p>
                          </div>
                        </div>
                        <Switch
                          size="s"
                          checked={skillEnabled}
                          aria-label="스킬 사용"
                          disabled={!canSave || !isApp}
                          onChange={(e) => patchDraft({ skillEnabled: e.target.checked })}
                        />
                      </div>

                      {skillEnabled && resolvedItemType ? (
                        <BuilderSkillSection
                          slug={slug}
                          itemType={resolvedItemType}
                          contentBody={draft.contentBody}
                          canSave={canSave}
                          loadingBody={!isApp && catalogDetailQuery.isLoading}
                          onContentBodyChange={(next) => patchDraft({ contentBody: next })}
                        />
                      ) : isApp && !skillEnabled ? (
                        <p className="text-[12px] text-quiet m-0">
                          스위치를 켜면 이 앱 플러그인에 SKILL.md 지침과 참고 파일을 함께 담을 수
                          있어요.
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  {/* 3. MCP (원격 도구) — 활성이거나 앱·MCP 타입일 때 */}
                  {isApp || isMcp || toolsEnabled ? (
                    <div className="py-5 flex flex-col gap-3 border-b border-surface">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="w-7 h-7 rounded-[8px] bg-surface-lowered flex items-center justify-center text-normal shrink-0 mt-0.5">
                            <Icon
                              name="plug"
                              variant={toolsEnabled ? "duotone" : "linear"}
                              size={15}
                            />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-[13.5px] font-semibold text-normal m-0">
                                MCP (원격 도구)
                              </p>
                              {toolsEnabled ? (
                                <Badge size="xs" color="success" variant="filled">
                                  활성
                                </Badge>
                              ) : null}
                            </div>
                            <p className="text-[12.5px] text-quiet mt-0.5 mb-0">
                              원격 MCP 서버의 도구를 에이전트와 로컬 에이전트에 노출해요.
                            </p>
                          </div>
                        </div>
                        <Switch
                          size="s"
                          checked={toolsEnabled}
                          aria-label="MCP (원격 도구) 사용"
                          disabled={!canSave || (!isApp && !isMcp)}
                          onChange={(e) => patchDraft({ toolsEnabled: e.target.checked })}
                        />
                      </div>

                      {(isApp || isMcp) && toolsEnabled ? (
                        <div className="pt-1 flex flex-col sm:flex-row sm:items-center gap-2.5">
                          <div className="flex-1 min-w-0">
                            <TextField
                              type="url"
                              variant="filled"
                              size="m"
                              aria-label="MCP 엔드포인트 URL"
                              disabled={!canSave}
                              value={isApp ? draft.mcpUrl : draft.mcpEndpointUrl}
                              onChange={(e) =>
                                isApp
                                  ? patchDraft({ mcpUrl: e.target.value })
                                  : patchDraft({ mcpEndpointUrl: e.target.value })
                              }
                              placeholder="https://mcp.example.com"
                              className="font-mono text-[12px]"
                            />
                          </div>
                          <Button
                            variant="outlined"
                            size="m"
                            start={<Icon name="workflow" size={14} />}
                            render={
                              <Link
                                to="/builder/tester"
                                search={{ slug: plugin.slug, itemType: plugin.itemType }}
                              />
                            }
                            className="shrink-0 whitespace-nowrap self-end sm:self-center"
                          >
                            연결 테스트
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {/* 4. 계정 (OAuth 2.0 · A2UI) */}
                  {isApp || isMcp ? (
                    <div className="py-5 flex flex-col gap-3.5 border-b border-surface">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="w-7 h-7 rounded-[8px] bg-surface-lowered flex items-center justify-center text-normal shrink-0 mt-0.5">
                            <Icon
                              name="shield-lock"
                              variant={authEnabled ? "duotone" : "linear"}
                              size={15}
                            />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-[13.5px] font-semibold text-normal m-0">
                                계정 (OAuth 2.0)
                              </p>
                              {authEnabled ? (
                                <Badge size="xs" color="success" variant="filled">
                                  연동
                                </Badge>
                              ) : null}
                            </div>
                            <p className="text-[12.5px] text-quiet mt-0.5 mb-0">
                              워크스페이스 공용 인증 모드와 OAuth 요청 스코프, 대화 내 블록을
                              설정해요.
                            </p>
                          </div>
                        </div>
                        <Switch
                          size="s"
                          checked={authEnabled}
                          aria-label="계정 (OAuth 2.0) 사용"
                          disabled={!canSave || !isApp}
                          onChange={(e) =>
                            patchDraft({ authMode: e.target.checked ? "oauth" : "none" })
                          }
                        />
                      </div>

                      {isApp && authEnabled ? (
                        <div className="pt-1 flex flex-col gap-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px]">
                            <div className="min-w-0 flex items-center gap-2 flex-wrap">
                              <span className="text-normal font-medium">OAuth Client ID</span>
                              <span className="font-mono text-quiet break-all">
                                {plugin.oauthClientId ?? "저장 시 자동 발급"}
                              </span>
                            </div>
                            <Button
                              variant="plain"
                              size="xs"
                              onClick={() => switchTab("auth")}
                              className="self-start sm:self-center shrink-0"
                            >
                              접근 역할 · 세부 설정
                            </Button>
                          </div>

                          <div className="flex flex-col gap-1.5 pt-2 border-t border-surface">
                            <span className="text-[12px] font-medium text-normal">
                              요청 스코프 ({draft.requestedScopes.length})
                            </span>
                            <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/60">
                              {APP_SELECTABLE_SCOPES.map((item) => (
                                <label
                                  key={item.scope}
                                  className="py-2 flex items-center justify-between gap-3 cursor-pointer"
                                >
                                  <div className="min-w-0">
                                    <span className="text-[12.5px] font-medium text-normal">
                                      {item.label}
                                    </span>{" "}
                                    <span className="font-mono text-[11px] text-quiet">
                                      {item.scope}
                                    </span>
                                  </div>
                                  <Checkbox
                                    disabled={!canSave}
                                    checked={draft.requestedScopes.includes(item.scope)}
                                    onChange={(e) => toggleScope(item.scope, e.target.checked)}
                                  />
                                </label>
                              ))}
                            </div>
                          </div>
                        </div>
                      ) : isMcp ? (
                        <div className="flex items-center justify-between gap-3 text-[12px]">
                          <span className="text-quiet truncate">
                            {draft.mcpEnvKeysText.trim()
                              ? `환경 변수 키 · ${draft.mcpEnvKeysText}`
                              : "설정된 환경 변수 키가 없어요."}
                          </span>
                          <Button variant="plain" size="xs" onClick={() => switchTab("auth")}>
                            설정
                          </Button>
                        </div>
                      ) : null}

                      {isApp ? (
                        <div className="pt-3 border-t border-surface flex items-center justify-between gap-4">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span className="w-6 h-6 rounded-[6px] bg-surface-lowered flex items-center justify-center text-normal shrink-0 mt-0.5">
                              <Icon
                                name="shapes"
                                variant={a2uiEnabled ? "duotone" : "linear"}
                                size={14}
                              />
                            </span>
                            <div className="min-w-0">
                              <p className="text-[13px] font-medium text-normal m-0">
                                A2UI 블록 (대화 내 조작 UI)
                              </p>
                              <p className="text-[12px] text-quiet m-0 mt-0.5">
                                대화 흐름과 우측 패널에서 승인 카드 · 미니 폼 블록을 표시해요.
                              </p>
                            </div>
                          </div>
                          <Switch
                            size="s"
                            checked={a2uiEnabled}
                            aria-label="A2UI 블록 사용"
                            disabled={!canSave}
                            onChange={(e) => patchDraft({ a2uiEnabled: e.target.checked })}
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {/* 미사용 구성 요소 접이식 + 기능 추가 행 */}
                  {(() => {
                    const unused: Array<{ id: string; label: string; desc: string }> = [];
                    if (!isApp && !screenEnabled) {
                      unused.push({
                        id: "ui",
                        label: "UI (전용 화면)",
                        desc: "앱 · 화면 유형 플러그인에서 전용 웹 화면을 연결할 수 있어요.",
                      });
                    }
                    if (!isApp && !isDoc && pluginSkills.length === 0) {
                      unused.push({
                        id: "skill",
                        label: "스킬 패키지",
                        desc: "SKILL.md 및 참조 문서를 추가하면 에이전트에 연결할 수 있어요.",
                      });
                    }
                    if (!isApp && !isMcp && !toolsEnabled) {
                      unused.push({
                        id: "mcp",
                        label: "MCP (원격 도구)",
                        desc: "원격 MCP 서버 도구를 추가해 에이전트가 직접 호출하게 해요.",
                      });
                    }
                    if (unused.length === 0) return null;

                    return (
                      <div className="pt-4">
                        <Button
                          variant="plain"
                          size="xs"
                          start={<Icon name="plus" size={13} />}
                          className="!px-0 text-[12.5px] font-medium text-quiet hover:text-normal"
                          onClick={() => setShowUnusedComponents((prev) => !prev)}
                        >
                          기능 추가 ({unused.map((u) => u.label).join(" · ")})
                        </Button>
                        {showUnusedComponents ? (
                          <div className="mt-2 divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
                            {unused.map((item) => (
                              <div
                                key={item.id}
                                className="py-3 flex flex-wrap items-center justify-between gap-3"
                              >
                                <div className="min-w-0">
                                  <p className="text-[13px] font-medium text-normal m-0">
                                    {item.label}
                                  </p>
                                  <p className="text-[12px] text-quiet m-0 mt-0.5">{item.desc}</p>
                                </div>
                                <Button
                                  variant="outlined"
                                  size="xs"
                                  render={
                                    <Link
                                      to="/builder/docs/local-agents"
                                      search={{ section: "build-plugin" }}
                                    />
                                  }
                                >
                                  가이드 보기
                                </Button>
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })()}
                </section>
              ) : null}

              {/* 탭 3: 인증 · 연결 */}
              {activeTab === "auth" ? (
                <section className="flex flex-col gap-5">
                  {isApp ? (
                    <>
                      {isAdmin && plugin.pendingManifest ? (
                        <Callout color="warning" size="s">
                          <div className="flex flex-col gap-2">
                            <strong className="text-[13px]">변경 사항 재승인이 필요해요</strong>
                            <p className="m-0 text-[12.5px]">
                              {plugin.pendingManifest.reasons.length > 0
                                ? plugin.pendingManifest.reasons.join(" · ")
                                : "Origin, OAuth 스코프 또는 기기 권한 변경이 감지되었습니다."}
                            </p>
                            <div className="flex items-center gap-2 flex-wrap">
                              <Button
                                color="brand"
                                size="m"
                                loading={approveMutation.isPending}
                                onClick={() => approveMutation.mutate()}
                              >
                                변경 재승인
                              </Button>
                              <Button
                                variant="outlined"
                                size="m"
                                loading={rejectUpdateMutation.isPending}
                                onClick={() => rejectUpdateMutation.mutate()}
                              >
                                변경 거절
                              </Button>
                            </div>
                          </div>
                        </Callout>
                      ) : null}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <Field label="인증 방식" disabled={!canSave}>
                          <Select
                            variant="filled"
                            size="m"
                            value={draft.authMode}
                            onChange={(e) =>
                              patchDraft({ authMode: e.target.value as AppAuthMode })
                            }
                          >
                            <option value="oauth">OAuth 2.0 SSO</option>
                            <option value="none">무인증</option>
                          </Select>
                        </Field>

                        <Field label="OAuth Client ID">
                          <TextField
                            type="text"
                            variant="filled"
                            size="m"
                            readOnly
                            value={plugin.oauthClientId ?? "미발급"}
                            className="font-mono text-[12px] text-quiet"
                          />
                        </Field>
                      </div>

                      <Field label="허용 Origin (줄바꿈으로 구분)" disabled={!canSave}>
                        <Textarea
                          variant="filled"
                          size="m"
                          resize="vertical"
                          rows={3}
                          value={draft.allowedOriginsText}
                          onChange={(e) => patchDraft({ allowedOriginsText: e.target.value })}
                          placeholder="https://app.example.com"
                          className="font-mono text-[12.5px]"
                        />
                      </Field>

                      {draft.authMode === "oauth" ? (
                        <div className="flex flex-col gap-2">
                          <span className="text-[12.5px] font-medium text-normal">
                            요청 스코프
                          </span>
                          <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
                            {APP_SELECTABLE_SCOPES.map((item) => (
                              <label
                                key={item.scope}
                                className="py-2.5 flex items-center justify-between gap-3 cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <p className="text-[13px] font-medium text-normal m-0">
                                    {item.label}{" "}
                                    <span className="font-mono text-[11.5px] text-quiet font-normal">
                                      ({item.scope})
                                    </span>
                                  </p>
                                  <p className="text-[12px] text-quiet m-0 mt-0.5">
                                    {item.description}
                                  </p>
                                </div>
                                <Checkbox
                                  disabled={!canSave}
                                  checked={draft.requestedScopes.includes(item.scope)}
                                  onChange={(e) => toggleScope(item.scope, e.target.checked)}
                                />
                              </label>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      <div className="flex flex-col gap-2">
                        <span className="text-[12.5px] font-medium text-normal">기기 권한</span>
                        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
                          {APP_BROWSER_PERMISSION_LIST.map((item) => (
                            <label
                              key={item.permission}
                              className="py-2.5 flex items-center justify-between gap-3 cursor-pointer"
                            >
                              <div className="min-w-0">
                                <p className="text-[13px] font-medium text-normal m-0">
                                  {item.label}
                                </p>
                                <p className="text-[12px] text-quiet m-0 mt-0.5">
                                  {item.description}
                                </p>
                              </div>
                              <Checkbox
                                disabled={!canSave}
                                checked={draft.browserPermissions.includes(item.permission)}
                                onChange={(e) =>
                                  toggleBrowserPermission(item.permission, e.target.checked)
                                }
                              />
                            </label>
                          ))}
                        </div>
                      </div>

                      {rolesQuery.data && rolesQuery.data.length > 0 ? (
                        <div className="flex flex-col gap-2">
                          <span className="text-[12.5px] font-medium text-normal">
                            접근 허용 역할{" "}
                            <span className="text-quiet font-normal">(미선택 시 전체 허용)</span>
                          </span>
                          <div className="flex flex-wrap gap-2">
                            {rolesQuery.data.map((role) => {
                              const checked = draft.allowedRoleIds.includes(role.id);
                              return (
                                <label
                                  key={role.id}
                                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-lowered text-[12.5px] text-normal cursor-pointer"
                                >
                                  <Checkbox
                                    disabled={!canSave}
                                    checked={checked}
                                    onChange={(e) => toggleRole(role.id, e.target.checked)}
                                  />
                                  <span>{role.name}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}
                    </>
                  ) : isMcp ? (
                    <div className="flex flex-col gap-4">
                      <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] gap-3.5">
                        <Field label="전송 방식" disabled={!canSave}>
                          <Select
                            variant="filled"
                            size="m"
                            value={draft.mcpTransport}
                            onChange={(e) =>
                              patchDraft({ mcpTransport: e.target.value as "http" | "sse" })
                            }
                          >
                            <option value="http">HTTP (Streamable)</option>
                            <option value="sse">SSE</option>
                          </Select>
                        </Field>

                        <Field label="MCP 엔드포인트 URL" disabled={!canSave}>
                          <TextField
                            type="url"
                            variant="filled"
                            size="m"
                            value={draft.mcpEndpointUrl}
                            onChange={(e) => patchDraft({ mcpEndpointUrl: e.target.value })}
                            placeholder="https://mcp.example.com"
                            className="font-mono text-[12.5px]"
                          />
                        </Field>
                      </div>

                      <Field label="필요 환경 변수 키 (쉼표로 구분)" disabled={!canSave}>
                        <TextField
                          type="text"
                          variant="filled"
                          size="m"
                          value={draft.mcpEnvKeysText}
                          onChange={(e) => patchDraft({ mcpEnvKeysText: e.target.value })}
                          placeholder="SERVICE_API_TOKEN"
                          className="font-mono text-[12.5px]"
                        />
                      </Field>
                    </div>
                  ) : (
                    <p className="text-[13px] text-quiet m-0">
                      이 플러그인 유형은 별도 인증 · 연결 설정이 필요하지 않아요.
                    </p>
                  )}

                  <div className="rounded-field bg-surface-lowered/70 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-[12.5px] text-quiet m-0">
                      개인 액세스 토큰(PAT) 및 OAuth 승인 내역은 계정 설정에서 관리할 수 있어요.
                    </p>
                    <Button
                      variant="outlined"
                      size="m"
                      render={<Link to="/account/developer" />}
                      className="shrink-0 self-start sm:self-center"
                    >
                      보안 · 연결 · 토큰
                    </Button>
                  </div>
                </section>
              ) : null}

              {/* 탭 4: 에이전트 연결 */}
              {activeTab === "agents" ? (
                <section className="flex flex-col gap-4">
                  {!resolvedAgentConnectable ? (
                    <Callout color="warning" size="s">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="text-[12.5px] leading-[18px] break-keep">
                          등록된 스킬이나 MCP가 아직 없어요. 구성 요소에서 추가하면 에이전트에도
                          연결할 수 있어요.
                        </span>
                        <Button
                          variant="outlined"
                          size="xs"
                          className="shrink-0"
                          onClick={() => switchTab("components")}
                        >
                          구성 요소 열기
                        </Button>
                      </div>
                    </Callout>
                  ) : (
                    <Callout color="info" size="s">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="text-[12.5px] leading-[18px] break-keep">
                          플러그인은 자유롭게 연결하고, 에이전트가 요구 역량을 충족하는 스킬만 자동
                          활성화돼요.
                        </span>
                        <Button
                          variant="outlined"
                          size="xs"
                          className="shrink-0"
                          render={
                            <Link
                              to="/builder/docs/local-agents"
                              search={{ section: "build-plugin" }}
                            />
                          }
                        >
                          requires 규격 보기
                        </Button>
                      </div>
                    </Callout>
                  )}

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
                    />
                  ) : (
                    <>
                      <PluginAgentEligibilityList
                        agents={agentsQuery.data.agents}
                        skills={pluginSkills}
                        hasMcp={hasMcpPayload}
                        mcpToolCount={mcpToolCount}
                        canManage={agentsQuery.data.canManage}
                        agentConnectable={resolvedAgentConnectable}
                        onUpdateBinding={(vars) => bindingMutation.mutate(vars)}
                      />

                      <p className="text-[12px] text-quiet m-0">
                        쓰기 작업은 기본적으로 대화방 승인 카드를 거쳐 실행돼요.
                      </p>
                    </>
                  )}
                </section>
              ) : null}

              {/* 탭 5: 배포 */}
              {activeTab === "deploy" ? (
                <section className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70">
                  <div className="py-4 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-[13.5px] font-medium text-normal m-0">배포 상태</p>
                      <p className="text-[12px] text-quiet m-0 mt-0.5">
                        현재 워크스페이스에서의 설치·승인 상태입니다.
                      </p>
                    </div>
                    {statusMeta ? (
                      <span
                        className={`inline-flex items-center gap-1.5 text-[12.5px] font-medium shrink-0 ${statusMeta.textClass}`}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: statusMeta.dotVar }}
                        />
                        {statusMeta.label}
                      </span>
                    ) : null}
                  </div>

                  <div className="py-4 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-[13.5px] font-medium text-normal m-0">
                        워크스페이스 설치
                      </p>
                      <p className="text-[12px] text-quiet m-0 mt-0.5">
                        활성화하면 모든 멤버가 플러그인 목록과 에이전트에서 사용할 수 있어요.
                      </p>
                    </div>
                    <Switch
                      size="s"
                      checked={plugin.installed}
                      aria-label="워크스페이스 설치 전환"
                      disabled={
                        !isAdmin || installMutation.isPending || uninstallMutation.isPending
                      }
                      onChange={(e) =>
                        e.target.checked
                          ? installMutation.mutate()
                          : uninstallMutation.mutate()
                      }
                    />
                  </div>

                  {plugin.sourcePath ? (
                    <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-medium text-normal m-0">원본 저장소 경로</p>
                        <p className="text-[12px] text-quiet font-mono m-0 mt-0.5 truncate">
                          {plugin.sourcePath}
                        </p>
                      </div>
                      <span className="text-[12px] text-quiet shrink-0">읽기 전용</span>
                    </div>
                  ) : null}

                  <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-[13.5px] font-medium text-normal m-0">연결 테스트</p>
                      <p className="text-[12px] text-quiet m-0 mt-0.5">
                        배포 전 도구 호출 응답과 권한 동작을 점검합니다.
                      </p>
                    </div>
                    <Button
                      variant="outlined"
                      size="m"
                      render={
                        <Link
                          to="/builder/tester"
                          search={{ slug: plugin.slug, itemType: plugin.itemType }}
                        />
                      }
                      className="shrink-0 self-start sm:self-center"
                    >
                      디버거 열기
                    </Button>
                  </div>

                  {canDeletePlugin(resolvedItemType) ? (
                    <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-[13.5px] font-medium text-danger m-0">플러그인 삭제</p>
                        <p className="text-[12px] text-quiet m-0 mt-0.5">
                          워크스페이스 목록에서 영구 제거합니다.
                        </p>
                      </div>
                      <Button
                        color="danger"
                        variant="filled"
                        size="m"
                        onClick={() => setDeleteDialogOpen(true)}
                        className="shrink-0 self-start sm:self-center"
                      >
                        삭제
                      </Button>
                    </div>
                  ) : null}
                </section>
              ) : null}
            </>
          )}
        </div>
      </div>

      {canDeletePlugin(resolvedItemType) && plugin ? (
        <DestructiveConfirmDialog
          open={deleteDialogOpen}
          title={`'${plugin.title}' 플러그인을 삭제할까요?`}
          description="목록에서 제거되며, 원본 Git 저장소에 파일이 남아 있으면 다음 동기화 때 다시 감지될 수 있습니다."
          confirmWord="삭제"
          confirmLabel="플러그인 삭제"
          busy={deleteMutation.isPending}
          onConfirm={() => deleteMutation.mutate()}
          onClose={() => setDeleteDialogOpen(false)}
        />
      ) : null}
    </div>
  );
}
