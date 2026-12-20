import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Card,
  Field,
  Spinner,
  Table,
  Tabs,
  TabsList,
  TabsTab,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { ProblemDetailsError } from "@/shared/api/http";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { isAdminRole } from "@/shared/lib/permissions";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import { DenRichDocument } from "@/shared/ui/rich-editor/den-rich-document";
import { OntologyStatusBadge } from "@/shared/ui/status-badge";
import {
  StructuredAttributesEditor,
  StructuredAttributesView,
} from "@/shared/ui/structured-attributes";

const CHANGE_TYPE_LABELS: Record<string, string> = {
  create: "최초 등록",
  update: "수정",
  propose: "초안 제안",
  approve: "승인",
  rollback: "롤백",
  import: "일괄 등록",
};

const ASSET_TYPE_LABELS: Record<string, string> = {
  guide: "가이드",
  skill: "스킬",
  mcp: "MCP",
  bundle: "번들",
  feed_source: "외부 동기화",
};

export const Route = createFileRoute("/_app/ontology/$entityKey")({
  loader: ({ context, params }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: denQueryKeys.ontologyDetail(params.entityKey),
      queryFn: () => denApi.ontology.get(params.entityKey),
    }),
  component: OntologyDetailPage,
});

function OntologyDetailPage() {
  const { entityKey } = Route.useParams();
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = isAdminRole(user.role);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const [tab, setTab] = useState("attributes");
  const [editJson, setEditJson] = useState<string | null>(null);
  const [editReason, setEditReason] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [docEditing, setDocEditing] = useState(false);
  const [docDraftHtml, setDocDraftHtml] = useState("");
  const [docReason, setDocReason] = useState("");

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
      setDocEditing(false);
      setDocReason("");
      toast.show({
        title: isAdmin ? "지식 항목을 저장했습니다." : "변경 사항을 요청했습니다.",
        description: isAdmin ? undefined : "관리자 승인 후 공식 지식으로 반영됩니다.",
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
      toast.show({ title: "지식 항목을 승인했습니다.", color: "success" });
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
      toast.show({ title: `버전 v${revisionNo} 상태로 되돌렸습니다.`, color: "success" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => denApi.ontology.remove(entityKey),
    onSuccess: async () => {
      void queryClient.invalidateQueries({ queryKey: ["ontology"] });
      setDeleteDialogOpen(false);
      toast.show({ title: `'${entityKey}' 항목을 삭제했습니다.`, color: "neutral" });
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
                승인
              </Button>
            ) : null}
            {isAdmin ? (
              <Button
                color="danger"
                variant="outlined"
                size="s"
                start={<Icon name="trash" size={14} />}
                onClick={() => setDeleteDialogOpen(true)}
              >
                삭제
              </Button>
            ) : null}
          </>
        ) : null
      }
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
              <TabsTab value="revisions">리비전 이력</TabsTab>
            </TabsList>
          </Tabs>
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
        <div className="den-stack-m">
          {entity.summary ? <p className="den-page-caption">{entity.summary}</p> : null}

          {tab === "attributes" ? (
            <div className="den-stack-m">
              <Card variant="outlined" size="m">
                <div className="den-stack-m">
                  <div className="den-row-between">
                    <strong>상세 문서</strong>
                    {!docEditing ? (
                      <Button
                        variant="outlined"
                        size="s"
                        start={<Icon name="edit" size={14} />}
                        onClick={() => {
                          const rawDoc =
                            typeof entity.attributes.documentation === "string"
                              ? entity.attributes.documentation
                              : typeof entity.attributes.notes === "string"
                                ? entity.attributes.notes
                                : "";
                          setDocDraftHtml(rawDoc);
                          setDocEditing(true);
                        }}
                      >
                        {isAdmin ? "문서 편집" : "문서 수정 제안"}
                      </Button>
                    ) : null}
                  </div>
                  {docEditing ? (
                    <div className="den-stack-s">
                      <DenRichDocument
                        editable
                        value={docDraftHtml}
                        onChangeHtml={setDocDraftHtml}
                        minHeight={180}
                      />
                      <Field label="변경 사유">
                        <TextField
                          variant="filled"
                          placeholder="문서 수정 이유를 간단히 기록하세요"
                          value={docReason}
                          onChange={(e) => setDocReason(e.target.value)}
                        />
                      </Field>
                      <div className="den-linear-footer">
                        <span />
                        <div className="den-row">
                          <Button
                            type="button"
                            variant="plain"
                            size="s"
                            onClick={() => setDocEditing(false)}
                          >
                            취소
                          </Button>
                          <Button
                            type="button"
                            color="brand"
                            variant="accent"
                            size="s"
                            loading={updateMutation.isPending}
                            onClick={() => {
                              updateMutation.mutate({
                                attributes: {
                                  ...entity.attributes,
                                  documentation: docDraftHtml,
                                },
                                reason: docReason || "상세 문서 업데이트",
                              });
                            }}
                          >
                            {isAdmin ? "문서 저장" : "초안 제출"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : typeof entity.attributes.documentation === "string" &&
                    entity.attributes.documentation.trim() ? (
                    <DenRichDocument value={entity.attributes.documentation} editable={false} />
                  ) : (
                    <p className="den-muted" style={{ margin: 0 }}>
                      아직 작성된 상세 문서가 없습니다. 위 편집 버튼으로 배경·아키텍처·운영 가이드를
                      리치 텍스트로 기록할 수 있습니다.
                    </p>
                  )}
                </div>
              </Card>

              <Card variant="outlined" size="m">
                {editJson === null ? (
                  <div className="den-stack-m">
                    <div className="den-row-between">
                      <strong>구조화 속성</strong>
                      <Button
                        variant="outlined"
                        size="s"
                        start={<Icon name="edit" size={14} />}
                        onClick={() => setEditJson(JSON.stringify(entity.attributes, null, 2))}
                      >
                        {isAdmin ? "속성 편집" : "변경 초안 제안"}
                      </Button>
                    </div>
                    <StructuredAttributesView
                      attributes={entity.attributes}
                      excludeKeys={["documentation"]}
                    />
                  </div>
                ) : (
                  <form className="den-stack-m" onSubmit={handleSave}>
                    {!isAdmin ? (
                      <Callout color="brand" size="s">
                        <p>
                          변경 내용을 제출하면 <strong>검토 필요</strong> 상태로 기록되며 관리자 승인
                          후 공식 지식으로 반영됩니다.
                        </p>
                      </Callout>
                    ) : null}
                    {editError ? (
                      <Callout color="danger" size="s" role="alert">
                        <p>{editError}</p>
                      </Callout>
                    ) : null}
                    <StructuredAttributesEditor
                      jsonText={editJson}
                      onJsonChange={setEditJson}
                      rows={12}
                    />
                    <Field label="변경 사유">
                      <TextField
                        variant="filled"
                        placeholder="변경 이유를 간단히 기록하세요"
                        value={editReason}
                        onChange={(e) => setEditReason(e.target.value)}
                      />
                    </Field>
                    <div className="den-linear-footer">
                      <span />
                      <div className="den-row">
                        <Button type="button" variant="plain" size="s" onClick={() => setEditJson(null)}>
                          취소
                        </Button>
                        <Button
                          type="submit"
                          color="brand"
                          variant="accent"
                          size="s"
                          loading={updateMutation.isPending}
                        >
                          {isAdmin ? "저장" : "초안 제출"}
                        </Button>
                      </div>
                    </div>
                  </form>
                )}
              </Card>
            </div>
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
                    <Table size="s">
                      <thead>
                        <tr>
                          <th scope="col">구분</th>
                          <th scope="col">자산 ID</th>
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
              <div className="den-table-canvas">
                <Table size="m">
                  <thead>
                    <tr>
                      <th scope="col">버전 · 변경</th>
                      <th scope="col">상태</th>
                      <th scope="col" data-align="end">
                        시각
                      </th>
                      {isAdmin ? (
                        <th scope="col" data-align="end">
                          동작
                        </th>
                      ) : null}
                    </tr>
                  </thead>
                  <tbody>
                    {(revisionsQuery.data ?? []).map((rev) => (
                      <tr key={rev.id}>
                        <td>
                          <div className="den-table-entity-text">
                            <div className="den-table-title">
                              <span className="den-mono den-tabular">v{rev.revisionNo}</span> ·{" "}
                              {CHANGE_TYPE_LABELS[rev.changeType] ?? rev.changeType}
                            </div>
                            <div className="den-table-sub">
                              {rev.diffSummary ?? "-"}
                              {rev.reason ? ` · ${rev.reason}` : ""}
                            </div>
                          </div>
                        </td>
                        <td>
                          <OntologyStatusBadge status={rev.statusSnapshot} />
                        </td>
                        <td data-align="end">
                          <span
                            className="den-table-meta-rest"
                            title={formatFullDateTime(rev.createdAt)}
                          >
                            {formatRelativeDate(rev.createdAt)}
                          </span>
                        </td>
                        {isAdmin ? (
                          <td data-align="end">
                            {rev.revisionNo !== entity.currentRevisionNo ? (
                              <Button
                                size="xs"
                                variant="filled"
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
              </div>
            )
          ) : null}

          {isAdmin ? (
            <ConfirmAlertDialog
              id="delete-ontology-dialog"
              open={deleteDialogOpen}
              title="지식 항목을 삭제할까요?"
              description={
                <>
                  <code className="den-mono">{entity.entityKey}</code> 항목과 연결된 아웃고잉
                  관계가 함께 정리됩니다.
                </>
              }
              confirmLabel="삭제"
              loading={deleteMutation.isPending}
              onCancel={() => setDeleteDialogOpen(false)}
              onConfirm={() => deleteMutation.mutate()}
            />
          ) : null}
        </div>
      )}
    </Page>
  );
}
