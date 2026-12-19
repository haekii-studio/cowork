import { useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Button,
  Callout,
  ModalDialog,
  Select,
  Spinner,
  Table,
  Tabs,
  TabsList,
  TabsTab,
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
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { isAdminRole } from "@/shared/lib/permissions";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import {
  DOMAIN_GROUP_LABELS,
  DOMAIN_GROUP_META,
  OntologyStatusBadge,
} from "@/shared/ui/status-badge";
import { StructuredAttributesEditor } from "@/shared/ui/structured-attributes";

export const Route = createFileRoute("/_app/ontology/")({
  component: OntologyListPage,
});

const NAMESPACE_TABS: Array<{ value: string; label: string }> = [
  { value: "all", label: "전체" },
  { value: "product", label: "제품" },
  { value: "infra", label: "인프라" },
  { value: "secret", label: "보안 키" },
  { value: "policy", label: "정책" },
  { value: "role", label: "역할" },
  { value: "glossary", label: "용어" },
  { value: "hr", label: "인사" },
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
  const navigate = useNavigate();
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
          ? `지식 항목 '${created.entityKey}'를 등록했습니다.`
          : `'${created.entityKey}' 등록을 요청했습니다.`,
        description: isAdmin ? undefined : "관리자 검토 후 승인됨 상태로 반영됩니다.",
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
      toolsActive={Boolean(q.trim() || status !== "all")}
      actions={
        isAdmin ? (
          <Button
            render={<Link to="/admin/governance" />}
            variant="outlined"
            size="s"
            start={<Icon name="check-circle" size={14} />}
          >
            검토 · 가져오기
          </Button>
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
          {isAdmin ? "새 지식" : "등록 요청"}
        </Button>
      }
      views={
        <Tabs
          label="회사 지식 분류 필터"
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
            aria-label="회사 지식 검색"
            placeholder="ID, 제목, 내용 검색..."
            start={<Icon name="search" size={15} />}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <Select
            size="s"
            aria-label="승인 상태 필터"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="all">모든 상태</option>
            <option value="verified">승인됨</option>
            <option value="inferred">자동 추출</option>
            <option value="needs-review">검토 필요</option>
          </Select>
        </>
      }
    >
      {listQuery.isLoading ? (
        <div className="den-row" style={{ justifyContent: "center", padding: "48px 0" }}>
          <Spinner label="회사 지식 목록 불러오는 중" />
        </div>
      ) : items.length === 0 ? (
        <DenEmptyState
          kind={hasFilter ? "search" : "empty"}
          title="조건에 맞는 지식 항목이 없습니다"
          description={
            isAdmin
              ? "새 지식을 등록하거나 운영·관리 > 검토·일괄 가져오기에서 YAML 문서를 불러오세요."
              : "검색 조건을 바꾸거나 새 지식 등록을 요청해 보세요."
          }
          actions={
            <Button
              color="brand"
              variant="accent"
              start={<Icon name="plus" size={15} />}
              onClick={() => createDialogRef.current?.showModal()}
            >
              {isAdmin ? "새 지식 등록" : "등록 요청"}
            </Button>
          }
        />
      ) : (
        <div className="den-table-canvas">
          <Table size="m">
            <thead>
              <tr>
                <th scope="col">항목</th>
                <th scope="col">분류</th>
                <th scope="col">상태</th>
                <th scope="col" data-align="end">
                  수정
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const groupMeta = DOMAIN_GROUP_META[item.domainGroup] ?? {
                  icon: "document" as const,
                  tone: "neutral" as const,
                };
                return (
                  <tr
                    key={item.id}
                    data-interactive=""
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest("a, button")) return;
                      void navigate({
                        to: "/ontology/$entityKey",
                        params: { entityKey: item.entityKey },
                      });
                    }}
                  >
                    <td>
                      <div className="den-table-entity">
                        <div
                          className="den-table-icon"
                          data-tone={groupMeta.tone}
                          aria-hidden="true"
                        >
                          <Icon name={groupMeta.icon} size={18} />
                        </div>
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
                      </div>
                    </td>
                    <td>
                      <span className="den-table-cat">
                        {DOMAIN_GROUP_LABELS[item.domainGroup] ?? item.domainGroup}
                      </span>
                    </td>
                    <td>
                      <OntologyStatusBadge status={item.status} />
                    </td>
                    <td data-align="end">
                      <div className="den-table-meta-cell">
                        <span
                          className="den-table-meta-rest den-table-meta-rest--swap"
                          title={formatFullDateTime(item.updatedAt)}
                        >
                          {formatRelativeDate(item.updatedAt)} · v{item.currentRevisionNo}
                        </span>
                        <div className="den-table-row-actions">
                          <Button
                            type="button"
                            variant="plain"
                            size="xs"
                            aria-label={`${item.entityKey} ID 복사`}
                            onClick={() => {
                              void navigator.clipboard.writeText(item.entityKey);
                              toast.show({
                                title: `'${item.entityKey}' 복사됨`,
                                color: "success",
                              });
                            }}
                          >
                            <Icon name="copy" size={14} />
                          </Button>
                          <Button
                            render={
                              <Link
                                to="/ontology/$entityKey"
                                params={{ entityKey: item.entityKey }}
                              />
                            }
                            variant="plain"
                            size="xs"
                            aria-label={`${item.title} 상세 보기`}
                          >
                            <Icon name="chevron-right" size={15} />
                          </Button>
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </div>
      )}

      <ModalDialog
        id="create-ontology-dialog"
        ref={createDialogRef}
        size="l"
        label={isAdmin ? "새 회사 지식 등록" : "회사 지식 등록 요청"}
      >
        <form className="den-dialog-content" onSubmit={handleCreateSubmit}>
          <div className="den-row-between">
            <h2 className="den-dialog-title">
              {isAdmin ? "새 회사 지식" : "회사 지식 등록 요청"}
            </h2>
            <Button
              type="button"
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => createDialogRef.current?.close()}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>

          {!isAdmin ? (
            <Callout color="brand" size="s">
              <p>
                팀원이 등록한 항목은 <strong>검토 필요</strong> 상태로 저장되며, 관리자 승인 후
                공식 지식으로 반영됩니다.
              </p>
            </Callout>
          ) : null}
          {formError ? (
            <Callout color="danger" size="s" role="alert">
              <p>{formError}</p>
            </Callout>
          ) : null}

          {/* Linear 스타일 상단 메타데이터 스트립 */}
          <div className="den-linear-prop-strip">
            <Select
              variant="filled"
              size="s"
              aria-label="분류"
              value={domainGroup}
              onChange={(e) => handleDomainGroupChange(e.target.value as OntologyDomainGroup)}
            >
              <option value="policies">정책</option>
              <option value="products">제품</option>
              <option value="domains">도메인</option>
              <option value="accounts">공용 계정</option>
              <option value="secrets">보안 키 위치표</option>
              <option value="roles">역할</option>
              <option value="glossary">용어</option>
              <option value="hr">인사</option>
            </Select>
            {isAdmin ? (
              <Select
                variant="filled"
                size="s"
                aria-label="초기 상태"
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as OntologyStatus)}
              >
                <option value="needs-review">검토 필요</option>
                <option value="inferred">자동 추출</option>
                <option value="verified">승인됨</option>
              </Select>
            ) : null}
            <div style={{ flex: "1 1 200px" }}>
              <TextField
                variant="filled"
                size="s"
                aria-label="지식 ID"
                placeholder="지식 ID (예: policy.security-review)"
                value={entityKey}
                onChange={(e) => setEntityKey(e.target.value)}
                required
              />
            </div>
          </div>

          <StructuredAttributesEditor jsonText={attrsJson} onJsonChange={setAttrsJson} rows={8} />

          <div className="den-linear-footer">
            <span className="den-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
              실제 비밀번호나 API 키 원문은 저장하지 않습니다.
            </span>
            <div className="den-row">
              <Button type="button" variant="plain" size="s" onClick={() => createDialogRef.current?.close()}>
                취소
              </Button>
              <Button
                type="submit"
                color="brand"
                variant="accent"
                size="s"
                loading={createMutation.isPending}
              >
                {isAdmin ? "등록" : "등록 요청"}
              </Button>
            </div>
          </div>
        </form>
      </ModalDialog>
    </Page>
  );
}
