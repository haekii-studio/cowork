import { useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Card,
  Field,
  FieldGroup,
  SegmentedControl,
  Spinner,
  Table,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { CatalogItemType } from "@/shared/api/types";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@haekii-studio/ui-react/icons";
import { Page } from "@/shared/ui/layout/page";
import { CatalogTypeBadge, OntologyStatusBadge } from "@/shared/ui/status-badge";

export const Route = createFileRoute("/_app/admin/governance")({
  component: AdminGovernancePage,
});

function AdminGovernancePage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState("reviews");

  const [yamlFilename, setYamlFilename] = useState("map/infra.yaml");
  const [yamlContent, setYamlContent] = useState("");
  const [yamlError, setYamlError] = useState<string | null>(null);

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

  return (
    <Page
      crumbs={[{ label: "운영 · 관리" }, { label: "검토 · 일괄 가져오기" }]}
      description="팀원과 에이전트가 요청한 지식·도구 등록을 승인하고 YAML 문서를 한 번에 불러옵니다."
      views={
        <SegmentedControl
          label="검토 관리 보기"
          size="s"
          value={tab}
          onValueChange={setTab}
          options={[
            {
              value: "reviews",
              label: `검토 대기 (${pendingOntology.length + pendingCatalog.length})`,
            },
            { value: "yaml-import", label: "YAML 일괄 등록" },
          ]}
        />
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
              <Table size="m" striped>
                <thead>
                  <tr>
                    <th>지식 ID</th>
                    <th>제목 · 요약</th>
                    <th>상태</th>
                    <th>수정 시각</th>
                    <th>작업</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingOntology.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <Link
                          to="/ontology/$entityKey"
                          params={{ entityKey: item.entityKey }}
                          className="den-mono"
                          style={{ color: "var(--hkui-sys-color-text-link)", fontWeight: 600 }}
                        >
                          {item.entityKey}
                        </Link>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{item.title}</div>
                        {item.summary ? <div className="den-muted">{item.summary}</div> : null}
                      </td>
                      <td>
                        <OntologyStatusBadge status={item.status} />
                      </td>
                      <td className="den-muted">
                        {new Date(item.updatedAt).toLocaleString("ko-KR")}
                      </td>
                      <td>
                        <Button
                          size="xs"
                          color="success"
                          variant="accent"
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
              <Table size="m" striped>
                <thead>
                  <tr>
                    <th>유형</th>
                    <th>이름 · ID</th>
                    <th>상태</th>
                    <th>수정 시각</th>
                    <th>작업</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingCatalog.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <CatalogTypeBadge itemType={item.itemType} />
                      </td>
                      <td>
                        <Link
                          to="/catalog/$itemType/$slug"
                          params={{ itemType: item.itemType, slug: item.slug }}
                          style={{ color: "var(--hkui-sys-color-text-link)", fontWeight: 600 }}
                        >
                          {item.title}
                        </Link>
                        <div className="den-mono den-muted">{item.canonicalKey}</div>
                      </td>
                      <td>
                        <OntologyStatusBadge status={item.status} />
                      </td>
                      <td className="den-muted">
                        {new Date(item.updatedAt).toLocaleString("ko-KR")}
                      </td>
                      <td>
                        <Button
                          size="xs"
                          color="success"
                          variant="accent"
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
              <Callout color="danger" size="s">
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
                start={<Icon name="upload" size={15} />}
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
