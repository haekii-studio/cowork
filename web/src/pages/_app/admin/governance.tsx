import { useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Card,
  Field,
  FieldGroup,
  ModalDialog,
  Spinner,
  Table,
  Tabs,
  TabsList,
  TabsTab,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { ProblemDetailsError } from "@/shared/api/http";
import type { CatalogItemType } from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import { CatalogTypeBadge, OntologyStatusBadge } from "@/shared/ui/status-badge";
import { TextDiff } from "@/shared/ui/text-diff";

export const Route = createFileRoute("/_app/admin/governance")({
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.catalogProposals("pending"),
        queryFn: () => denApi.catalog.listProposals("pending"),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.ontologyList({ status: "needs-review", size: 50 }),
        queryFn: () => denApi.ontology.list({ status: "needs-review", size: 50 }),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.catalogList({ status: "needs-review", size: 50 }),
        queryFn: () => denApi.catalog.list({ status: "needs-review", size: 50 }),
      }),
    ]),
  component: AdminGovernancePage,
});

function AdminGovernancePage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState("reviews");

  const [yamlFilename, setYamlFilename] = useState("map/infra.yaml");
  const [yamlContent, setYamlContent] = useState("");
  const [yamlError, setYamlError] = useState<string | null>(null);

  const proposalDialogRef = useRef<HTMLDialogElement>(null);
  const [selectedProposalId, setSelectedProposalId] = useState<string | null>(null);
  const [approveVersion, setApproveVersion] = useState("");
  const [reviewNote, setReviewNote] = useState("");

  const pendingProposalsQuery = useQuery({
    queryKey: denQueryKeys.catalogProposals("pending"),
    queryFn: () => denApi.catalog.listProposals("pending"),
  });

  const proposalDetailQuery = useQuery({
    queryKey: denQueryKeys.catalogProposalDetail(selectedProposalId ?? ""),
    queryFn: () => denApi.catalog.getProposal(selectedProposalId!),
    enabled: selectedProposalId !== null,
  });

  const approveProposalMutation = useMutation({
    mutationFn: (params: { proposalId: string; newVersion: string; reviewNote?: string }) =>
      denApi.catalog.approveProposal(params.proposalId, {
        newVersion: params.newVersion,
        reviewNote: params.reviewNote,
      }),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
      proposalDialogRef.current?.close();
      setSelectedProposalId(null);
      toast.show({
        title: `'${updated.canonicalKey}' v${updated.publishedVersion}을 승인·발행했습니다.`,
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: "제안 승인 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const rejectProposalMutation = useMutation({
    mutationFn: (params: { proposalId: string; reviewNote: string }) =>
      denApi.catalog.rejectProposal(params.proposalId, { reviewNote: params.reviewNote }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      proposalDialogRef.current?.close();
      setSelectedProposalId(null);
      toast.show({ title: "역기여 제안을 반려했습니다.", color: "neutral" });
    },
    onError: (err) => {
      toast.show({
        title: "제안 반려 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const pendingOntologyQuery = useQuery({
    queryKey: denQueryKeys.ontologyList({ status: "needs-review", size: 50 }),
    queryFn: () => denApi.ontology.list({ status: "needs-review", size: 50 }),
  });

  const pendingCatalogQuery = useQuery({
    queryKey: denQueryKeys.catalogList({ status: "needs-review", size: 50 }),
    queryFn: () => denApi.catalog.list({ status: "needs-review", size: 50 }),
  });

  const approveOntologyMutation = useMutation({
    mutationFn: (entityKey: string) => denApi.ontology.approve(entityKey),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ["ontology"] });
      toast.show({
        title: `'${updated.entityKey}' 항목을 승인했습니다.`,
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: "승인 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const approveCatalogMutation = useMutation({
    mutationFn: (params: { itemType: CatalogItemType; slug: string }) =>
      denApi.catalog.update(params.itemType, params.slug, { status: "verified" }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      toast.show({
        title: `'${res.item.title}' 항목을 승인했습니다.`,
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: "승인 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const importYamlMutation = useMutation({
    mutationFn: denApi.ontology.importYaml,
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["ontology"] });
      toast.show({
        title: "YAML 일괄 등록 완료",
        description: `생성 ${result.created}건 · 갱신 ${result.updated}건 · 주의 ${result.warnings.length}건`,
        color: result.warnings.length > 0 ? "warning" : "success",
      });
      setYamlContent("");
    },
    onError: (err) => {
      setYamlError(err instanceof ProblemDetailsError ? err.message : "임포트에 실패했습니다.");
    },
  });

  const handleYamlSubmit = (e: FormEvent) => {
    e.preventDefault();
    setYamlError(null);
    if (!yamlContent.trim()) {
      setYamlError("YAML 본문을 입력하세요.");
      return;
    }
    importYamlMutation.mutate([{ filename: yamlFilename, content: yamlContent }]);
  };

  const pendingOntology = pendingOntologyQuery.data?.items ?? [];
  const pendingCatalog = pendingCatalogQuery.data?.items ?? [];
  const pendingProposals = pendingProposalsQuery.data ?? [];
  const proposalDetail = proposalDetailQuery.data;

  const openProposalDialog = (proposalId: string, currentVersion: string) => {
    setSelectedProposalId(proposalId);
    const parts = currentVersion.split(".").map((n) => Number.parseInt(n, 10));
    const suggested =
      parts.length === 3 && parts.every((n) => Number.isFinite(n))
        ? `${parts[0]}.${parts[1]}.${parts[2]! + 1}`
        : `${currentVersion}.1`;
    setApproveVersion(suggested);
    setReviewNote("");
    proposalDialogRef.current?.showModal();
  };

  return (
    <Page
      crumbs={[{ label: "운영 · 관리" }, { label: "검토 · 일괄 가져오기" }]}
      description="팀원과 에이전트가 요청한 지식·도구 등록 및 프로젝트 역기여 제안을 승인하고 YAML 문서를 한 번에 불러옵니다."
      views={
        <Tabs
          label="검토 관리 보기"
          variant="plain"
          size="m"
          value={tab}
          onValueChange={setTab}
        >
          <TabsList>
            <TabsTab value="reviews">
              검토 대기 ({pendingOntology.length + pendingCatalog.length + pendingProposals.length})
            </TabsTab>
            <TabsTab value="yaml-import">YAML 일괄 등록</TabsTab>
          </TabsList>
        </Tabs>
      }
    >
      {tab === "reviews" ? (
        <div className="den-stack-m">
          <Card
            variant="outlined"
            size="m"
            header={
              <div className="den-row-between">
                <strong>회사 지식 검토 대기 ({pendingOntology.length})</strong>
                <Badge color={pendingOntology.length > 0 ? "danger" : "neutral"} size="xs">
                  검토 필요
                </Badge>
              </div>
            }
          >
            {pendingOntologyQuery.isLoading ? (
              <Spinner label="검토 대기 목록 불러오는 중" />
            ) : pendingOntology.length === 0 ? (
              <DenEmptyState
                kind="empty"
                size="s"
                title="검토 대기 중인 회사 지식 요청이 없습니다"
                description="팀원이나 에이전트가 지식 변경을 요청하면 여기에 표시됩니다."
              />
            ) : (
              <Table size="m">
                <thead>
                  <tr>
                    <th scope="col">항목</th>
                    <th scope="col">상태</th>
                    <th scope="col" data-align="end">
                      수정
                    </th>
                    <th scope="col" data-align="end">
                      작업
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pendingOntology.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="den-table-entity-text">
                          <div className="den-table-title">
                            <Link
                              to="/ontology/$entityKey"
                              params={{ entityKey: item.entityKey }}
                              className="den-table-title-link"
                            >
                              {item.title}
                            </Link>
                          </div>
                          <div className="den-table-sub">
                            {item.summary ? `${item.summary} · ` : ""}
                            <span className="den-table-sub-code">{item.entityKey}</span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <OntologyStatusBadge status={item.status} />
                      </td>
                      <td data-align="end">
                        <span
                          className="den-table-meta-rest"
                          title={formatFullDateTime(item.updatedAt)}
                        >
                          {formatRelativeDate(item.updatedAt)}
                        </span>
                      </td>
                      <td data-align="end">
                        <Button
                          size="xs"
                          color="success"
                          variant="filled"
                          start={<Icon name="check" size={13} />}
                          loading={
                            approveOntologyMutation.isPending &&
                            approveOntologyMutation.variables === item.entityKey
                          }
                          onClick={() => approveOntologyMutation.mutate(item.entityKey)}
                        >
                          승인
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <Card
            variant="outlined"
            size="m"
            header={
              <div className="den-row-between">
                <strong>마켓스토어 검토 대기 ({pendingCatalog.length})</strong>
                <Badge color={pendingCatalog.length > 0 ? "danger" : "neutral"} size="xs">
                  검토 필요
                </Badge>
              </div>
            }
          >
            {pendingCatalogQuery.isLoading ? (
              <Spinner label="마켓스토어 검토 대기 불러오는 중" />
            ) : pendingCatalog.length === 0 ? (
              <DenEmptyState
                kind="empty"
                size="s"
                title="검토 대기 중인 스킬 · 도구 요청이 없습니다"
                description="새 사내 스킬이나 MCP 도구가 요청되면 여기에서 승인할 수 있습니다."
              />
            ) : (
              <Table size="m">
                <thead>
                  <tr>
                    <th scope="col">항목</th>
                    <th scope="col">유형</th>
                    <th scope="col">상태</th>
                    <th scope="col" data-align="end">
                      수정
                    </th>
                    <th scope="col" data-align="end">
                      작업
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pendingCatalog.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="den-table-entity-text">
                          <div className="den-table-title">
                            <Link
                              to="/catalog/$itemType/$slug"
                              params={{ itemType: item.itemType, slug: item.slug }}
                              className="den-table-title-link"
                            >
                              {item.title}
                            </Link>
                          </div>
                          <div className="den-table-sub">
                            <span className="den-table-sub-code">{item.canonicalKey}</span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <CatalogTypeBadge itemType={item.itemType} />
                      </td>
                      <td>
                        <OntologyStatusBadge status={item.status} />
                      </td>
                      <td data-align="end">
                        <span
                          className="den-table-meta-rest"
                          title={formatFullDateTime(item.updatedAt)}
                        >
                          {formatRelativeDate(item.updatedAt)}
                        </span>
                      </td>
                      <td data-align="end">
                        <Button
                          size="xs"
                          color="success"
                          variant="filled"
                          start={<Icon name="check" size={13} />}
                          loading={
                            approveCatalogMutation.isPending &&
                            approveCatalogMutation.variables?.slug === item.slug
                          }
                          onClick={() =>
                            approveCatalogMutation.mutate({
                              itemType: item.itemType,
                              slug: item.slug,
                            })
                          }
                        >
                          승인
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <Card
            variant="outlined"
            size="m"
            header={
              <div className="den-row-between">
                <strong>프로젝트 역기여 개선 제안 ({pendingProposals.length})</strong>
                <Badge color={pendingProposals.length > 0 ? "brand" : "neutral"} size="xs">
                  Upstream
                </Badge>
              </div>
            }
          >
            {pendingProposalsQuery.isLoading ? (
              <Spinner label="역기여 제안 목록 불러오는 중" />
            ) : pendingProposals.length === 0 ? (
              <DenEmptyState
                kind="empty"
                size="s"
                title="검토 대기 중인 역기여 개선 제안이 없습니다"
                description="프로젝트에서 로컬 수정한 규칙·스킬을 den_propose_upstream으로 올리면 여기서 Diff를 검토하고 새 버전으로 발행할 수 있습니다."
              />
            ) : (
              <Table size="m">
                <thead>
                  <tr>
                    <th scope="col">대상 규칙 · 스킬</th>
                    <th scope="col">출처 프로젝트</th>
                    <th scope="col">개선 요약</th>
                    <th scope="col">기준 버전</th>
                    <th scope="col" data-align="end">
                      작업
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pendingProposals.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <div className="den-row">
                          <CatalogTypeBadge itemType={p.itemType} />
                          <span style={{ fontWeight: 600 }}>{p.itemTitle}</span>
                        </div>
                        <div className="den-mono den-muted">{p.canonicalKey}</div>
                      </td>
                      <td className="den-mono">{p.sourceProjectSlug ?? "-"}</td>
                      <td>{p.summary}</td>
                      <td className="den-mono den-tabular">
                        v{p.baseVersion} (현재 v{p.currentVersion})
                      </td>
                      <td data-align="end">
                        <Button
                          size="xs"
                          color="brand"
                          variant="outlined"
                          onClick={() => openProposalDialog(p.id, p.currentVersion)}
                        >
                          변경 비교
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <ModalDialog
            id="review-proposal-dialog"
            ref={proposalDialogRef}
            size="l"
            label="역기여 개선 제안 검토"
          >
            <div className="den-dialog-content">
              <h2 className="den-dialog-title">역기여 개선 제안 검토</h2>
              {proposalDetailQuery.isLoading || !proposalDetail ? (
                <Spinner label="제안 상세 불러오는 중" />
              ) : (
                <div className="den-stack-m">
                  <div className="den-row-between">
                    <div>
                      <strong>{proposalDetail.itemTitle}</strong>{" "}
                      <span className="den-mono den-muted">({proposalDetail.canonicalKey})</span>
                      <div className="den-muted">{proposalDetail.summary}</div>
                    </div>
                    <Badge color="neutral" variant="outlined" size="xs">
                      기준 v{proposalDetail.baseVersion} → 현재 v{proposalDetail.currentVersion}
                    </Badge>
                  </div>

                  <TextDiff
                    before={proposalDetail.currentContentBody ?? ""}
                    after={proposalDetail.proposedContentBody ?? proposalDetail.currentContentBody ?? ""}
                    beforeLabel={`현재 버전 (v${proposalDetail.currentVersion})`}
                    afterLabel="프로젝트 개선 제안본"
                  />

                  <FieldGroup>
                    <Field label="승인 시 발행할 새 버전" required>
                      <TextField
                        value={approveVersion}
                        onChange={(e) => setApproveVersion(e.target.value)}
                        placeholder="예: 0.2.1"
                      />
                    </Field>
                    <Field
                      label="검토 메모 (승인 로그 또는 반려 사유)"
                      description="반려하려면 사유를 2자 이상 입력해야 합니다."
                    >
                      <TextField
                        value={reviewNote}
                        onChange={(e) => setReviewNote(e.target.value)}
                        placeholder="예: 전사 표준 주석 규칙으로 채택"
                      />
                    </Field>
                  </FieldGroup>

                  <div className="den-row-end">
                    <Button
                      type="button"
                      variant="outlined"
                      size="s"
                      onClick={() => proposalDialogRef.current?.close()}
                    >
                      닫기
                    </Button>
                    <Button
                      type="button"
                      color="danger"
                      variant="outlined"
                      size="s"
                      loading={rejectProposalMutation.isPending}
                      disabled={reviewNote.trim().length < 2}
                      onClick={() =>
                        rejectProposalMutation.mutate({
                          proposalId: proposalDetail.id,
                          reviewNote: reviewNote.trim(),
                        })
                      }
                    >
                      반려
                    </Button>
                    <Button
                      type="button"
                      color="success"
                      variant="accent"
                      size="s"
                      loading={approveProposalMutation.isPending}
                      disabled={!approveVersion.trim()}
                      onClick={() =>
                        approveProposalMutation.mutate({
                          proposalId: proposalDetail.id,
                          newVersion: approveVersion.trim(),
                          reviewNote: reviewNote.trim() || undefined,
                        })
                      }
                    >
                      승인 및 v{approveVersion || "?"} 발행
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </ModalDialog>
        </div>
      ) : (
        <Card variant="outlined" size="m">
          <form className="den-stack-m" onSubmit={handleYamlSubmit}>
            <Callout color="brand" size="s">
              <p>
                YAML 지식 문서를 붙여넣으면 회사 지식 항목과 관계를 한 번에 생성·갱신합니다.
                실제 API 키나 비밀번호가 포함된 항목은 보안을 위해 자동으로 차단됩니다.
              </p>
            </Callout>

            {yamlError ? (
              <Callout color="danger" size="s" role="alert">
                <p>{yamlError}</p>
              </Callout>
            ) : null}

            <FieldGroup>
              <Field label="파일명" description="map/infra.yaml, map/products.yaml 등">
                <TextField
                  value={yamlFilename}
                  onChange={(e) => setYamlFilename(e.target.value)}
                />
              </Field>
              <Field label="YAML 원문" required>
                <Textarea
                  rows={12}
                  resize="vertical"
                  placeholder="domains:\n  - id: infra.domain.example\n    domain: example.org\n    provider: Cloudflare\n    status: verified"
                  value={yamlContent}
                  onChange={(e) => setYamlContent(e.target.value)}
                  className="den-mono"
                />
              </Field>
            </FieldGroup>

            <div className="den-row" style={{ justifyContent: "flex-end" }}>
              <Button
                type="submit"
                color="brand"
                variant="accent"
                size="s"
                start={<Icon name="upload" size={14} />}
                loading={importYamlMutation.isPending}
              >
                일괄 등록
              </Button>
            </div>
          </form>
        </Card>
      )}
    </Page>
  );
}
