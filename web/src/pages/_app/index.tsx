import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Badge, Button, Callout, Card, Skeleton } from "@haekii-studio/ui-react";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { isAdminRole } from "@/shared/lib/permissions";
import { HkIcon } from "@/shared/ui/hk-icon";
import { Page } from "@/shared/ui/layout/page";
import { usePageChrome } from "@/shared/ui/layout/page-chrome";
import { CatalogTypeBadge, OntologyStatusBadge } from "@/shared/ui/status-badge";

export const Route = createFileRoute("/_app/")({
  component: OverviewPage,
});

function OverviewPage() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const { openSearch } = usePageChrome();
  const isAdmin = isAdminRole(user.role);

  const statsQuery = useQuery({
    queryKey: denQueryKeys.ontologyStats,
    queryFn: () => denApi.ontology.stats(),
  });
  const recentOntologyQuery = useQuery({
    queryKey: denQueryKeys.ontologyList({ status: "verified", size: 6 }),
    queryFn: () => denApi.ontology.list({ status: "verified", size: 6 }),
  });
  const recentCatalogQuery = useQuery({
    queryKey: denQueryKeys.catalogList({ status: "verified", size: 6 }),
    queryFn: () => denApi.catalog.list({ status: "verified", size: 6 }),
  });
  const projectsQuery = useQuery({
    queryKey: denQueryKeys.projects,
    queryFn: () => denApi.projects.list(),
  });

  const stats = statsQuery.data;
  const pendingReviewCount = stats?.byStatus["needs-review"] ?? 0;

  return (
    <Page
      crumbs={[{ label: "홈" }]}
      description="승인된 회사 지식(레이어 1)과 에이전트 스킬·MCP(레이어 2)를 탐색하고 로컬 개발자 도구와 연결합니다."
      actions={
        <Button
          variant="outlined"
          size="s"
          start={<HkIcon name="search" size={15} />}
          onClick={openSearch}
        >
          빠른 검색
        </Button>
      }
      create={
        <Link to="/catalog">
          <Button
            color="brand"
            variant="accent"
            size="s"
            start={<HkIcon name="shapes" variant="duotone" size={15} />}
          >
            마켓스토어
          </Button>
        </Link>
      }
    >
      <section className="den-grid-stats" aria-busy={statsQuery.isLoading}>
        <Card
          variant="outlined"
          size="m"
          header={<span className="den-muted">승인된 회사 지식 (레이어 1)</span>}
        >
          {stats ? (
            <div className="den-row">
              <span className="den-stat-value">{stats.byStatus.verified ?? 0}</span>
              <Badge color="success" size="s">
                verified
              </Badge>
            </div>
          ) : (
            <Skeleton shape="text" width="60px" height="32px" />
          )}
        </Card>

        <Card
          variant="outlined"
          size="m"
          header={<span className="den-muted">승인 마켓 자산 (레이어 2)</span>}
        >
          <div className="den-stat-value">{recentCatalogQuery.data?.items.length ?? 0}</div>
        </Card>

        <Card
          variant="outlined"
          size="m"
          header={<span className="den-muted">접근 가능한 프로젝트</span>}
        >
          <div className="den-stat-value">{projectsQuery.data?.length ?? 0}</div>
        </Card>

        {isAdmin ? (
          <Card
            variant="outlined"
            size="m"
            header={<span className="den-muted">검토 대기 (needs-review)</span>}
            footer={
              <Link to="/admin/governance">
                <Button variant="plain" size="xs" end={<HkIcon name="arrow-right" size={13} />}>
                  승인 큐 열기
                </Button>
              </Link>
            }
          >
            {stats ? (
              <div className="den-row">
                <span className="den-stat-value">{pendingReviewCount}</span>
                <Badge color={pendingReviewCount > 0 ? "danger" : "neutral"} size="s">
                  review
                </Badge>
              </div>
            ) : (
              <Skeleton shape="text" width="60px" height="32px" />
            )}
          </Card>
        ) : null}
      </section>

      <section className="den-grid-two">
        <Card
          variant="outlined"
          size="m"
          header={
            <div className="den-row">
              <HkIcon name="layers" variant="duotone" size={16} />
              <strong>승인된 회사 지식 · 정책</strong>
            </div>
          }
          footer={
            <Link to="/ontology">
              <Button variant="plain" size="s" end={<HkIcon name="arrow-right" size={14} />}>
                전체 지식 허브 보기
              </Button>
            </Link>
          }
        >
          <div className="den-stack-xs">
            {(recentOntologyQuery.data?.items ?? []).length > 0 ? (
              recentOntologyQuery.data!.items.map((item) => (
                <div key={item.id} className="den-row-between">
                  <div>
                    <Link
                      to="/ontology/$entityKey"
                      params={{ entityKey: item.entityKey }}
                      style={{ color: "var(--hkui-sys-color-text-link)", fontWeight: 600 }}
                    >
                      {item.title}
                    </Link>
                    <div className="den-mono den-muted">{item.entityKey}</div>
                  </div>
                  <OntologyStatusBadge status={item.status} />
                </div>
              ))
            ) : (
              <span className="den-muted">아직 승인된 레이어 1 지식이 없습니다.</span>
            )}
          </div>
        </Card>

        <Card
          variant="outlined"
          size="m"
          header={
            <div className="den-row">
              <HkIcon name="shapes" variant="duotone" size={16} />
              <strong>추천 스킬 · 승인 MCP</strong>
            </div>
          }
          footer={
            <Link to="/catalog">
              <Button variant="plain" size="s" end={<HkIcon name="arrow-right" size={14} />}>
                마켓스토어 전체 보기
              </Button>
            </Link>
          }
        >
          <div className="den-stack-xs">
            {(recentCatalogQuery.data?.items ?? []).length > 0 ? (
              recentCatalogQuery.data!.items.map((item) => (
                <div key={item.id} className="den-row-between">
                  <div>
                    <Link
                      to="/catalog/$itemType/$slug"
                      params={{ itemType: item.itemType, slug: item.slug }}
                      style={{ color: "var(--hkui-sys-color-text-link)", fontWeight: 600 }}
                    >
                      {item.title}
                    </Link>
                    <div className="den-mono den-muted">{item.canonicalKey}</div>
                  </div>
                  <CatalogTypeBadge itemType={item.itemType} />
                </div>
              ))
            ) : (
              <span className="den-muted">아직 등록된 마켓 자산이 없습니다.</span>
            )}
          </div>
        </Card>
      </section>

      <Callout color="brand" variant="filled-outlined">
        <strong>로컬 개발자 에이전트 연동</strong>
        <p>
          Claude Code · Codex · Cursor에서 Den Remote MCP(<code className="den-mono">/mcp</code>)를
          연결하려면 개인 PAT를 발급하고 프로젝트 <code className="den-mono">.mcp.json</code>{" "}
          스니펫을 복사하세요.{" "}
          <Link to="/account/developer" style={{ textDecoration: "underline", fontWeight: 600 }}>
            개발자 연동 설정 열기
          </Link>
        </p>
      </Callout>

      {isAdmin ? (
        <Card
          variant="outlined"
          size="m"
          header={
            <div className="den-row">
              <HkIcon name="shield" variant="duotone" size={16} />
              <strong>운영 · 관리 바로가기</strong>
            </div>
          }
        >
          <div className="den-row">
            <Link to="/admin/governance">
              <Button variant="outlined" size="s" start={<HkIcon name="check-circle" size={14} />}>
                승인 · YAML 시드
              </Button>
            </Link>
            <Link to="/admin/feeds">
              <Button variant="outlined" size="s" start={<HkIcon name="refresh" size={14} />}>
                피드 소스 동기화
              </Button>
            </Link>
            <Link to="/admin/projects">
              <Button variant="outlined" size="s" start={<HkIcon name="folder" size={14} />}>
                프로젝트 화이트리스트
              </Button>
            </Link>
            <Link to="/admin/users">
              <Button variant="outlined" size="s" start={<HkIcon name="users" size={14} />}>
                사용자 관리
              </Button>
            </Link>
            <Link to="/admin/audit-logs">
              <Button variant="outlined" size="s" start={<HkIcon name="history" size={14} />}>
                MCP 감사 로그
              </Button>
            </Link>
          </div>
        </Card>
      ) : null}
    </Page>
  );
}
