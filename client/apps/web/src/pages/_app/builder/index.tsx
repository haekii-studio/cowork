import { useEffect, useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Badge, Button, Spinner } from "@haekii-studio/ui-react";
import {
  BuilderMobileHeader,
  countDiagnosticsBySeverity,
  formatShortSha,
  getBuilderCapabilitySummary,
  getBuilderPluginStatus,
} from "@/features/builder";
import { PluginIconTile } from "@/features/plugins";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { canViewBuilderSources } from "@/shared/lib/permissions";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";

export const Route = createFileRoute("/_app/builder/")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: coworkQueryKeys.plugins({ source: "all", capability: "all" }),
      queryFn: () => coworkApi.plugins.list({ source: "all", capability: "all" }),
    }),
  component: BuilderHomePage,
});

function BuilderHomePage() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const { setTopbarMeta } = useWorkspaceShell();
  const canViewSources = canViewBuilderSources(user);

  useEffect(() => {
    setTopbarMeta({
      crumbs: [{ label: "에이전틱 빌더", to: "/builder" }, { label: "홈" }],
    });
    return () => setTopbarMeta(null);
  }, [setTopbarMeta]);

  const pluginsQuery = useQuery({
    queryKey: coworkQueryKeys.plugins({ source: "all", capability: "all" }),
    queryFn: () => coworkApi.plugins.list({ source: "all", capability: "all" }),
  });

  const recentPlugins = useMemo(() => {
    const items = pluginsQuery.data?.items ?? [];
    return [...items]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 5);
  }, [pluginsQuery.data?.items]);

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-surface">
      <BuilderMobileHeader />

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-[720px] mx-auto px-4 md:px-6 py-7 md:py-9 pb-24 md:pb-12 flex flex-col gap-9">
          <section className="flex flex-col gap-1.5">
            <h1 className="text-[22px] leading-[28px] font-semibold tracking-[-0.025em] text-normal m-0">
              안녕하세요, {user.displayName}님
            </h1>
            <p className="text-[13.5px] text-quiet m-0">
              Git 저장소를 소스로 연결해 플러그인을 동기화하고, 로컬 에이전트 연결과 진단 상태를 점검하세요.
            </p>
          </section>

          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h2 className="text-[13.5px] font-semibold text-normal m-0">최근 동기화된 플러그인</h2>
              <Link
                to="/builder/plugins"
                className="text-[12px] text-quiet hover:text-normal transition-colors"
              >
                모두 보기
              </Link>
            </div>

            {pluginsQuery.isLoading ? (
              <div className="py-10 flex items-center justify-center border-t border-b border-surface">
                <Spinner size="s" label="최근 플러그인 불러오는 중" />
              </div>
            ) : recentPlugins.length === 0 ? (
              <div className="py-6 border-t border-b border-surface">
                <CoworkEmptyState
                  size="s"
                  kind="empty"
                  title="아직 동기화된 플러그인이 없어요"
                  description={
                    canViewSources
                      ? "소스 연결에서 GitHub · GitLab · Gitea 저장소나 공개 URL을 연결해 보세요."
                      : "로컬 에이전트를 연결하거나 관리자가 Git 저장소를 동기화하면 이곳에 표시됩니다."
                  }
                  actions={
                    canViewSources ? (
                      <Button
                        color="brand"
                        size="m"
                        render={<Link to="/builder/sources" />}
                        start={<Icon name="git-branch" size={14} />}
                      >
                        소스 연결하기
                      </Button>
                    ) : (
                      <Button
                        variant="outlined"
                        size="m"
                        render={<Link to="/builder/docs/local-agents" />}
                        start={<Icon name="plug" size={14} />}
                      >
                        로컬 에이전트 가이드
                      </Button>
                    )
                  }
                />
              </div>
            ) : (
              <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
                {recentPlugins.map((plugin) => {
                  const statusMeta = getBuilderPluginStatus(plugin);
                  const shortSha = formatShortSha(plugin.sourceCommitSha);
                  const diagCounts = countDiagnosticsBySeverity(plugin.sourceDiagnostics);
                  return (
                    <Link
                      key={plugin.canonicalKey}
                      to="/builder/plugins/$slug"
                      params={{ slug: plugin.slug }}
                      search={{ itemType: plugin.itemType, tab: "overview" }}
                      className="py-3.5 flex items-center justify-between gap-4 hover:bg-surface-lowered/60 -mx-2 px-2 rounded-field transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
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
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-[13.5px] font-semibold text-normal truncate m-0">
                              {plugin.title}
                            </p>
                            {diagCounts.error + diagCounts.warning > 0 ? (
                              <Badge
                                color={diagCounts.error > 0 ? "danger" : "warning"}
                                variant="filled"
                                size="xs"
                                className="tabular-nums shrink-0"
                              >
                                경고 {diagCounts.error + diagCounts.warning}
                              </Badge>
                            ) : null}
                          </div>
                          <p className="text-[12px] text-quiet truncate m-0 mt-0.5">
                            {getBuilderCapabilitySummary(plugin)}
                            {plugin.sourceRepoFullName ? ` · ${plugin.sourceRepoFullName}` : ""}
                            {shortSha ? ` · ${shortSha}` : ""}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1.5 text-[12px] shrink-0 whitespace-nowrap ${statusMeta.textClass}`}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: statusMeta.dotVar }}
                        />
                        {statusMeta.label}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="text-[13.5px] font-semibold text-normal m-0">시작하기</h2>
            <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70">
              {canViewSources ? (
                <Link
                  to="/builder/sources"
                  className="py-3.5 flex items-center justify-between gap-4 group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-[10px] bg-surface-lowered flex items-center justify-center text-normal shrink-0">
                      <Icon name="git-branch" variant="duotone" size={16} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-medium text-normal group-hover:underline m-0">
                        Git 소스 연결
                      </p>
                      <p className="text-[12px] text-quiet truncate m-0 mt-0.5">
                        GitHub · GitLab · Gitea 다중 연결, 후보 저장소 활성화, 공개 URL 구독을 관리합니다.
                      </p>
                    </div>
                  </div>
                  <Icon name="chevron-right" size={16} className="text-quiet shrink-0" />
                </Link>
              ) : null}

              <Link
                to="/builder/docs/local-agents"
                className="py-3.5 flex items-center justify-between gap-4 group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-[10px] bg-surface-lowered flex items-center justify-center text-normal shrink-0">
                    <Icon name="plug" variant="duotone" size={16} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-medium text-normal group-hover:underline m-0">
                      로컬 에이전트 연결 · 규격 가이드
                    </p>
                    <p className="text-[12px] text-quiet truncate m-0 mt-0.5">
                      읽기 전용 토큰 발급부터 규격 파일 작성, MCP 연결 방법까지 안내합니다.
                    </p>
                  </div>
                </div>
                <Icon name="chevron-right" size={16} className="text-quiet shrink-0" />
              </Link>

              <Link
                to="/builder/tester"
                className="py-3.5 flex items-center justify-between gap-4 group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-[10px] bg-surface-lowered flex items-center justify-center text-normal shrink-0">
                    <Icon name="workflow" variant="duotone" size={16} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-medium text-normal group-hover:underline m-0">
                      연결 테스트 실행
                    </p>
                    <p className="text-[12px] text-quiet truncate m-0 mt-0.5">
                      동기화된 도구 응답과 권한 설정을 바로 점검합니다.
                    </p>
                  </div>
                </div>
                <Icon name="chevron-right" size={16} className="text-quiet shrink-0" />
              </Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
