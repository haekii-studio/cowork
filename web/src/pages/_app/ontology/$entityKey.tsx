import { useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Card,
  Field,
  ModalDialog,
  SegmentedControl,
  Spinner,
  Table,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { isAdminRole } from "@/shared/lib/permissions";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@haekii-studio/ui-react/icons";
import { Page } from "@/shared/ui/layout/page";
import { OntologyStatusBadge } from "@/shared/ui/status-badge";

export const Route = createFileRoute("/_app/ontology/$entityKey")({
  component: OntologyDetailPage,
});

function OntologyDetailPage() {
  const { entityKey } = Route.useParams();
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = isAdminRole(user.role);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const deleteDialogRef = useRef<HTMLDialogElement>(null);

  const [tab, setTab] = useState("attributes");
  const [editJson, setEditJson] = useState<string | null>(null);
  const [editReason, setEditReason] = useState("");
  const [editError, setEditError] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: denQueryKeys.ontologyDetail(entityKey),
    queryFn: () => denApi.ontology.get(entityKey),
  });

  const revisionsQuery = useQuery({
    queryKey: denQueryKeys.ontologyRevisions(entityKey),
    queryFn: () => denApi.ontology.revisions(entityKey),
    enabled: tab === "revisions",
  });

  const impactQuery = useQuery({
    queryKey: denQueryKeys.ontologyImpact(entityKey),
    queryFn: () => denApi.ontology.impact(entityKey),
    enabled: tab === "impact",
  });

  const updateMutation = useMutation({
    mutationFn: (payload: { attributes: Record<string, unknown>; reason?: string }) =>
      denApi.ontology.update(entityKey, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["ontology"] });
      setEditJson(null);
      setEditReason("");
      toast.show({
        title: isAdmin ? "온톨로지 속성을 저장했습니다." : "변경 초안을 제안했습니다.",
        description: isAdmin ? undefined : "관리자 승인 후 verified 상태로 반영됩니다.",
        color: "success",
      });
    },
    onError: (err) => {
      setEditError(err instanceof ProblemDetailsError ? err.message : "수정에 실패했습니다.");
    },
  });

  const approveMutation = useMutation({
    mutationFn: () => denApi.ontology.approve(entityKey),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["ontology"] });
      toast.show({ title: "verified 상태로 승인했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: "승인 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const rollbackMutation = useMutation({
    mutationFn: (revisionNo: number) => denApi.ontology.rollback(entityKey, revisionNo),
    onSuccess: (_, revisionNo) => {
      void queryClient.invalidateQueries({ queryKey: ["ontology"] });
      toast.show({ title: `리비전 v${revisionNo} 상태로 롤백했습니다.`, color: "success" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => denApi.ontology.remove(entityKey),
    onSuccess: async () => {
      void queryClient.invalidateQueries({ queryKey: ["ontology"] });
      deleteDialogRef.current?.close();
      toast.show({ title: `'${entityKey}' 엔티티를 삭제했습니다.`, color: "neutral" });
      await navigate({ to: "/ontology" });
    },
    onError: (err) => {
      toast.show({
        title: "삭제 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const entity = detailQuery.data;

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    setEditError(null);
    if (editJson === null) return;
    try {
      const parsed = JSON.parse(editJson) as Record<string, unknown>;
      updateMutation.mutate({ attributes: parsed, reason: editReason || undefined });
    } catch {
      setEditError("올바른 JSON 형식이 아닙니다.");
    }
  };

  return (
    <Page
      crumbs={[
        { label: "지식 허브", to: "/ontology" },
        { label: entity?.title ?? entityKey },
      ]}
      actions={
        entity ? (
          <>
            {isAdmin && entity.status !== "verified" ? (
              <Button
                color="success"
                variant="accent"
                size="s"
                start={<Icon name="check-circle" size={15} />}
                loading={approveMutation.isPending}
                onClick={() => approveMutation.mutate()}
              >
                verified 승인
              </Button>
            ) : null}
            {isAdmin ? (
              <Button
                color="danger"
                variant="outlined"
                size="s"
                start={<Icon name="trash" size={14} />}
                onClick={() => deleteDialogRef.current?.showModal()}
              >
                삭제
              </Button>
            ) : null}
          </>
        ) : null
      }
      views={
        entity ? (
          <SegmentedControl
            label="온톨로지 상세 보기"
            size="s"
            value={tab}
            onValueChange={setTab}
            options={[
              { value: "attributes", label: "속성 · 편집" },
              {
                value: "relations",
                label: `연결 관계 (${entity.outgoingRelations.length + entity.incomingRelations.length})`,
              },
              { value: "impact", label: "영향도 분석" },
              { value: "revisions", label: "리비전 이력" },
            ]}
          />
        ) : null
      }
      tools={
        entity ? (
          <div className="den-row">
            <span className="den-mono den-muted">{entity.entityKey}</span>
            <OntologyStatusBadge status={entity.status} />
            <Badge variant="outlined" size="xs">
              v{entity.currentRevisionNo}
            </Badge>
          </div>
        ) : null
      }
    >
      {detailQuery.isLoading ? (
        <div className="den-row" style={{ justifyContent: "center", padding: "64px 0" }}>
          <Spinner label="엔티티 상세 불러오는 중" />
        </div>
      ) : !entity ? (
        <DenEmptyState
          kind="not-found"
          title="엔티티를 찾을 수 없습니다"
          description={`'${entityKey}' 항목이 존재하지 않거나 삭제되었습니다.`}
          actions={
            <Link to="/ontology">
              <Button variant="outlined" start={<Icon name="arrow-left" size={15} />}>
                목록으로 돌아가기
              </Button>
            </Link>
          }
        />
      ) : (
        <div className="den-stack-m">
          {entity.summary ? <p className="den-page-caption">{entity.summary}</p> : null}

          {tab === "attributes" ? (
            <Card variant="outlined" size="m">
              {editJson === null ? (
                <div className="den-stack-m">
                  <div className="den-row-between">
                    <strong>검증된 속성 (JSONB)</strong>
                    <Button
                      variant="outlined"
                      size="s"
                      start={<Icon name="edit" size={14} />}
                      onClick={() => setEditJson(JSON.stringify(entity.attributes, null, 2))}
                    >
                      {isAdmin ? "속성 편집" : "변경 초안 제안"}
                    </Button>
                  </div>
                  <pre className="den-code">{JSON.stringify(entity.attributes, null, 2)}</pre>
                </div>
              ) : (
                <form className="den-stack-m" onSubmit={handleSave}>
                  {!isAdmin ? (
                    <Callout color="brand" size="s">
                      <p>
                        변경 내용을 제출하면 <code className="den-mono">needs-review</code> 상태로
                        기록되며 관리자 승인 후 확정됩니다.
                      </p>
                    </Callout>
                  ) : null}
                  {editError ? (
                    <Callout color="danger" size="s">
                      <p>{editError}</p>
                    </Callout>
                  ) : null}
                  <Field label="속성 JSON">
                    <Textarea
                      rows={12}
                      value={editJson}
                      onChange={(e) => setEditJson(e.target.value)}
                      className="den-mono"
                    />
                  </Field>
                  <Field label="변경 사유">
                    <TextField
                      placeholder="변경 이유를 간단히 기록하세요"
                      value={editReason}
                      onChange={(e) => setEditReason(e.target.value)}
                    />
                  </Field>
                  <div className="den-row" style={{ justifyContent: "flex-end" }}>
                    <Button variant="outlined" onClick={() => setEditJson(null)}>
                      취소
                    </Button>
                    <Button
                      type="submit"
                      color="brand"
                      variant="accent"
                      loading={updateMutation.isPending}
                    >
                      {isAdmin ? "저장" : "초안 제출"}
                    </Button>
                  </div>
                </form>
              )}
            </Card>
          ) : null}

          {tab === "relations" ? (
            <div className="den-grid-two">
              <Card variant="outlined" size="m" header={<strong>참조하는 대상 (Outgoing)</strong>}>
                {entity.outgoingRelations.length === 0 ? (
                  <div className="den-muted">참조하는 레이어 1 엔티티가 없습니다.</div>
                ) : (
                  <div className="den-stack-xs">
                    {entity.outgoingRelations.map((rel) => (
                      <div
                        key={`${rel.toEntityKey}-${rel.sourceField}`}
                        className="den-row-between"
                      >
                        <Link
                          to="/ontology/$entityKey"
                          params={{ entityKey: rel.toEntityKey }}
                          className="den-mono"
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
              </Card>

              <Card variant="outlined" size="m" header={<strong>이 항목을 참조함 (Incoming)</strong>}>
                {entity.incomingRelations.length === 0 ? (
                  <div className="den-muted">이 항목을 참조하는 엔티티가 없습니다.</div>
                ) : (
                  <div className="den-stack-xs">
                    {entity.incomingRelations.map((rel) => (
                      <div
                        key={`${rel.fromEntityKey}-${rel.sourceField}`}
                        className="den-row-between"
                      >
                        <Link
                          to="/ontology/$entityKey"
                          params={{ entityKey: rel.fromEntityKey }}
                          className="den-mono"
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
              </Card>
            </div>
          ) : null}

          {tab === "impact" ? (
            impactQuery.isLoading ? (
              <Spinner label="영향도 분석 중" />
            ) : impactQuery.data ? (
              <div className="den-stack-m">
                <Callout color="brand" size="s">
                  <p>
                    직접 영향 레이어 1: <strong>{impactQuery.data.directEntities.length}</strong>건
                    · 간접 영향 레이어 1:{" "}
                    <strong>{impactQuery.data.transitiveEntities.length}</strong>건 · 영향 레이어 2
                    자산(스킬·MCP·번들): <strong>{impactQuery.data.impactedAssets.length}</strong>건
                  </p>
                </Callout>

                <Card variant="outlined" size="m" header={<strong>영향받는 레이어 1 엔티티</strong>}>
                  {impactQuery.data.directEntities.length === 0 &&
                  impactQuery.data.transitiveEntities.length === 0 ? (
                    <div className="den-muted">연쇄 영향받는 상위 레이어 1 엔티티가 없습니다.</div>
                  ) : (
                    <Table size="s" striped>
                      <thead>
                        <tr>
                          <th>깊이</th>
                          <th>엔티티 ID</th>
                          <th>관계</th>
                          <th>경로</th>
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
                            <td className="den-mono">{node.entityKey}</td>
                            <td>{node.viaRelationType}</td>
                            <td className="den-mono">{node.path.join(" → ")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  )}
                </Card>

                <Card
                  variant="outlined"
                  size="m"
                  header={<strong>영향받는 레이어 2 자산 (스킬 · MCP · 번들)</strong>}
                >
                  {impactQuery.data.impactedAssets.length === 0 ? (
                    <div className="den-muted">영향받는 레이어 2 자산이 없습니다.</div>
                  ) : (
                    <Table size="s" striped>
                      <thead>
                        <tr>
                          <th>구분</th>
                          <th>자산 ID</th>
                          <th>제목</th>
                          <th>참조 경로</th>
                        </tr>
                      </thead>
                      <tbody>
                        {impactQuery.data.impactedAssets.map((asset) => (
                          <tr key={`${asset.canonicalKey}-${asset.viaEntityKey}`}>
                            <td>
                              <Badge size="xs">{asset.assetType}</Badge>
                            </td>
                            <td className="den-mono">{asset.canonicalKey}</td>
                            <td>{asset.title}</td>
                            <td className="den-mono">
                              {asset.viaEntityKey} ({asset.refField})
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  )}
                </Card>
              </div>
            ) : null
          ) : null}

          {tab === "revisions" ? (
            revisionsQuery.isLoading ? (
              <Spinner label="리비전 이력 불러오는 중" />
            ) : (
              <Card variant="outlined" size="s">
                <Table size="s" striped>
                  <thead>
                    <tr>
                      <th>버전</th>
                      <th>변경 유형</th>
                      <th>상태</th>
                      <th>요약 · 사유</th>
                      <th>시각</th>
                      {isAdmin ? <th>동작</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {(revisionsQuery.data ?? []).map((rev) => (
                      <tr key={rev.id}>
                        <td className="den-mono">v{rev.revisionNo}</td>
                        <td>
                          <Badge variant="outlined" size="xs">
                            {rev.changeType}
                          </Badge>
                        </td>
                        <td>
                          <OntologyStatusBadge status={rev.statusSnapshot} />
                        </td>
                        <td>
                          <div>{rev.diffSummary ?? "-"}</div>
                          {rev.reason ? <div className="den-muted">{rev.reason}</div> : null}
                        </td>
                        <td className="den-muted">
                          {new Date(rev.createdAt).toLocaleString("ko-KR")}
                        </td>
                        {isAdmin ? (
                          <td>
                            {rev.revisionNo !== entity.currentRevisionNo ? (
                              <Button
                                size="xs"
                                variant="outlined"
                                loading={rollbackMutation.isPending}
                                onClick={() => rollbackMutation.mutate(rev.revisionNo)}
                              >
                                롤백
                              </Button>
                            ) : (
                              <Badge color="brand" size="xs">
                                현재
                              </Badge>
                            )}
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </Card>
            )
          ) : null}

          {isAdmin ? (
            <ModalDialog
              id="delete-ontology-dialog"
              ref={deleteDialogRef}
              size="s"
              label="엔티티 삭제 확인"
            >
              <div className="den-dialog-content">
                <h2 className="den-dialog-title">엔티티 소프트 삭제</h2>
                <p className="den-muted" style={{ margin: 0 }}>
                  <code className="den-mono">{entity.entityKey}</code> 항목을 삭제하시겠습니까?
                  연결된 아웃고잉 관계도 함께 정리됩니다.
                </p>
                <div className="den-row" style={{ justifyContent: "flex-end" }}>
                  <Button variant="outlined" onClick={() => deleteDialogRef.current?.close()}>
                    취소
                  </Button>
                  <Button
                    color="danger"
                    variant="accent"
                    loading={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate()}
                  >
                    삭제
                  </Button>
                </div>
              </div>
            </ModalDialog>
          ) : null}
        </div>
      )}
    </Page>
  );
}
