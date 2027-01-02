import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Badge, Button, Callout, Card, Skeleton } from "@haekii-studio/ui-react";
import { Icon } from "@/shared/ui/icon";
import { fellowApi, fellowQueryKeys } from "@/shared/api/fellow-api";
import { CatalogTypeBadge, OntologyStatusBadge } from "@/shared/ui/status-badge";

interface FeedSideRailProps {
  isAdmin: boolean;
}

export function FeedSideRail({ isAdmin }: FeedSideRailProps) {
  const statsQuery = useQuery({
    queryKey: fellowQueryKeys.ontologyStats,
    queryFn: () => fellowApi.ontology.stats(),
  });
  const recentOntologyQuery = useQuery({
    queryKey: fellowQueryKeys.ontologyList({ status: "verified", size: 4 }),
    queryFn: () => fellowApi.ontology.list({ status: "verified", size: 4 }),
  });
  const recentCatalogQuery = useQuery({
    queryKey: fellowQueryKeys.catalogList({ status: "verified", size: 4 }),
    queryFn: () => fellowApi.catalog.list({ status: "verified", size: 4 }),
  });
  const catalogCountQuery = useQuery({
    queryKey: fellowQueryKeys.catalogList({ status: "verified", size: 100 }),
    queryFn: () => fellowApi.catalog.list({ status: "verified", size: 100 }),
  });
  const projectsQuery = useQuery({
    queryKey: fellowQueryKeys.projects,
    queryFn: () => fellowApi.projects.list(),
  });

  const stats = statsQuery.data;
  const pendingReviewCount = stats?.byStatus["needs-review"] ?? 0;
  const verifiedCatalogCount = catalogCountQuery.data?.items.length ?? 0;
  const hasMoreCatalog = Boolean(catalogCountQuery.data?.nextCursor);

  return (
    <aside className="fellow-feed-rail" aria-label="워크스페이스 요약">
      <Card
        variant="outlined"
        size="s"
        header={
          <div className="fellow-row">
            <Icon name="grid" variant="duotone" size={15} />
            <strong>워크스페이스 현황</strong>
          </div>
        }
        footer={
          isAdmin && pendingReviewCount > 0 ? (
            <Button
              render={<Link to="/knowledge" />}
              variant="plain"
              size="xs"
              end={<Icon name="arrow-right" size={13} />}
            >
              검토 대기 {pendingReviewCount}건 확인하기
            </Button>
          ) : undefined
        }
      >
        <div className="fellow-rail-kpi-grid" aria-busy={statsQuery.isLoading}>
          <div className="fellow-rail-kpi">
            <span className="fellow-rail-kpi-label">회사 지식</span>
            {stats ? (
              <span className="fellow-rail-kpi-value">{stats.byStatus.verified ?? 0}</span>
            ) : (
              <Skeleton shape="text" width="36px" height="24px" />
            )}
          </div>
          <div className="fellow-rail-kpi">
            <span className="fellow-rail-kpi-label">스킬 · 도구</span>
            {catalogCountQuery.isLoading ? (
              <Skeleton shape="text" width="36px" height="24px" />
            ) : (
              <span className="fellow-rail-kpi-value">
                {verifiedCatalogCount}
                {hasMoreCatalog ? "+" : ""}
              </span>
            )}
          </div>
          <div className="fellow-rail-kpi">
            <span className="fellow-rail-kpi-label">프로젝트</span>
            <span className="fellow-rail-kpi-value">{projectsQuery.data?.length ?? 0}</span>
          </div>
          {isAdmin ? (
            <div className="fellow-rail-kpi">
              <span className="fellow-rail-kpi-label">검토 대기</span>
              <div className="fellow-row" style={{ gap: "6px" }}>
                <span className="fellow-rail-kpi-value">{pendingReviewCount}</span>
                {pendingReviewCount > 0 ? (
                  <Badge color="danger" size="xs">
                    검토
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
          <div className="fellow-row">
            <Icon name="layers" variant="duotone" size={15} />
            <strong>승인된 회사 지식</strong>
          </div>
        }
        footer={
          <Button
            render={<Link to="/knowledge" />}
            variant="plain"
            size="xs"
            end={<Icon name="arrow-right" size={13} />}
          >
            지식베이스 전체 보기
          </Button>
        }
      >
        <div className="fellow-stack-xs">
          {(recentOntologyQuery.data?.items ?? []).length > 0 ? (
            recentOntologyQuery.data!.items.map((item) => (
              <div key={item.id} className="fellow-row-between">
                <div style={{ minWidth: 0 }}>
                  <Link
                    to="/knowledge"
                    search={{ key: item.entityKey }}
                    style={{
                      color: "var(--hkui-sys-color-text-link)",
                      fontWeight: 600,
                      fontSize: "var(--hkui-sys-font-size-xs)",
                    }}
                  >
                    {item.title}
                  </Link>
                  <div className="fellow-mono fellow-muted">{item.entityKey}</div>
                </div>
                <OntologyStatusBadge status={item.status} />
              </div>
            ))
          ) : (
            <span className="fellow-muted">승인된 지식이 없습니다.</span>
          )}
        </div>
      </Card>

      <Card
        variant="outlined"
        size="s"
        header={
          <div className="fellow-row">
            <Icon name="shapes" variant="duotone" size={15} />
            <strong>추천 스킬 · 도구</strong>
          </div>
        }
        footer={
          <Button
            render={<Link to="/plugins" />}
            variant="plain"
            size="xs"
            end={<Icon name="arrow-right" size={13} />}
          >
            플러그인 열기
          </Button>
        }
      >
        <div className="fellow-stack-xs">
          {(recentCatalogQuery.data?.items ?? []).length > 0 ? (
            recentCatalogQuery.data!.items.map((item) => (
              <div key={item.id} className="fellow-row-between">
                <div style={{ minWidth: 0 }}>
                  <Link
                    to="/plugins/$slug"
                    params={{ slug: item.slug }}
                    search={{ itemType: item.itemType }}
                    style={{
                      color: "var(--hkui-sys-color-text-link)",
                      fontWeight: 600,
                      fontSize: "var(--hkui-sys-font-size-xs)",
                    }}
                  >
                    {item.title}
                  </Link>
                  <div className="fellow-mono fellow-muted">{item.canonicalKey}</div>
                </div>
                <CatalogTypeBadge itemType={item.itemType} />
              </div>
            ))
          ) : (
            <span className="fellow-muted">등록된 스킬이나 도구가 없습니다.</span>
          )}
        </div>
      </Card>

      <Callout color="brand" variant="filled-outlined" size="s">
        <strong>개발 도구 연동 (MCP)</strong> — Claude Code · Codex · Cursor에 회사 지식을
        연결하려면{" "}
        <Link to="/account/developer" style={{ textDecoration: "underline", fontWeight: 600 }}>
          연동 · 토큰
        </Link>
        에서 설정 코드를 복사하세요.
      </Callout>
    </aside>
  );
}
