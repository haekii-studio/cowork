import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Spinner,
  Table,
  Tabs,
  TabsList,
  TabsTab,
} from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { DocumentReader } from "@/shared/ui/document-reader/document-reader";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import { FlatSection } from "@/shared/ui/layout/settings-page";
import { OntologyStatusBadge } from "@/shared/ui/status-badge";
import { StructuredAttributesView } from "@/shared/ui/structured-attributes";

const ASSET_TYPE_LABELS: Record<string, string> = {
  app: "업무 앱",
  guide: "상시 규칙",
  skill: "스킬",
  mcp: "MCP",
  bundle: "추천 팩",
  feed_source: "공개 피드",
};

export const Route = createFileRoute("/_app/ontology/$entityKey")({
  loader: ({ context, params }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: coworkQueryKeys.ontologyDetail(params.entityKey),
      queryFn: () => coworkApi.ontology.get(params.entityKey),
    }),
  component: OntologyReadOnlyDetailPage,
});

function OntologyReadOnlyDetailPage() {
  const { entityKey } = Route.useParams();
  const [tab, setTab] = useState("attributes");

  const detailQuery = useQuery({
    queryKey: coworkQueryKeys.ontologyDetail(entityKey),
    queryFn: () => coworkApi.ontology.get(entityKey),
  });

  const impactQuery = useQuery({
    queryKey: coworkQueryKeys.ontologyImpact(entityKey),
    queryFn: () => coworkApi.ontology.impact(entityKey),
    enabled: tab === "impact",
  });

  const entity = detailQuery.data;

  return (
    <Page
      crumbs={[
        { label: "온톨로지", to: "/ontology" },
        { label: entity?.title ?? entityKey },
      ]}
      maxWidth={1280}
      views={
        entity ? (
          <Tabs
            label="온톨로지 상세 보기"
            variant="plain"
            size="m"
            value={tab}
            onValueChange={setTab}
          >
            <TabsList>
              <TabsTab value="attributes">속성 · 문서</TabsTab>
              <TabsTab value="relations">
                연결 관계 ({entity.outgoingRelations.length + entity.incomingRelations.length})
              </TabsTab>
              <TabsTab value="impact">영향도 분석</TabsTab>
            </TabsList>
          </Tabs>
        ) : null
      }
      tools={
        entity ? (
          <div className="cowork-row" style={{ gap: "8px" }}>
            <span className="cowork-mono cowork-muted">{entity.entityKey}</span>
            <OntologyStatusBadge status={entity.status} />
            <Badge variant="outlined" size="xs">
              Git 읽기 전용
            </Badge>
          </div>
        ) : null
      }
    >
      {detailQuery.isLoading ? (
        <div className="cowork-row" style={{ justifyContent: "center", padding: "64px 0" }}>
          <Spinner label="엔티티 상세 불러오는 중" />
        </div>
      ) : !entity ? (
        <CoworkEmptyState
          kind="not-found"
          title="온톨로지 엔티티를 찾을 수 없습니다"
          description={`'${entityKey}' 항목이 존재하지 않거나 동기화에서 제외되었습니다.`}
          actions={
            <Button
              render={<Link to="/ontology" />}
              variant="outlined"
              size="s"
              start={<Icon name="arrow-left" size={14} />}
            >
              목록으로 돌아가기
            </Button>
          }
        />
      ) : (
        <div className="cowork-stack-m">
          {entity.summary ? <p className="cowork-page-caption">{entity.summary}</p> : null}

          {tab === "attributes" ? (
            <div className="cowork-flat-stack">
              {typeof entity.attributes.documentation === "string" &&
              entity.attributes.documentation.trim() ? (
                <DocumentReader
                  key={entity.entityKey}
                  collectionTitle="ontology"
                  activePath={`${entity.entityKey}.md`}
                  activeRoleLabel="온톨로지 문서"
                  content={entity.attributes.documentation}
                  contentFormat={
                    /<[a-z][\s\S]*>/i.test(entity.attributes.documentation) ? "html" : "markdown"
                  }
                  ontologyRefs={[
                    ...entity.outgoingRelations.map((r) => ({
                      targetEntityKey: r.toEntityKey,
                      refField: r.relationType,
                    })),
                    ...entity.incomingRelations.map((r) => ({
                      targetEntityKey: r.fromEntityKey,
                      refField: `참조됨 · ${r.relationType}`,
                    })),
                  ]}
                />
              ) : null}

              <FlatSection
                title="구조화 속성"
                description="이 데이터는 사내 Git 저장소(ontology/ · map/)에서 동기화됩니다. 수정은 원본 Git 저장소의 PR로 진행하세요."
              >
                <StructuredAttributesView
                  attributes={entity.attributes}
                  excludeKeys={["documentation"]}
                />
              </FlatSection>
            </div>
          ) : null}

          {tab === "relations" ? (
            <div className="cowork-flat-stack">
              <FlatSection title="참조하는 대상 (Outgoing)">
                {entity.outgoingRelations.length === 0 ? (
                  <div className="cowork-muted">참조하는 레이어 1 엔티티가 없습니다.</div>
                ) : (
                  <div className="cowork-stack-xs">
                    {entity.outgoingRelations.map((rel) => (
                      <div
                        key={`${rel.toEntityKey}-${rel.sourceField}`}
                        className="cowork-row-between"
                      >
                        <Link
                          to="/ontology/$entityKey"
                          params={{ entityKey: rel.toEntityKey }}
                          className="cowork-mono"
                          style={{ color: "var(--hkui-sys-color-text-link)" }}
                        >
                          {rel.toEntityKey}
                        </Link>
                        <Badge variant="outlined" size="xs">
                          {rel.relationType} ({rel.sourceField})
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </FlatSection>

              <FlatSection title="이 항목을 참조함 (Incoming)">
                {entity.incomingRelations.length === 0 ? (
                  <div className="cowork-muted">이 항목을 참조하는 엔티티가 없습니다.</div>
                ) : (
                  <div className="cowork-stack-xs">
                    {entity.incomingRelations.map((rel) => (
                      <div
                        key={`${rel.fromEntityKey}-${rel.sourceField}`}
                        className="cowork-row-between"
                      >
                        <Link
                          to="/ontology/$entityKey"
                          params={{ entityKey: rel.fromEntityKey }}
                          className="cowork-mono"
                          style={{ color: "var(--hkui-sys-color-text-link)" }}
                        >
                          {rel.fromEntityKey}
                        </Link>
                        <Badge variant="outlined" size="xs">
                          {rel.relationType}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </FlatSection>
            </div>
          ) : null}

          {tab === "impact" ? (
            impactQuery.isLoading ? (
              <Spinner label="영향도 분석 중" />
            ) : impactQuery.data ? (
              <div className="cowork-flat-stack">
                <Callout color="brand" size="s">
                  <p>
                    직접 영향 레이어 1: <strong>{impactQuery.data.directEntities.length}</strong>건
                    · 간접 영향 레이어 1:{" "}
                    <strong>{impactQuery.data.transitiveEntities.length}</strong>건 · 영향 레이어 2
                    익스텐션: <strong>{impactQuery.data.impactedAssets.length}</strong>건
                  </p>
                </Callout>

                <FlatSection title="영향받는 레이어 1 엔티티">
                  {impactQuery.data.directEntities.length === 0 &&
                  impactQuery.data.transitiveEntities.length === 0 ? (
                    <div className="cowork-muted">연쇄 영향받는 상위 레이어 1 엔티티가 없습니다.</div>
                  ) : (
                    <div className="cowork-table-canvas">
                      <Table size="s">
                        <thead>
                          <tr>
                            <th scope="col">깊이</th>
                            <th scope="col">엔티티 ID</th>
                            <th scope="col">관계</th>
                            <th scope="col">경로</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[
                            ...impactQuery.data.directEntities,
                            ...impactQuery.data.transitiveEntities,
                          ].map((node) => (
                            <tr key={node.entityKey}>
                              <td>
                                <Badge color={node.depth === 1 ? "warning" : "neutral"} size="xs">
                                  D{node.depth}
                                </Badge>
                              </td>
                              <td className="cowork-mono">
                                <Link
                                  to="/ontology/$entityKey"
                                  params={{ entityKey: node.entityKey }}
                                  style={{ color: "var(--hkui-sys-color-text-link)" }}
                                >
                                  {node.entityKey}
                                </Link>
                              </td>
                              <td>{node.viaRelationType}</td>
                              <td className="cowork-mono">{node.path.join(" → ")}</td>
                            </tr>
                          ))}
                        </tbody>
                      </Table>
                    </div>
                  )}
                </FlatSection>

                <FlatSection title="영향받는 레이어 2 익스텐션 (앱 · 스킬 · 규칙)">
                  {impactQuery.data.impactedAssets.length === 0 ? (
                    <div className="cowork-muted">영향받는 레이어 2 익스텐션이 없습니다.</div>
                  ) : (
                    <div className="cowork-table-canvas">
                      <Table size="s">
                        <thead>
                          <tr>
                            <th scope="col">구분</th>
                            <th scope="col">식별자</th>
                            <th scope="col">제목</th>
                            <th scope="col">참조 경로</th>
                          </tr>
                        </thead>
                        <tbody>
                          {impactQuery.data.impactedAssets.map((asset) => (
                            <tr key={`${asset.canonicalKey}-${asset.viaEntityKey}`}>
                              <td>
                                <Badge size="xs">
                                  {ASSET_TYPE_LABELS[asset.assetType] ?? asset.assetType}
                                </Badge>
                              </td>
                              <td className="cowork-mono">{asset.canonicalKey}</td>
                              <td>{asset.title}</td>
                              <td className="cowork-mono">
                                {asset.viaEntityKey} ({asset.refField})
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </Table>
                    </div>
                  )}
                </FlatSection>
              </div>
            ) : null
          ) : null}
        </div>
      )}
    </Page>
  );
}
