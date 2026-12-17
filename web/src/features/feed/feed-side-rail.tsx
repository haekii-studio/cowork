import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Badge, Button, Callout, Card, Skeleton } from "@haekii-studio/ui-react";
import { Icon } from "@haekii-studio/ui-react/icons";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { CatalogTypeBadge, OntologyStatusBadge } from "@/shared/ui/status-badge";

interface FeedSideRailProps {
  isAdmin: boolean;
}

export function FeedSideRail({ isAdmin }: FeedSideRailProps) {
  const statsQuery = useQuery({
    queryKey: denQueryKeys.ontologyStats,
    queryFn: () => denApi.ontology.stats(),
  });
  const recentOntologyQuery = useQuery({
    queryKey: denQueryKeys.ontologyList({ status: "verified", size: 4 }),
    queryFn: () => denApi.ontology.list({ status: "verified", size: 4 }),
  });
  const recentCatalogQuery = useQuery({
    queryKey: denQueryKeys.catalogList({ status: "verified", size: 4 }),
    queryFn: () => denApi.catalog.list({ status: "verified", size: 4 }),
  });
  const projectsQuery = useQuery({
    queryKey: denQueryKeys.projects,
    queryFn: () => denApi.projects.list(),
  });

  const stats = statsQuery.data;
  const pendingReviewCount = stats?.byStatus["needs-review"] ?? 0;

  return (
    <aside className="den-feed-rail" aria-label="워크스페이스 요약">
      <Card
        variant="outlined"
        size="s"
        header={
          <div className="den-row">
            <Icon name="grid" variant="duotone" size={15} />
            <strong>워크스페이스 현황</strong>
          </div>
        }
        footer={
          isAdmin && pendingReviewCount > 0 ? (
            <Link to="/admin/governance">
              <Button variant="plain" size="xs" end={<Icon name="arrow-right" size={13} />}>
                검토 대기 {pendingReviewCount}건 승인 큐 열기
              </Button>
            </Link>
          ) : undefined
        }
      >
        <div className="den-rail-kpi-grid" aria-busy={statsQuery.isLoading}>
          <div className="den-rail-kpi">
            <span className="den-rail-kpi-label">레이어 1 지식</span>
            {stats ? (
              <span className="den-rail-kpi-value">{stats.byStatus.verified ?? 0}</span>
            ) : (
              <Skeleton shape="text" width="36px" height="24px" />
            )}
          </div>
          <div className="den-rail-kpi">
            <span className="den-rail-kpi-label">마켓 자산</span>
            <span className="den-rail-kpi-value">{recentCatalogQuery.data?.items.length ?? 0}</span>
          </div>
          <div className="den-rail-kpi">
            <span className="den-rail-kpi-label">프로젝트</span>
            <span className="den-rail-kpi-value">{projectsQuery.data?.length ?? 0}</span>
          </div>
          {isAdmin ? (
            <div className="den-rail-kpi">
              <span className="den-rail-kpi-label">검토 대기</span>
              <div className="den-row" style={{ gap: "6px" }}>
                <span className="den-rail-kpi-value">{pendingReviewCount}</span>
                {pendingReviewCount > 0 ? (
                  <Badge color="danger" size="xs">
                    review
                  </Badge>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </Card>

      <Card
        variant="outlined"
        size="s"
        header={
          <div className="den-row">
            <Icon name="layers" variant="duotone" size={15} />
            <strong>승인된 회사 지식</strong>
          </div>
        }
        footer={
          <Link to="/ontology">
            <Button variant="plain" size="xs" end={<Icon name="arrow-right" size={13} />}>
              지식 허브 전체 보기
            </Button>
          </Link>
        }
      >
        <div className="den-stack-xs">
          {(recentOntologyQuery.data?.items ?? []).length > 0 ? (
            recentOntologyQuery.data!.items.map((item) => (
              <div key={item.id} className="den-row-between">
                <div style={{ minWidth: 0 }}>
                  <Link
                    to="/ontology/$entityKey"
                    params={{ entityKey: item.entityKey }}
                    style={{
                      color: "var(--hkui-sys-color-text-link)",
                      fontWeight: 600,
                      fontSize: "var(--hkui-sys-font-size-xs)",
                    }}
                  >
                    {item.title}
                  </Link>
                  <div className="den-mono den-muted">{item.entityKey}</div>
                </div>
                <OntologyStatusBadge status={item.status} />
              </div>
            ))
          ) : (
            <span className="den-muted">승인된 지식이 없습니다.</span>
          )}
        </div>
      </Card>

      <Card
        variant="outlined"
        size="s"
        header={
          <div className="den-row">
            <Icon name="shapes" variant="duotone" size={15} />
            <strong>추천 스킬 · MCP</strong>
          </div>
        }
        footer={
          <Link to="/catalog">
            <Button variant="plain" size="xs" end={<Icon name="arrow-right" size={13} />}>
              마켓스토어 열기
            </Button>
          </Link>
        }
      >
        <div className="den-stack-xs">
          {(recentCatalogQuery.data?.items ?? []).length > 0 ? (
            recentCatalogQuery.data!.items.map((item) => (
              <div key={item.id} className="den-row-between">
                <div style={{ minWidth: 0 }}>
                  <Link
                    to="/catalog/$itemType/$slug"
                    params={{ itemType: item.itemType, slug: item.slug }}
                    style={{
                      color: "var(--hkui-sys-color-text-link)",
                      fontWeight: 600,
                      fontSize: "var(--hkui-sys-font-size-xs)",
                    }}
                  >
                    {item.title}
                  </Link>
                  <div className="den-mono den-muted">{item.canonicalKey}</div>
                </div>
                <CatalogTypeBadge itemType={item.itemType} />
              </div>
            ))
          ) : (
            <span className="den-muted">등록된 마켓 자산이 없습니다.</span>
          )}
        </div>
      </Card>

      <Callout color="brand" variant="filled-outlined" size="s">
        <strong>로컬 에이전트 Remote MCP</strong> — Claude Code · Codex · Cursor에서{" "}
        <code className="den-mono">/mcp</code>를 연결하려면{" "}
        <Link to="/account/developer" style={{ textDecoration: "underline", fontWeight: 600 }}>
          개발자 연동 설정
        </Link>
        에서 스니펫을 복사하세요.
      </Callout>
    </aside>
  );
}
