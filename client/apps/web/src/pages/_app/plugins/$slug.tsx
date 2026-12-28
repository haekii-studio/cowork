import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Button, Callout, Spinner, useToast } from "@haekii-studio/ui-react";
import {
  formatContextTokens,
  PLUGIN_CAPABILITY_LABELS,
  PLUGIN_ITEM_TYPE_LABELS,
  PLUGIN_PERMISSION_OPTIONS,
  PLUGIN_RUNTIME_LABELS,
  PLUGIN_SOURCE_LABELS,
  PluginIconTile,
} from "@/features/plugins";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type {
  CatalogItemType,
  PluginAgentBindingsView,
  PluginPermissionMode,
} from "@/shared/api/types";
import { hasPermission } from "@/shared/lib/permissions";
import { BotAvatar } from "@/shared/ui/bot-avatar";
import { CodeSnippet } from "@/shared/ui/code-snippet";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { DestructiveConfirmDialog } from "@/shared/ui/destructive-confirm-dialog";
import {
  DocumentReader,
  type DocumentReaderFileEntry,
  type DocumentReaderRelatedLink,
} from "@/shared/ui/document-reader/document-reader";
import { buildSkillGraph } from "@/shared/ui/document-reader/skill-graph";
import { SkillGraphView } from "@/shared/ui/document-reader/skill-graph-view";
import { Icon } from "@/shared/ui/icon";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";
import { VisibilityBadge } from "@/shared/ui/status-badge";

type PluginDetailTab = "overview" | "agents" | "settings";

const SKILL_ENTRY_PATH = "SKILL.md";
const VALID_ITEM_TYPES = new Set<CatalogItemType>(["app", "skill", "mcp", "guide", "bundle"]);

function parseItemType(value: unknown): CatalogItemType | undefined {
  return typeof value === "string" && VALID_ITEM_TYPES.has(value as CatalogItemType)
    ? (value as CatalogItemType)
    : undefined;
}

function classifyReaderRole(
  relPath: string,
  isBinary: boolean,
  executable?: boolean,
): DocumentReaderFileEntry["role"] {
  const lower = relPath.toLowerCase();
  if (lower === "skill.md") return "entry";
  if (
    executable ||
    lower.startsWith("scripts/") ||
    /\.(sh|bash|zsh|ps1|mjs|cjs|js|ts|py)$/.test(lower)
  ) {
    return "script";
  }
  if (!isBinary && /\.(md|mdx|txt)$/.test(lower)) return "reference";
  return "asset";
}

function roleLabelForPath(path: string, isGuide: boolean): string {
  if (isGuide) return "상시 규칙";
  const lower = path.toLowerCase();
  if (lower === "skill.md") return "진입점 문서";
  if (lower.startsWith("playbooks/")) return "플레이북";
  if (lower.startsWith("glossary/")) return "용어집";
  if (lower.startsWith("scripts/")) return "스크립트";
  if (lower.startsWith("templates/")) return "템플릿";
  if (lower.endsWith(".md")) return "참조 지침";
  return "포함 파일";
}

export const Route = createFileRoute("/_app/plugins/$slug")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { tab?: PluginDetailTab; itemType?: CatalogItemType } => ({
    tab:
      search.tab === "agents" || search.tab === "settings" || search.tab === "overview"
        ? search.tab
        : undefined,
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
  component: PluginDetailRoute,
});

function PluginDetailRoute() {
  const { slug } = Route.useParams();
  const { tab, itemType } = Route.useSearch();
  return (
    <PluginDetailContent
      key={`${slug}:${itemType ?? "auto"}`}
      slug={slug}
      activeTab={tab ?? "overview"}
      itemType={itemType}
    />
  );
}

function PluginDetailContent({
  slug,
  activeTab,
  itemType,
}: {
  slug: string;
  activeTab: PluginDetailTab;
  itemType?: CatalogItemType;
}) {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = hasPermission(user, "apps.approve");
  const canManageAgents = hasPermission(user, "agents.manage");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { setTopbarMeta } = useWorkspaceShell();

  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const headerMenuRef = useRef<HTMLDivElement>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [issuedOAuth, setIssuedOAuth] = useState<{
    clientId: string;
    clientSecret: string;
  } | null>(null);

  // 스킬 · 가이드 문서 리더 상태
  const [docMode, setDocMode] = useState<"read" | "graph">("read");
  const [activeDocPath, setActiveDocPath] = useState<string>(SKILL_ENTRY_PATH);
  const [selectedGraphNodeId, setSelectedGraphNodeId] = useState<string>(SKILL_ENTRY_PATH);
  const [loadedFileCache, setLoadedFileCache] = useState<Record<string, string>>({});

  const detailQuery = useQuery({
    queryKey: coworkQueryKeys.pluginDetail(slug, itemType),
    queryFn: () => coworkApi.plugins.get(slug, itemType),
  });

  const agentsQuery = useQuery({
    queryKey: coworkQueryKeys.pluginAgents(slug, itemType),
    queryFn: () => coworkApi.plugins.listAgents(slug, itemType),
    enabled: activeTab === "agents" || detailQuery.isSuccess,
  });

  const plugin = detailQuery.data;
  const resolvedItemType = plugin?.itemType ?? itemType;
  const isDocPlugin = resolvedItemType === "skill" || resolvedItemType === "guide";

  useEffect(() => {
    setTopbarMeta({
      crumbs: [
        { label: "플러그인", to: "/plugins" },
        { label: plugin?.title ?? slug },
      ],
    });
    return () => setTopbarMeta(null);
  }, [plugin?.title, setTopbarMeta, slug]);

  useEffect(() => {
    if (!headerMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(event.target as Node)) {
        setHeaderMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHeaderMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [headerMenuOpen]);

  const pluginFiles = useMemo(() => plugin?.files ?? [], [plugin?.files]);
  const pluginRefs = useMemo(() => plugin?.refs ?? [], [plugin?.refs]);
  const entryPath = resolvedItemType === "guide" ? `${slug}.md` : SKILL_ENTRY_PATH;
  const resolvedDocPath =
    resolvedItemType === "guide"
      ? entryPath
      : activeDocPath === SKILL_ENTRY_PATH || pluginFiles.some((f) => f.relPath === activeDocPath)
        ? activeDocPath
        : SKILL_ENTRY_PATH;
  const isReadingSubFile = resolvedItemType === "skill" && resolvedDocPath !== SKILL_ENTRY_PATH;

  const fileQuery = useQuery({
    queryKey: coworkQueryKeys.catalogSkillFile(slug, resolvedDocPath),
    queryFn: async () => {
      const res = await coworkApi.catalog.getSkillFile(slug, resolvedDocPath);
      if (!res.isBinary && typeof res.content === "string") {
        setLoadedFileCache((prev) =>
          prev[res.relPath] === res.content ? prev : { ...prev, [res.relPath]: res.content ?? "" },
        );
      }
      return res;
    },
    enabled: Boolean(plugin && activeTab === "overview" && isReadingSubFile),
  });

  const skillGraph = useMemo(() => {
    if (!plugin || !isDocPlugin) return null;
    return buildSkillGraph({
      entryPath,
      entryTitle: plugin.title,
      entryDescription: plugin.description,
      entryMarkdown: plugin.contentBody ?? "",
      files: pluginFiles,
      loadedContents: loadedFileCache,
      ontologyRefs: pluginRefs,
    });
  }, [entryPath, isDocPlugin, loadedFileCache, plugin, pluginFiles, pluginRefs]);

  const readerFiles = useMemo<DocumentReaderFileEntry[]>(() => {
    if (!plugin || resolvedItemType !== "skill") return [];
    const entryLines = plugin.contentBody ? plugin.contentBody.split("\n").length : 0;
    const entries: DocumentReaderFileEntry[] = [
      {
        path: SKILL_ENTRY_PATH,
        label: SKILL_ENTRY_PATH,
        role: "entry",
        meta: entryLines > 0 ? `${entryLines}줄` : undefined,
      },
    ];
    for (const f of pluginFiles) {
      entries.push({
        path: f.relPath,
        label: f.relPath.split("/").pop() ?? f.relPath,
        role: classifyReaderRole(f.relPath, f.isBinary, f.executable),
        meta: f.isBinary ? `${Math.max(1, Math.round(f.sizeBytes / 1024))}KB` : `${f.lineCount}줄`,
        isBinary: f.isBinary,
      });
    }
    return entries;
  }, [plugin, pluginFiles, resolvedItemType]);

  const relatedDocLinks = useMemo<DocumentReaderRelatedLink[]>(() => {
    if (!skillGraph) return [];
    const nodeMap = new Map(skillGraph.nodes.map((n) => [n.id, n]));
    const links: DocumentReaderRelatedLink[] = [];
    const seen = new Set<string>();
    for (const edge of skillGraph.edges) {
      if (edge.from === resolvedDocPath) {
        const target = nodeMap.get(edge.to);
        if (target?.filePath && !seen.has(target.filePath)) {
          seen.add(target.filePath);
          links.push({ path: target.filePath, label: target.label, hint: edge.label });
        }
      } else if (edge.to === resolvedDocPath) {
        const source = nodeMap.get(edge.from);
        if (source?.filePath && !seen.has(source.filePath)) {
          seen.add(source.filePath);
          links.push({ path: source.filePath, label: source.label, hint: "상위 참조" });
        }
      }
    }
    return links;
  }, [resolvedDocPath, skillGraph]);

  const invalidateAll = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginsRoot }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.appDetail(slug) }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.appFavorites }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.adminNavApps }),
    ]);

  const installMutation = useMutation({
    mutationFn: () =>
      coworkApi.plugins.install(slug, { itemType: resolvedItemType, pinned: true }),
    onSuccess: (res) => {
      queryClient.setQueryData(coworkQueryKeys.pluginDetail(slug, itemType), res.plugin);
      void invalidateAll();
      if (res.oauthCredentials) {
        setIssuedOAuth(res.oauthCredentials);
      }
      toast.show({
        title: `'${res.plugin.title}' 플러그인을 워크스페이스에 추가했어요.`,
        color: "success",
      });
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
      setHeaderMenuOpen(false);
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
      setHeaderMenuOpen(false);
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

  const switchTab = (next: PluginDetailTab) => {
    void navigate({
      to: "/plugins/$slug",
      params: { slug },
      search: {
        tab: next === "overview" ? undefined : next,
        itemType,
      },
      replace: true,
    });
  };

  const copyInstallPrompt = async () => {
    if (!plugin) return;
    const text = `Cowork 플러그인에서 '${plugin.canonicalKey}' 항목을 이 프로젝트에 설치해 줘`;
    try {
      await navigator.clipboard.writeText(text);
      toast.show({ title: "설치 안내 문구를 복사했어요.", color: "success" });
    } catch {
      toast.show({ title: "클립보드 복사에 실패했어요.", color: "warning" });
    }
  };

  const contextTokensLabel = formatContextTokens(plugin?.contextTokenEstimate);
  const expandForReader = activeTab === "overview" && isDocPlugin;

  const activeDocContent = isReadingSubFile
    ? (fileQuery.data?.content ?? "")
    : (plugin?.contentBody ?? "");
  const activeDocFormat: "markdown" | "code" | "binary" = isReadingSubFile
    ? fileQuery.data?.isBinary
      ? "binary"
      : /\.(md|mdx)$/i.test(resolvedDocPath)
        ? "markdown"
        : "code"
    : "markdown";

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-surface">
      <div
        className={`${
          expandForReader ? "max-w-[1160px]" : "max-w-[700px]"
        } mx-auto px-4 md:px-6 py-5 md:py-7 pb-24 md:pb-12 flex flex-col gap-5`}
      >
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
            description="요청한 플러그인이 존재하지 않거나 삭제되었습니다."
            actions={
              <Link to="/plugins" className="cowork-btn-secondary h-9 px-3.5">
                플러그인 목록으로
              </Link>
            }
          />
        ) : (
          <>
            {/* 헤더 (P-2) */}
            <header className="flex items-start justify-between gap-4">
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
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-success-quiet text-success-on-quiet text-[12px] font-medium whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--hkui-sys-color-success-fill-loud)]" />
                    사용 중
                  </span>
                ) : plugin.installStatus === "pending_reapproval" ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-danger-quiet text-danger-on-quiet text-[12px] font-medium whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--hkui-sys-color-danger-fill-loud)]" />
                    재승인 필요
                  </span>
                ) : plugin.installStatus === "pending_install" ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-warning-quiet text-warning-on-quiet text-[12px] font-medium whitespace-nowrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--hkui-sys-color-warning-fill-loud)]" />
                    승인 대기
                  </span>
                ) : isAdmin ? (
                  <button
                    type="button"
                    disabled={installMutation.isPending}
                    className="h-8 px-3.5 rounded-full bg-brand text-brand-on-loud text-[12.5px] font-medium hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    onClick={() => installMutation.mutate()}
                  >
                    {installMutation.isPending ? "추가 중..." : "+ 추가"}
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-lowered text-quiet text-[12px] font-medium whitespace-nowrap">
                    미설치
                  </span>
                )}

                <div ref={headerMenuRef} className="relative">
                  <button
                    type="button"
                    aria-label="플러그인 메뉴"
                    aria-haspopup="menu"
                    aria-expanded={headerMenuOpen}
                    className="w-8 h-8 rounded-[6px] hover:bg-surface-lowered flex items-center justify-center text-quiet hover:text-normal transition-colors cursor-pointer"
                    onClick={() => setHeaderMenuOpen((prev) => !prev)}
                  >
                    <Icon name="menu-dots-vertical" variant="solid" size={15} />
                  </button>

                  {headerMenuOpen ? (
                    <div
                      className="cowork-menu-popover absolute right-0 top-9 z-40 min-w-[172px]"
                      role="menu"
                    >
                      {plugin.hasUi && plugin.installed ? (
                        <Link
                          to="/apps/$slug"
                          params={{ slug: plugin.slug }}
                          className="cowork-menu-item"
                          role="menuitem"
                          onClick={() => setHeaderMenuOpen(false)}
                        >
                          <Icon name="external-link" size={15} className="text-quiet" />
                          <span>플러그인 열기</span>
                        </Link>
                      ) : null}
                      {plugin.hasUi && plugin.installed ? (
                        <button
                          type="button"
                          className="cowork-menu-item"
                          role="menuitem"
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
                      <button
                        type="button"
                        className="cowork-menu-item"
                        role="menuitem"
                        onClick={() => {
                          setHeaderMenuOpen(false);
                          void copyInstallPrompt();
                        }}
                      >
                        <Icon name="copy" size={15} className="text-quiet" />
                        <span>설치 안내 복사</span>
                      </button>
                      {isAdmin && plugin.installed ? (
                        <>
                          <div className="h-px bg-[var(--hkui-sys-color-surface-border)] my-1 mx-1.5" />
                          <button
                            type="button"
                            className="cowork-menu-item"
                            data-danger=""
                            role="menuitem"
                            onClick={() => uninstallMutation.mutate()}
                          >
                            <Icon name="close" size={15} />
                            <span>설치 해제</span>
                          </button>
                        </>
                      ) : null}
                      {isAdmin ? (
                        <button
                          type="button"
                          className="cowork-menu-item"
                          data-danger=""
                          role="menuitem"
                          onClick={() => {
                            setHeaderMenuOpen(false);
                            setDeleteDialogOpen(true);
                          }}
                        >
                          <Icon name="trash" size={15} />
                          <span>플러그인 삭제</span>
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
            </header>

            {/* 1줄 인라인 상태 메타 (박스 없음) */}
            <div className="flex items-center justify-between gap-4 text-[12px] text-quiet pb-1">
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
                {contextTokensLabel ?? `v${plugin.version}`}
              </span>
            </div>

            {/* 1회성 OAuth 자격증명 표시 */}
            {issuedOAuth ? (
              <div className="flex flex-col gap-2">
                <Callout color="success" size="s">
                  <div className="flex items-center justify-between gap-3">
                    <strong className="text-[13px]">
                      OAuth 2.0 SSO 클라이언트가 발급되었어요
                    </strong>
                    <button
                      type="button"
                      className="text-[12px] font-medium hover:underline cursor-pointer"
                      onClick={() => setIssuedOAuth(null)}
                    >
                      닫기
                    </button>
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

            {/* 슬림 언더라인 탭 */}
            <nav
              className="flex items-center gap-5 border-b border-surface"
              role="tablist"
              aria-label="플러그인 상세 탭"
            >
              {(
                [
                  { id: "overview", label: "개요" },
                  { id: "agents", label: "연결된 에이전트" },
                  { id: "settings", label: "설정" },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`pb-2.5 border-b-2 text-[13px] font-medium transition-colors cursor-pointer ${
                      active
                        ? "border-[var(--hkui-sys-color-brand-fill-loud)] text-normal"
                        : "border-transparent text-quiet hover:text-normal"
                    }`}
                    onClick={() => switchTab(tab.id)}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>

            {/* 탭 1: 개요 */}
            {activeTab === "overview" ? (
              <div className="flex flex-col gap-6">
                {/* 빠른 실행 바 (화면 제공 플러그인) */}
                {plugin.hasUi && plugin.installed ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to="/apps/$slug"
                      params={{ slug: plugin.slug }}
                      className="h-9 px-4 rounded-[8px] bg-brand text-brand-on-loud text-[13px] font-medium inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity"
                    >
                      <Icon name="external-link" size={14} />
                      <span>플러그인 열기</span>
                    </Link>
                    <button
                      type="button"
                      disabled={favoriteMutation.isPending}
                      className="cowork-btn-secondary h-9 px-3.5 inline-flex items-center gap-1.5"
                      onClick={() => favoriteMutation.mutate(plugin.favorited)}
                    >
                      <Icon
                        name="star"
                        variant={plugin.favorited ? "solid" : "linear"}
                        size={14}
                      />
                      <span>{plugin.favorited ? "즐겨찾기됨" : "즐겨찾기"}</span>
                    </button>
                  </div>
                ) : null}

                {/* 스킬 · 가이드 문서 리더 + 관계 그래프 */}
                {isDocPlugin ? (
                  <section className="flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="text-[13.5px] font-semibold text-normal m-0">
                        {docMode === "read" ? "문서" : "연결 구조"}
                      </h2>
                      <div className="inline-flex items-center p-0.5 rounded-full bg-surface-lowered">
                        <button
                          type="button"
                          className={`px-3 py-1 rounded-full text-[12px] font-medium cursor-pointer transition-colors ${
                            docMode === "read"
                              ? "bg-surface text-normal shadow-sm"
                              : "text-quiet hover:text-normal"
                          }`}
                          onClick={() => setDocMode("read")}
                        >
                          문서 읽기
                        </button>
                        <button
                          type="button"
                          className={`px-3 py-1 rounded-full text-[12px] font-medium cursor-pointer transition-colors ${
                            docMode === "graph"
                              ? "bg-surface text-normal shadow-sm"
                              : "text-quiet hover:text-normal"
                          }`}
                          onClick={() => {
                            setSelectedGraphNodeId(resolvedDocPath);
                            setDocMode("graph");
                          }}
                        >
                          연결 구조{pluginFiles.length > 0 ? ` (${pluginFiles.length + 1})` : ""}
                        </button>
                      </div>
                    </div>

                    {docMode === "read" ? (
                      <DocumentReader
                        collectionTitle={plugin.slug}
                        activePath={resolvedDocPath}
                        activeRoleLabel={roleLabelForPath(
                          resolvedDocPath,
                          resolvedItemType === "guide",
                        )}
                        content={activeDocContent}
                        contentFormat={activeDocFormat}
                        loading={isReadingSubFile && fileQuery.isLoading}
                        binaryMeta={
                          isReadingSubFile && fileQuery.data?.isBinary
                            ? {
                                mimeType: fileQuery.data.mimeType,
                                sizeBytes: fileQuery.data.sizeBytes,
                                downloadUrl: fileQuery.data.downloadUrl,
                              }
                            : null
                        }
                        downloadUrl={isReadingSubFile ? fileQuery.data?.downloadUrl ?? null : null}
                        files={readerFiles}
                        onSelectFile={(nextPath) => {
                          setActiveDocPath(nextPath);
                          setSelectedGraphNodeId(nextPath);
                        }}
                        relatedFiles={relatedDocLinks}
                        ontologyRefs={pluginRefs}
                        inspectorFooter={
                          <Button
                            type="button"
                            variant="filled"
                            size="s"
                            start={<Icon name="copy" size={14} />}
                            onClick={() => void copyInstallPrompt()}
                          >
                            설치 안내 복사
                          </Button>
                        }
                      />
                    ) : skillGraph ? (
                      <SkillGraphView
                        graph={skillGraph}
                        selectedNodeId={selectedGraphNodeId}
                        onSelectNode={setSelectedGraphNodeId}
                        onOpenFileInReader={(filePath) => {
                          setActiveDocPath(filePath);
                          setSelectedGraphNodeId(filePath);
                          setDocMode("read");
                        }}
                      />
                    ) : null}
                  </section>
                ) : null}

                {/* 핵심 메타 (오픈 2열 키-값 행) */}
                <section className="flex flex-col gap-2">
                  <h2 className="text-[13px] font-semibold text-normal m-0">정보</h2>
                  <dl className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 m-0">
                    <div className="py-2.5 flex items-center justify-between gap-4 text-[13px]">
                      <dt className="text-quiet">유형</dt>
                      <dd className="m-0 text-normal font-medium">
                        {PLUGIN_ITEM_TYPE_LABELS[plugin.itemType]} ·{" "}
                        {PLUGIN_RUNTIME_LABELS[plugin.runtime] ?? plugin.runtime}
                      </dd>
                    </div>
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
                            <span
                              key={cap}
                              className="inline-flex items-center h-5 px-2 rounded-full bg-surface-lowered text-[11.5px] font-medium text-normal"
                            >
                              {PLUGIN_CAPABILITY_LABELS[cap]}
                            </span>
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
                    {plugin.requestedScopes.length > 0 ? (
                      <div className="py-2.5 flex items-start justify-between gap-4 text-[13px]">
                        <dt className="text-quiet shrink-0">요청 스코프</dt>
                        <dd className="m-0 font-mono text-[12px] text-normal text-right break-all">
                          {plugin.requestedScopes.join(", ")}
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

                {/* 추천 팩 하위 구성 */}
                {plugin.itemType === "bundle" && plugin.bundleMembers.length > 0 ? (
                  <section className="flex flex-col gap-2">
                    <h2 className="text-[13px] font-semibold text-normal m-0">
                      포함된 플러그인 ({plugin.bundleMembers.length})
                    </h2>
                    <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70">
                      {plugin.bundleMembers.map((member) => (
                        <Link
                          key={member.canonicalKey}
                          to="/plugins/$slug"
                          params={{ slug: member.slug }}
                          search={{ itemType: member.itemType }}
                          className="py-2.5 flex items-center gap-3 group"
                        >
                          <PluginIconTile
                            slug={member.slug}
                            title={member.title}
                            itemType={member.itemType}
                            iconUrl={member.iconUrl}
                            tags={member.tags}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[13.5px] font-medium text-normal truncate group-hover:underline m-0">
                              {member.title}
                            </p>
                            <p className="text-[12px] text-quiet truncate m-0">
                              {member.description}
                            </p>
                          </div>
                        </Link>
                      ))}
                    </div>
                  </section>
                ) : null}

                {/* 온톨로지 참조 */}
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

            {/* 탭 2: 연결된 에이전트 (P-2 핵심) */}
            {activeTab === "agents" ? (
              <div className="flex flex-col gap-4">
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
                        <Link to="/admin/agents" className="cowork-btn-secondary h-9 px-3.5">
                          에이전트 관리
                        </Link>
                      ) : null
                    }
                  />
                ) : (
                  <>
                    <section
                      aria-label="에이전트 연결 목록"
                      className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70"
                    >
                      {agentsQuery.data.agents.map((agent) => {
                        const canManage = agentsQuery.data!.canManage;
                        return (
                          <div
                            key={agent.agentId}
                            className="py-3.5 flex items-center justify-between gap-4"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <BotAvatar
                                shape={agent.avatarShape}
                                color={agent.avatarColor}
                                avatarStyle={agent.avatarStyle}
                                avatarUrl={agent.avatarUrl}
                                dominantColor={agent.avatarDominantColor}
                                name={agent.name}
                                size="s"
                                className="!w-8 !h-8 !rounded-[9px]"
                              />
                              <div className="min-w-0">
                                <p className="text-[13.5px] font-medium text-normal truncate m-0">
                                  {agent.name}
                                </p>
                                {agent.handle ? (
                                  <p className="text-[12px] font-mono text-quiet truncate m-0">
                                    {agent.handle.startsWith("@")
                                      ? agent.handle
                                      : `@${agent.handle}`}
                                  </p>
                                ) : agent.description ? (
                                  <p className="text-[12px] text-quiet truncate m-0">
                                    {agent.description}
                                  </p>
                                ) : null}
                              </div>
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              <select
                                aria-label={`${agent.name} 권한`}
                                value={agent.permissionMode}
                                disabled={!canManage}
                                onChange={(e) =>
                                  bindingMutation.mutate({
                                    agentId: agent.agentId,
                                    enabled: agent.enabled,
                                    permissionMode: e.target.value as PluginPermissionMode,
                                  })
                                }
                                className="h-8 pl-2.5 pr-7 rounded-[8px] bg-surface-lowered border border-transparent hover:border-surface text-[12px] text-normal focus:outline-none focus:ring-2 focus:ring-[var(--hkui-sys-color-focus)] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                              >
                                {PLUGIN_PERMISSION_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>

                              <button
                                type="button"
                                role="switch"
                                aria-checked={agent.enabled}
                                aria-label={`${agent.name} 연결 전환`}
                                disabled={!canManage}
                                onClick={() =>
                                  bindingMutation.mutate({
                                    agentId: agent.agentId,
                                    enabled: !agent.enabled,
                                    permissionMode: agent.permissionMode,
                                  })
                                }
                                className={`w-9 h-5 rounded-full p-0.5 flex items-center transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                                  agent.enabled
                                    ? "bg-brand justify-end"
                                    : "bg-[var(--hkui-sys-color-neutral-border-normal)] justify-start"
                                }`}
                              >
                                <span className="w-4 h-4 rounded-full bg-surface block" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </section>

                    <p className="text-[12px] text-quiet pt-1 m-0">
                      쓰기 작업은 기본적으로 대화방 승인 카드를 거쳐 실행됩니다.
                    </p>
                  </>
                )}
              </div>
            ) : null}

            {/* 탭 3: 설정 */}
            {activeTab === "settings" ? (
              <div className="flex flex-col gap-5">
                {/* 원본 연결 끊김 경고 */}
                {plugin.sourceDisconnected ? (
                  <Callout color="warning" size="s">
                    <strong>원본 Git 연결 끊김 경고</strong>
                    <p className="m-0 mt-0.5">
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
                    color={
                      plugin.installStatus === "pending_reapproval" ? "danger" : "warning"
                    }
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
                          : "Origin 또는 OAuth 스코프 설정을 확인한 뒤 워크스페이스에 활성화해 주세요."}
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={approveMutation.isPending}
                          className="h-8 px-3.5 rounded-[8px] bg-brand text-brand-on-loud text-[12.5px] font-medium hover:opacity-90 cursor-pointer disabled:opacity-50"
                          onClick={() => approveMutation.mutate()}
                        >
                          {plugin.installStatus === "pending_reapproval"
                            ? "변경 재승인 및 반영"
                            : "설치 · SSO 활성화"}
                        </button>
                        {plugin.installStatus === "pending_reapproval" ? (
                          <button
                            type="button"
                            disabled={rejectUpdateMutation.isPending}
                            className="cowork-btn-secondary h-8 px-3.5"
                            onClick={() => rejectUpdateMutation.mutate()}
                          >
                            변경 거절
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </Callout>
                ) : null}

                {/* 관리 바로가기 */}
                <section className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70">
                  {plugin.adminUrl && isAdmin ? (
                    <div className="py-3.5 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-[13.5px] font-medium text-normal m-0">
                          플러그인 관리 화면
                        </p>
                        <p className="text-[12px] text-quiet m-0 mt-0.5">
                          외부 제품이 제공하는 전용 설정 화면을 엽니다.
                        </p>
                      </div>
                      <Link
                        to="/admin/apps/$slug"
                        params={{ slug: plugin.slug }}
                        className="cowork-btn-secondary h-8 px-3 shrink-0"
                      >
                        관리 열기
                      </Link>
                    </div>
                  ) : null}

                  {isAdmin ? (
                    <div className="py-3.5 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-[13.5px] font-medium text-normal m-0">
                          Git 동기화 관리
                        </p>
                        <p className="text-[12px] text-quiet m-0 mt-0.5">
                          연결된 저장소와 웹훅 동기화 상태를 확인합니다.
                        </p>
                      </div>
                      <Link to="/admin/git" className="cowork-btn-secondary h-8 px-3 shrink-0">
                        Git 연동
                      </Link>
                    </div>
                  ) : null}

                  {plugin.homepageUrl ? (
                    <div className="py-3.5 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-[13.5px] font-medium text-normal m-0">원본 저장소</p>
                        <p className="text-[12px] text-quiet font-mono m-0 mt-0.5 truncate max-w-[360px]">
                          {plugin.homepageUrl}
                        </p>
                      </div>
                      <a
                        href={plugin.homepageUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="cowork-btn-secondary h-8 px-3 shrink-0"
                      >
                        열기
                      </a>
                    </div>
                  ) : null}

                  {isAdmin && plugin.installed ? (
                    <div className="py-3.5 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-[13.5px] font-medium text-normal m-0">설치 해제</p>
                        <p className="text-[12px] text-quiet m-0 mt-0.5">
                          워크스페이스 사이드바 노출과 기본 설치 상태를 해제합니다.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={uninstallMutation.isPending}
                        className="cowork-btn-secondary h-8 px-3 shrink-0"
                        onClick={() => uninstallMutation.mutate()}
                      >
                        {uninstallMutation.isPending ? "해제 중..." : "설치 해제"}
                      </button>
                    </div>
                  ) : null}

                  {isAdmin ? (
                    <div className="py-3.5 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-[13.5px] font-medium text-danger m-0">플러그인 삭제</p>
                        <p className="text-[12px] text-quiet m-0 mt-0.5">
                          목록에서 영구 제거합니다. 원본 Git에 남아 있으면 다음 동기화 때 다시 감지됩니다.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="h-8 px-3 rounded-[8px] bg-danger-quiet text-danger-on-quiet text-[12.5px] font-medium hover:opacity-90 shrink-0 cursor-pointer"
                        onClick={() => setDeleteDialogOpen(true)}
                      >
                        삭제
                      </button>
                    </div>
                  ) : null}
                </section>

                {!isAdmin ? (
                  <p className="text-[12.5px] text-quiet m-0">
                    플러그인 설치·삭제 및 보안 승인 설정은 워크스페이스 관리자만 변경할 수 있어요.
                  </p>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>

      {isAdmin && plugin ? (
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
