import { useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Card,
  Field,
  FieldGroup,
  ModalDialog,
  Select,
  Spinner,
  Table,
  Tabs,
  TabsList,
  TabsTab,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  OntologyDomainGroup,
  OntologyNamespace,
  OntologyStatus,
} from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@haekii-studio/ui-react/icons";
import { Page } from "@/shared/ui/layout/page";
import { OntologyStatusBadge } from "@/shared/ui/status-badge";

export const Route = createFileRoute("/_app/ontology/")({
  component: OntologyListPage,
});

const NAMESPACE_TABS: Array<{ value: string; label: string }> = [
  { value: "all", label: "전체" },
  { value: "product", label: "product" },
  { value: "infra", label: "infra" },
  { value: "secret", label: "secret" },
  { value: "policy", label: "policy" },
  { value: "role", label: "role" },
  { value: "glossary", label: "glossary" },
  { value: "hr", label: "hr" },
];

const DEFAULT_ATTRS_BY_GROUP: Record<OntologyDomainGroup, string> = {
  domains: JSON.stringify({ domain: "example.org", provider: "Cloudflare" }, null, 2),
  accounts: JSON.stringify({ email: "ops@example.org", purpose: "공용 인프라 관리" }, null, 2),
  secrets: JSON.stringify({ env: "EXAMPLE_TOKEN", stored_in: ["1Password / Vault"] }, null, 2),
  products: JSON.stringify(
    {
      name: "Sample App",
      repo: "org/sample-app",
      visibility: "private",
      owner: "role.platform-owner",
      policies: [],
    },
    null,
    2,
  ),
  policies: JSON.stringify(
    { title: "정책 제목", scope: "all-repos", rule: "준수해야 할 핵심 규칙을 작성합니다." },
    null,
    2,
  ),
  roles: JSON.stringify({ name: "플랫폼 오너", approves: ["레이어 1 승인"] }, null, 2),
  glossary: JSON.stringify({ term: "레이어 1", meaning: "온톨로지 단일 진실 저장소" }, null, 2),
  hr: JSON.stringify({ title: "온보딩 규칙" }, null, 2),
};

function OntologyListPage() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = isAdminRole(user.role);
  const queryClient = useQueryClient();
  const toast = useToast();
  const createDialogRef = useRef<HTMLDialogElement>(null);

  const [namespace, setNamespace] = useState<string>("all");
  const [status, setStatus] = useState<string>("all");
  const [q, setQ] = useState("");

  const [entityKey, setEntityKey] = useState("policy.");
  const [domainGroup, setDomainGroup] = useState<OntologyDomainGroup>("policies");
  const [newStatus, setNewStatus] = useState<OntologyStatus>("needs-review");
  const [attrsJson, setAttrsJson] = useState(DEFAULT_ATTRS_BY_GROUP.policies);
  const [formError, setFormError] = useState<string | null>(null);

  const queryParams = {
    q: q.trim() || undefined,
    namespace: namespace === "all" ? undefined : (namespace as OntologyNamespace),
    status: status === "all" ? undefined : (status as OntologyStatus),
    size: 50,
  };

  const listQuery = useQuery({
    queryKey: denQueryKeys.ontologyList(queryParams),
    queryFn: () => denApi.ontology.list(queryParams),
  });

  const createMutation = useMutation({
    mutationFn: denApi.ontology.create,
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["ontology"] });
      toast.show({
        title: isAdmin
          ? `엔티티 '${created.entityKey}'를 등록했습니다.`
          : `초안 '${created.entityKey}'를 제안했습니다.`,
        description: isAdmin ? undefined : "관리자 검토 후 verified 상태로 반영됩니다.",
        color: "success",
      });
      createDialogRef.current?.close();
    },
    onError: (err) => {
      setFormError(err instanceof ProblemDetailsError ? err.message : "등록에 실패했습니다.");
    },
  });

  const handleDomainGroupChange = (group: OntologyDomainGroup) => {
    setDomainGroup(group);
    setAttrsJson(DEFAULT_ATTRS_BY_GROUP[group]);
    const prefixMap: Record<OntologyDomainGroup, string> = {
      domains: "infra.domain.",
      accounts: "infra.account.",
      secrets: "secret.",
      products: "product.",
      policies: "policy.",
      roles: "role.",
      glossary: "glossary.",
      hr: "hr.",
    };
    setEntityKey(prefixMap[group]);
  };

  const handleCreateSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(attrsJson) as Record<string, unknown>;
    } catch {
      setFormError("속성(JSON) 구문이 올바르지 않습니다.");
      return;
    }
    createMutation.mutate({
      entityKey,
      domainGroup,
      status: isAdmin ? newStatus : "needs-review",
      attributes: parsed,
    });
  };

  const items = listQuery.data?.items ?? [];
  const hasFilter = Boolean(q.trim() || namespace !== "all" || status !== "all");

  return (
    <Page
      crumbs={[{ label: "지식 허브" }]}
      actions={
        isAdmin ? (
          <Link to="/admin/governance">
            <Button variant="outlined" size="s" start={<Icon name="check-circle" size={14} />}>
              승인 · 시드
            </Button>
          </Link>
        ) : null
      }
      create={
        <Button
          color="brand"
          variant="accent"
          size="s"
          start={<Icon name="plus" size={15} />}
          onClick={() => createDialogRef.current?.showModal()}
        >
          {isAdmin ? "새 엔티티" : "초안 제안"}
        </Button>
      }
      views={
        <Tabs
          label="레이어 1 네임스페이스 필터"
          value={namespace}
          onValueChange={setNamespace}
          variant="plain"
          size="s"
        >
          <TabsList>
            {NAMESPACE_TABS.map((tab) => (
              <TabsTab key={tab.value} value={tab.value}>
                {tab.label}
              </TabsTab>
            ))}
          </TabsList>
        </Tabs>
      }
      tools={
        <>
          <TextField
            size="s"
            aria-label="온톨로지 검색"
            placeholder="ID, 제목, 내용 검색..."
            start={<Icon name="search" size={15} />}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ width: "220px" }}
          />
          <Select
            size="s"
            aria-label="확정 상태 필터"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="all">모든 상태</option>
            <option value="verified">verified</option>
            <option value="inferred">inferred</option>
            <option value="needs-review">needs-review</option>
          </Select>
        </>
      }
    >
      {listQuery.isLoading ? (
        <div className="den-row" style={{ justifyContent: "center", padding: "48px 0" }}>
          <Spinner label="온톨로지 목록 불러오는 중" />
        </div>
      ) : items.length === 0 ? (
        <DenEmptyState
          kind={hasFilter ? "search" : "empty"}
          title="조건에 맞는 레이어 1 엔티티가 없습니다"
          description={
            isAdmin
              ? "새 엔티티를 등록하거나 운영·관리 > 승인·시드 관리에서 YAML 시드를 임포트하세요."
              : "검색 조건을 바꾸거나 새 지식 초안을 제안해 보세요."
          }
          actions={
            <Button
              color="brand"
              variant="accent"
              start={<Icon name="plus" size={15} />}
              onClick={() => createDialogRef.current?.showModal()}
            >
              {isAdmin ? "새 엔티티 등록" : "초안 제안"}
            </Button>
          }
        />
      ) : (
        <Card variant="outlined" size="s">
          <Table striped stickyHeader size="m">
            <thead>
              <tr>
                <th>레이어 1 ID</th>
                <th>제목</th>
                <th>그룹</th>
                <th>상태</th>
                <th>리비전</th>
                <th>수정 시각</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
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
                    <Badge variant="outlined" size="s">
                      {item.domainGroup}
                    </Badge>
                  </td>
                  <td>
                    <OntologyStatusBadge status={item.status} />
                  </td>
                  <td className="den-mono">v{item.currentRevisionNo}</td>
                  <td className="den-muted">{new Date(item.updatedAt).toLocaleString("ko-KR")}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      <ModalDialog
        id="create-ontology-dialog"
        ref={createDialogRef}
        size="l"
        label={isAdmin ? "새 레이어 1 엔티티 등록" : "레이어 1 지식 초안 제안"}
      >
        <form className="den-dialog-content" onSubmit={handleCreateSubmit}>
          <h2 className="den-dialog-title">
            {isAdmin ? "새 레이어 1 엔티티 등록" : "레이어 1 지식 초안 제안"}
          </h2>
          {!isAdmin ? (
            <Callout color="brand" size="s">
              <p>
                일반 팀원이 등록한 항목은 <code className="den-mono">needs-review</code> 상태로
                저장되며, 관리자 승인 후 <code className="den-mono">verified</code>로 확정됩니다.
              </p>
            </Callout>
          ) : null}
          {formError ? (
            <Callout color="danger" size="s">
              <p>{formError}</p>
            </Callout>
          ) : null}

          <FieldGroup>
            <Field label="도메인 그룹" required>
              <Select
                value={domainGroup}
                onChange={(e) => handleDomainGroupChange(e.target.value as OntologyDomainGroup)}
              >
                <option value="domains">domains (infra.domain.*)</option>
                <option value="accounts">accounts (infra.*)</option>
                <option value="secrets">secrets (secret.* — 위치표 전용)</option>
                <option value="products">products (product.*)</option>
                <option value="policies">policies (policy.*)</option>
                <option value="roles">roles (role.*)</option>
                <option value="glossary">glossary (glossary.*)</option>
                <option value="hr">hr (hr.*)</option>
              </Select>
            </Field>
            <Field label="레이어 1 ID (entity_key)" required>
              <TextField
                value={entityKey}
                onChange={(e) => setEntityKey(e.target.value)}
                required
              />
            </Field>
            {isAdmin ? (
              <Field label="초기 상태">
                <Select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value as OntologyStatus)}
                >
                  <option value="needs-review">needs-review</option>
                  <option value="inferred">inferred</option>
                  <option value="verified">verified</option>
                </Select>
              </Field>
            ) : null}
            <Field
              label="속성 (JSON)"
              description="실제 시크릿 값(토큰·API 키)을 포함하면 서버 도메인 스캐너가 저장을 차단합니다."
              required
            >
              <Textarea
                rows={8}
                resize="vertical"
                value={attrsJson}
                onChange={(e) => setAttrsJson(e.target.value)}
                className="den-mono"
              />
            </Field>
          </FieldGroup>

          <div className="den-row" style={{ justifyContent: "flex-end" }}>
            <Button variant="outlined" onClick={() => createDialogRef.current?.close()}>
              취소
            </Button>
            <Button
              type="submit"
              color="brand"
              variant="accent"
              loading={createMutation.isPending}
            >
              {isAdmin ? "등록" : "초안 제안"}
            </Button>
          </div>
        </form>
      </ModalDialog>
    </Page>
  );
}
