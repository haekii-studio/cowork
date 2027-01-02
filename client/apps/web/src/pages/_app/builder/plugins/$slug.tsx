import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Spinner,
  Tabs,
  TabsList,
  TabsTab,
  useToast,
} from "@haekii-studio/ui-react";
import {
  BuilderMobileHeader,
  countDiagnosticsBySeverity,
  formatShortSha,
  getBuilderPluginStatus,
  getDiagnosticSeverityMeta,
} from "@/features/builder";
import {
  PLUGIN_CAPABILITY_LABELS,
  PLUGIN_ITEM_TYPE_LABELS,
  PLUGIN_SOURCE_LABELS,
  PluginAgentEligibilityList,
  PluginIconTile,
  SkillRequiresBadges,
} from "@/features/plugins";
import { fellowApi, fellowQueryKeys, meQueryOptions } from "@/shared/api/fellow-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type {
  CatalogItemType,
  PluginAgentBindingsView,
  PluginPermissionMode,
} from "@/shared/api/types";
import { APP_BROWSER_PERMISSION_LIST } from "@/shared/lib/app-browser-permissions";
import { formatRelativeDate } from "@/shared/lib/format-date";
import { OAUTH_SCOPE_MAP } from "@/shared/lib/oauth-scopes";
import { hasPermission } from "@/shared/lib/permissions";
import { CodeSnippet } from "@/shared/ui/code-snippet";
import { FellowEmptyState } from "@/shared/ui/fellow-empty-state";
import { Icon } from "@/shared/ui/icon";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";

type BuilderPluginTab = "overview" | "detected" | "diagnostics" | "agents";

const VALID_ITEM_TYPES = new Set<CatalogItemType>(["app", "skill", "mcp", "guide", "bundle"]);
const VALID_TABS = new Set<BuilderPluginTab>(["overview", "detected", "diagnostics", "agents"]);

function parseItemType(value: unknown): CatalogItemType | undefined {
  return typeof value === "string" && VALID_ITEM_TYPES.has(value as CatalogItemType)
    ? (value as CatalogItemType)
    : undefined;
}

function parseTab(value: unknown): BuilderPluginTab {
  if (typeof value === "string" && VALID_TABS.has(value as BuilderPluginTab)) {
    return value as BuilderPluginTab;
  }
  // 구 ?tab=components / basic / auth / deploy 딥링크 호환
  if (value === "components") return "detected";
  if (value === "agents") return "agents";
  return "overview";
}

function formatTokenShort(tokens: number): string {
  if (tokens >= 1000) {
    const k = tokens / 1000;
    return `~${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `~${Math.max(0, Math.round(tokens))}`;
}

export const Route = createFileRoute("/_app/builder/plugins/$slug")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { tab?: BuilderPluginTab; itemType?: CatalogItemType } => ({
    tab: typeof search.tab === "string" ? parseTab(search.tab) : undefined,
    itemType: parseItemType(search.itemType),
  }),
  loaderDeps: ({ search }) => ({ itemType: search.itemType }),
  loader: ({ context, params, deps }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: fellowQueryKeys.pluginDetail(params.slug, deps.itemType),
        queryFn: () => fellowApi.plugins.get(params.slug, deps.itemType),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: fellowQueryKeys.pluginAgents(params.slug, deps.itemType),
        queryFn: () => fellowApi.plugins.listAgents(params.slug, deps.itemType),
      }),
    ]),
  component: BuilderPluginDiagnosticRoute,
});

function BuilderPluginDiagnosticRoute() {
  const { slug } = Route.useParams();
  const { tab, itemType } = Route.useSearch();
  return (
    <BuilderPluginDiagnosticContent
      key={`${slug}:${itemType ?? "auto"}`}
      slug={slug}
      activeTab={tab ?? "overview"}
      itemType={itemType}
    />
  );
}

function MetaRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="py-2.5 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 border-b border-surface/70 last:border-b-0">
      <dt className="text-[12px] text-quiet sm:w-[148px] shrink-0">{label}</dt>
      <dd
        className={`text-[13px] text-normal m-0 min-w-0 break-all ${mono ? "font-mono text-[12px]" : ""}`}
      >
        {value}
      </dd>
    </div>
  );
}

function BuilderPluginDiagnosticContent({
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
  const canManageAgents = hasPermission(user, "agents.manage");

  const [issuedOAuth, setIssuedOAuth] = useState<{
    clientId: string;
    clientSecret: string;
  } | null>(null);

  const detailQuery = useQuery({
    queryKey: fellowQueryKeys.pluginDetail(slug, itemType),
    queryFn: () => fellowApi.plugins.get(slug, itemType),
  });

  const plugin = detailQuery.data;
  const resolvedItemType = plugin?.itemType ?? itemType;

  const agentsQuery = useQuery({
    queryKey: fellowQueryKeys.pluginAgents(slug, itemType),
    queryFn: () => fellowApi.plugins.listAgents(slug, itemType),
    enabled: Boolean(plugin),
  });

  useEffect(() => {
    setTopbarMeta({
      crumbs: [
        { label: "에이전틱 빌더", to: "/builder" },
        { label: "플러그인", to: "/builder/plugins" },
        { label: plugin?.title ?? slug },
      ],
    });
    return () => setTopbarMeta(null);
  }, [plugin?.title, setTopbarMeta, slug]);

  const invalidateAll = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: fellowQueryKeys.pluginsRoot }),
      queryClient.invalidateQueries({ queryKey: fellowQueryKeys.apps }),
      queryClient.invalidateQueries({ queryKey: fellowQueryKeys.appDetail(slug) }),
      queryClient.invalidateQueries({ queryKey: fellowQueryKeys.adminNavApps }),
      queryClient.invalidateQueries({ queryKey: fellowQueryKeys.builderSources }),
    ]);

  const syncMutation = useMutation({
    mutationFn: () => fellowApi.plugins.sync(slug, resolvedItemType),
    onSuccess: (res) => {
      void invalidateAll();
      const shortSha = formatShortSha(res.commitSha);
      toast.show({
        title: `동기화를 완료했어요${shortSha ? ` (${shortSha})` : ""}.`,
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

  const refreshMcpMutation = useMutation({
    mutationFn: (serverKey?: string) =>
      fellowApi.plugins.refreshMcpTools(slug, { itemType: resolvedItemType, serverKey }),
    onSuccess: (res) => {
      void invalidateAll();
      toast.show({
        title: `MCP 도구 캐시를 새로고침했어요 (${res.totalToolCount}개).`,
        color: res.warnings.length > 0 ? "warning" : "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "MCP 도구 캐시 새로고침에 실패했어요.",
        color: "danger",
      });
    },
  });

  const approveMutation = useMutation({
    mutationFn: () => fellowApi.apps.approve(slug, { installForOrg: true }),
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
    mutationFn: () => fellowApi.apps.rejectUpdate(slug),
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

  const agentsQueryKey = fellowQueryKeys.pluginAgents(slug, itemType);

  const bindingMutation = useMutation({
    mutationFn: (vars: {
      agentId: string;
      enabled: boolean;
      permissionMode: PluginPermissionMode;
    }) =>
      fellowApi.plugins.updateAgentBinding(slug, vars.agentId, {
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
              ? { ...agent, enabled: vars.enabled, permissionMode: vars.permissionMode }
              : agent,
          ),
        });
      }
      return { prev };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(agentsQueryKey, ctx.prev);
      }
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "에이전트 연결을 바꾸지 못했어요.",
        color: "danger",
      });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: agentsQueryKey });
      void queryClient.invalidateQueries({ queryKey: fellowQueryKeys.pluginDetail(slug, itemType) });
    },
  });

  const diagnostics = useMemo(() => plugin?.sourceDiagnostics ?? [], [plugin?.sourceDiagnostics]);
  const diagCounts = useMemo(() => countDiagnosticsBySeverity(diagnostics), [diagnostics]);
  const skills = useMemo(() => plugin?.skills ?? [], [plugin?.skills]);
  const mcpServers = useMemo(() => plugin?.mcpServers ?? [], [plugin?.mcpServers]);

  const setTab = (next: BuilderPluginTab) => {
    void navigate({
      to: "/builder/plugins/$slug",
      params: { slug },
      search: { itemType: resolvedItemType, tab: next },
      replace: true,
    });
  };

  if (detailQuery.isLoading) {
    return (
      <div className="flex-1 min-h-0 flex flex-col bg-surface">
        <BuilderMobileHeader />
        <div className="flex-1 flex items-center justify-center">
          <Spinner label="플러그인 진단 정보 불러오는 중" />
        </div>
      </div>
    );
  }

  if (detailQuery.isError || !plugin) {
    return (
      <div className="flex-1 min-h-0 flex flex-col bg-surface">
        <BuilderMobileHeader />
        <div className="flex-1 flex items-center justify-center p-6">
          <FellowEmptyState
            kind="error"
            title="플러그인 정보를 불러오지 못했어요"
            description="목록으로 돌아가 다시 선택해 주세요."
            actions={
              <Button variant="outlined" size="m" render={<Link to="/builder/plugins" />}>
                목록으로
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  const statusMeta = getBuilderPluginStatus(plugin);
  const shortSha = formatShortSha(plugin.sourceCommitSha);
  const hasGitSource = Boolean(
    plugin.sourceRepoId || plugin.sourceConnectionId || plugin.sourcePublicSlug,
  );
  const isPendingInstall = plugin.installStatus === "pending_install";
  const isPendingReapproval = plugin.installStatus === "pending_reapproval";
  const pendingManifest = plugin.pendingManifest;

  const browserPermissionMap = new Map(
    APP_BROWSER_PERMISSION_LIST.map((item) => [item.permission, item.label]),
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-surface">
      <BuilderMobileHeader />

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-[820px] mx-auto px-4 md:px-6 py-6 md:py-8 pb-24 md:pb-12 flex flex-col gap-6">
          {/* 상단 읽기 전용 헤더 */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0 flex-1">
              <PluginIconTile
                slug={plugin.slug}
                title={plugin.title}
                itemType={plugin.itemType}
                iconUrl={plugin.iconUrl}
                capabilities={plugin.capabilities}
                tags={plugin.tags}
                size="md"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-[20px] leading-[26px] font-semibold tracking-[-0.025em] text-normal m-0 truncate">
                    {plugin.title}
                  </h1>
                  <Badge color="neutral" variant="filled" size="xs">
                    읽기 전용 진단
                  </Badge>
                  <span
                    className={`inline-flex items-center gap-1.5 text-[12px] whitespace-nowrap ${statusMeta.textClass}`}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: statusMeta.dotVar }}
                    />
                    {statusMeta.label}
                  </span>
                </div>
                <p className="text-[12px] font-mono text-quiet m-0 mt-1 break-all">
                  {plugin.sourceRepoFullName ?? plugin.slug}
                  {plugin.sourceBranch ? ` · ${plugin.sourceBranch}` : ""}
                  {shortSha ? ` · ${shortSha}` : ""}
                  {plugin.sourceLastSyncedAt
                    ? ` · ${formatRelativeDate(plugin.sourceLastSyncedAt)} 동기화`
                    : ""}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {isAdmin && hasGitSource ? (
                <Button
                  variant="outlined"
                  size="s"
                  loading={syncMutation.isPending}
                  start={<Icon name="refresh" size={14} />}
                  onClick={() => syncMutation.mutate()}
                >
                  지금 동기화
                </Button>
              ) : null}
              <Button
                variant="outlined"
                size="s"
                render={
                  <Link
                    to="/builder/tester"
                    search={{ slug: plugin.slug, itemType: plugin.itemType }}
                  />
                }
                start={<Icon name="workflow" size={14} />}
              >
                연결 테스트
              </Button>
              {plugin.sourceWebUrl ? (
                <Button
                  variant="plain"
                  size="s"
                  render={
                    <a href={plugin.sourceWebUrl} target="_blank" rel="noopener noreferrer" />
                  }
                  start={<Icon name="external-link" size={14} />}
                >
                  원본 저장소 열기
                </Button>
              ) : null}
              <Button
                variant="plain"
                size="s"
                render={
                  <Link
                    to="/plugins/$slug"
                    params={{ slug: plugin.slug }}
                    search={{ itemType: plugin.itemType }}
                  />
                }
              >
                플러그인 페이지
              </Button>
            </div>
          </div>

          {/* 1회성 OAuth 자격증명 표시 (승인 직후) */}
          {issuedOAuth ? (
            <div className="flex flex-col gap-2">
              <Callout color="success" size="s">
                <div className="flex items-center justify-between gap-3">
                  <strong className="text-[13px]">OAuth 2.0 SSO 클라이언트가 발급되었어요</strong>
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
                code={`FELLOW_OAUTH_CLIENT_ID=${issuedOAuth.clientId}\nFELLOW_OAUTH_CLIENT_SECRET=${issuedOAuth.clientSecret}`}
              />
            </div>
          ) : null}

          {/* 원본 끊김 경고 */}
          {plugin.sourceDisconnected ? (
            <Callout color="warning" size="s">
              <p className="m-0 text-[12.5px]">
                <strong>원본 저장소 연결이 끊어졌어요.</strong> 기존 설치·OAuth·에이전트 연결은 그대로 유지됩니다.{" "}
                {plugin.sourceDisconnectedReason ?? "소스 연결 상태를 점검해 주세요."}
              </p>
            </Callout>
          ) : null}

          {/* 승인 대기 / 보안 변경 재승인 배너 */}
          {isAdmin && (isPendingInstall || isPendingReapproval) ? (
            <Callout color={isPendingReapproval ? "danger" : "warning"} size="s">
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <strong className="text-[13px] block">
                      {isPendingReapproval
                        ? "보안 설정 변경이 감지되어 재승인이 필요해요"
                        : "신규 플러그인 승인이 필요해요"}
                    </strong>
                    <p className="text-[12px] m-0 mt-0.5">
                      {isPendingReapproval
                        ? "실행 중인 기존 설정은 유지되고 있으며, 재승인 전까지 새 설정이 반영되지 않습니다."
                        : "승인하면 워크스페이스에 활성화되며 OAuth가 필요한 경우 자격증명이 1회 발급됩니다."}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isPendingReapproval ? (
                      <Button
                        variant="outlined"
                        size="s"
                        disabled={approveMutation.isPending || rejectUpdateMutation.isPending}
                        onClick={() => rejectUpdateMutation.mutate()}
                      >
                        거절
                      </Button>
                    ) : null}
                    <Button
                      color="brand"
                      size="s"
                      loading={approveMutation.isPending}
                      onClick={() => approveMutation.mutate()}
                    >
                      {isPendingReapproval ? "변경 재승인" : "승인"}
                    </Button>
                  </div>
                </div>

                {pendingManifest ? (
                  <div className="pt-2 border-t border-[var(--hkui-sys-color-surface-border)] flex flex-col gap-1.5 text-[12px]">
                    {pendingManifest.reasons.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {pendingManifest.reasons.map((reason, idx) => (
                          <Badge key={`${idx}-${reason}`} color="warning" variant="filled" size="xs">
                            {reason}
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                    <div className="font-mono text-[11.5px] text-normal flex flex-col gap-0.5">
                      {pendingManifest.launchUrl !== plugin.launchUrl ? (
                        <span>launchUrl → {pendingManifest.launchUrl}</span>
                      ) : null}
                      {pendingManifest.mcpUrl !== plugin.mcpUrl ? (
                        <span>mcpUrl → {pendingManifest.mcpUrl ?? "(제거됨)"}</span>
                      ) : null}
                      {pendingManifest.authMode !== plugin.authMode ? (
                        <span>authMode → {pendingManifest.authMode}</span>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            </Callout>
          ) : null}

          {/* 읽기 전용 탭 */}
          <Tabs value={activeTab} onValueChange={(next) => setTab(next as BuilderPluginTab)}>
            <TabsList aria-label="플러그인 진단 탭">
              <TabsTab value="overview">개요 · 원본</TabsTab>
              <TabsTab value="detected">감지된 구성</TabsTab>
              <TabsTab value="diagnostics">
                진단 · 경고
                {diagCounts.total > 0 ? ` (${diagCounts.total})` : ""}
              </TabsTab>
              <TabsTab value="agents">에이전트 연결</TabsTab>
            </TabsList>
          </Tabs>

          {/* 탭 1: 개요 · 원본 */}
          {activeTab === "overview" ? (
            <div className="flex flex-col gap-5">
              <Callout color="info" size="s">
                <p className="m-0 text-[12.5px]">
                  이 화면은 읽기 전용입니다. 플러그인 설명·로고·화면 주소·스킬·MCP 구성을 바꾸려면 연결된 Git 저장소의 .fellow-plugin/plugin.json(또는 .fellow-plugin/marketplace.json)을 수정하고 푸시하세요.
                </p>
              </Callout>

              {plugin.description ? (
                <p className="text-[13.5px] leading-[21px] text-normal m-0 break-keep">
                  {plugin.description}
                </p>
              ) : null}

              <dl className="m-0 border-t border-b border-surface">
                <MetaRow label="원본 저장소" value={plugin.sourceRepoFullName ?? "수동/미연결"} mono />
                <MetaRow label="브랜치" value={plugin.sourceBranch ?? "-"} mono />
                <MetaRow label="저장소 내 경로" value={plugin.sourcePath ?? "/"} mono />
                <MetaRow label="커밋 SHA" value={plugin.sourceCommitSha ?? "-"} mono />
                <MetaRow
                  label="최근 동기화"
                  value={plugin.sourceLastSyncedAt ? formatRelativeDate(plugin.sourceLastSyncedAt) : "-"}
                />
                {plugin.sourcePublicSlug ? (
                  <MetaRow label="공개 소스 슬러그" value={plugin.sourcePublicSlug} mono />
                ) : null}
                <MetaRow
                  label="유형 / 출처"
                  value={`${PLUGIN_ITEM_TYPE_LABELS[plugin.itemType] ?? plugin.itemType} · ${PLUGIN_SOURCE_LABELS[plugin.sourceOrigin] ?? plugin.sourceOrigin}`}
                />
                <MetaRow label="버전" value={plugin.version} mono />
                <MetaRow label="인증 방식" value={plugin.authMode ?? "none"} mono />
              </dl>

              {plugin.capabilities.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {plugin.capabilities.map((cap) => (
                    <Badge key={cap} color="neutral" variant="filled" size="xs">
                      {PLUGIN_CAPABILITY_LABELS[cap]}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* 탭 2: 감지된 구성 (읽기 전용) */}
          {activeTab === "detected" ? (
            <div className="flex flex-col gap-6">
              {/* 화면 UI & 권한 */}
              <section className="flex flex-col gap-2">
                <h2 className="text-[14px] font-semibold text-normal m-0">화면 · OAuth 경계</h2>
                {plugin.launchUrl || plugin.adminUrl || plugin.requestedScopes.length > 0 ? (
                  <dl className="m-0 border-t border-b border-surface">
                    <MetaRow label="launchUrl" value={plugin.launchUrl ?? "-"} mono />
                    <MetaRow label="adminUrl" value={plugin.adminUrl ?? "-"} mono />
                    <MetaRow
                      label="allowedOrigins"
                      value={plugin.allowedOrigins.length > 0 ? plugin.allowedOrigins.join(", ") : "-"}
                      mono
                    />
                    <MetaRow
                      label="요청 OAuth 스코프"
                      value={
                        plugin.requestedScopes.length > 0
                          ? plugin.requestedScopes
                              .map((scope) => OAUTH_SCOPE_MAP[scope]?.label ?? scope)
                              .join(", ")
                          : "없음"
                      }
                    />
                    <MetaRow
                      label="브라우저 권한"
                      value={
                        plugin.browserPermissions.length > 0
                          ? plugin.browserPermissions
                              .map((perm) => browserPermissionMap.get(perm) ?? perm)
                              .join(", ")
                          : "없음"
                      }
                    />
                  </dl>
                ) : (
                  <p className="text-[12.5px] text-quiet m-0">감지된 화면 URL이나 OAuth 설정이 없어요.</p>
                )}
              </section>

              {/* 스킬 목록 */}
              <section className="flex flex-col gap-2">
                <h2 className="text-[14px] font-semibold text-normal m-0">
                  감지된 스킬 ({skills.length})
                </h2>
                {skills.length === 0 ? (
                  <p className="text-[12.5px] text-quiet m-0">
                    감지된 스킬 폴더(`SKILL.md`)가 없어요.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--hkui-sys-color-surface-border)] border-t border-b border-surface">
                    {skills.map((skill) => (
                      <div key={skill.slug} className="py-3 flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13.5px] font-semibold text-normal">
                            {skill.title}
                          </span>
                          <span className="text-[12px] font-mono text-quiet">{skill.slug}</span>
                          <SkillRequiresBadges requires={skill.requires ?? []} />
                        </div>
                        {skill.description ? (
                          <p className="text-[12.5px] text-quiet m-0">{skill.description}</p>
                        ) : null}
                        <p className="text-[11.5px] font-mono text-quiet m-0">
                          선로드 {formatTokenShort(skill.descriptionTokenEstimate)} · 본문{" "}
                          {formatTokenShort(skill.bodyTokenEstimate)} · 참조 파일 {skill.fileCount}개
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* 원격 MCP 목록 */}
              <section className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[14px] font-semibold text-normal m-0">
                    원격 MCP 서버 ({mcpServers.length})
                  </h2>
                  {isAdmin && mcpServers.length > 0 ? (
                    <Button
                      variant="outlined"
                      size="xs"
                      loading={refreshMcpMutation.isPending}
                      start={<Icon name="refresh" size={13} />}
                      onClick={() => refreshMcpMutation.mutate(undefined)}
                    >
                      도구 캐시 새로고침
                    </Button>
                  ) : null}
                </div>
                {mcpServers.length === 0 ? (
                  <p className="text-[12.5px] text-quiet m-0">
                    감지된 원격 MCP 서버(`http`/`sse`)가 없어요.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--hkui-sys-color-surface-border)] border-t border-b border-surface">
                    {mcpServers.map((server) => (
                      <div key={server.serverKey} className="py-3 flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13.5px] font-semibold text-normal">
                            {server.title}
                          </span>
                          <Badge color="neutral" variant="outlined" size="xs" className="font-mono">
                            {server.transport}
                          </Badge>
                          <Badge color="info" variant="filled" size="xs" className="tabular-nums">
                            도구 {server.cachedToolCount}개
                          </Badge>
                        </div>
                        <p className="text-[12px] font-mono text-quiet m-0 break-all">
                          {server.mcpUrl}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          ) : null}

          {/* 탭 3: 진단 · 경고 */}
          {activeTab === "diagnostics" ? (
            <div className="flex flex-col gap-4">
              {diagnostics.length === 0 ? (
                <FellowEmptyState
                  size="s"
                  kind="empty"
                  title="감지된 진단 경고가 없어요"
                  description=".fellow-plugin 규격·비밀키 스캔·슬러그 충돌 검사에서 문제가 발견되지 않았습니다."
                />
              ) : (
                <div className="divide-y divide-[var(--hkui-sys-color-surface-border)] border-t border-b border-surface">
                  {diagnostics.map((diag, idx) => {
                    const meta = getDiagnosticSeverityMeta(diag.severity);
                    return (
                      <div key={`${diag.code}-${idx}`} className="py-3.5 flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge color={meta.color} variant="filled" size="xs">
                            {meta.label}
                          </Badge>
                          <span className="text-[11.5px] font-mono text-quiet">{diag.code}</span>
                          {diag.label ? (
                            <span className="text-[11.5px] text-quiet">· {diag.label}</span>
                          ) : null}
                        </div>
                        <p className="text-[13px] text-normal m-0">{diag.message}</p>
                        {diag.path ? (
                          <p className="text-[12px] font-mono text-quiet m-0">경로: {diag.path}</p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          {/* 탭 4: 에이전트 연결 (런타임 운영 제어) */}
          {activeTab === "agents" ? (
            <div className="flex flex-col gap-3">
              {agentsQuery.isLoading ? (
                <div className="py-12 flex items-center justify-center">
                  <Spinner size="s" label="에이전트 목록 불러오는 중" />
                </div>
              ) : agentsQuery.data ? (
                <PluginAgentEligibilityList
                  agents={agentsQuery.data.agents}
                  skills={skills}
                  hasMcp={plugin.hasMcp || mcpServers.length > 0}
                  mcpToolCount={plugin.mcpToolCount}
                  canManage={canManageAgents && agentsQuery.data.canManage}
                  agentConnectable={agentsQuery.data.agentConnectable ?? plugin.agentConnectable ?? false}
                  onUpdateBinding={(vars) => bindingMutation.mutate(vars)}
                />
              ) : (
                <FellowEmptyState
                  size="s"
                  kind="empty"
                  title="연결 가능한 에이전트가 없어요"
                  description="에이전트가 생성되면 이곳에서 플러그인 연결과 권한 모드를 제어할 수 있어요."
                />
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
