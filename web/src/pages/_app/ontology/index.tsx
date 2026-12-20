import { useMemo, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import {
  Button,
  Callout,
  Checkbox,
  ModalDialog,
  Select,
  Spinner,
  Table,
  TableSortButton,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  OntologyDomainGroup,
  OntologyEntitySummary,
  OntologyNamespace,
  OntologyStatus,
} from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { isAdminRole } from "@/shared/lib/permissions";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import {
  DOMAIN_GROUP_LABELS,
  DOMAIN_GROUP_META,
  OntologyStatusBadge,
} from "@/shared/ui/status-badge";
import { StructuredAttributesEditor } from "@/shared/ui/structured-attributes";
import {
  TableBulkDock,
  TableControlBar,
  TableFilterChip,
  TableRowMenu,
  TableSortMenu,
  type TableRowMenuItem,
} from "@/shared/ui/table-controls";

const DEFAULT_ONTOLOGY_LIST_PARAMS = {
  q: undefined,
  namespace: undefined,
  status: undefined,
  size: 50,
} as const;

export const Route = createFileRoute("/_app/ontology/")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: denQueryKeys.ontologyList(DEFAULT_ONTOLOGY_LIST_PARAMS),
      queryFn: () => denApi.ontology.list(DEFAULT_ONTOLOGY_LIST_PARAMS),
    }),
  component: OntologyListPage,
});

const NAMESPACE_FILTER_OPTIONS = [
  { value: "all", label: "전체" },
  { value: "product", label: "제품" },
  { value: "infra", label: "인프라" },
  { value: "secret", label: "보안 키" },
  { value: "policy", label: "정책" },
  { value: "role", label: "역할" },
  { value: "glossary", label: "용어" },
  { value: "hr", label: "인사" },
] as const;

type NamespaceFilter = (typeof NAMESPACE_FILTER_OPTIONS)[number]["value"];

const STATUS_FILTER_OPTIONS = [
  { value: "all", label: "전체" },
  { value: "verified", label: "승인됨" },
  { value: "inferred", label: "자동 추출" },
  { value: "needs-review", label: "검토 필요" },
] as const;

const SORT_OPTIONS = [
  { value: "updated_desc", label: "최근 수정순" },
  { value: "updated_asc", label: "오래된 순" },
  { value: "title_asc", label: "제목 가나다순" },
  { value: "title_desc", label: "제목 역순" },
] as const;

type StatusFilter = (typeof STATUS_FILTER_OPTIONS)[number]["value"];
type SortOption = (typeof SORT_OPTIONS)[number]["value"];

const DEFAULT_ATTRS_BY_GROUP: Record<OntologyDomainGroup, string> = {
  domains: JSON.stringify({ domain: "example.org", provider: "Cloudflare" }, null, 2),
  accounts: JSON.stringify({ email: "ops@example.org", purpose: "공용 인프라 관리" }, null, 2),
  secrets: JSON.stringify({ env: "EXAMPLE_TOKEN", stored_in: ["1Password / Vault"] }, null, 2),
  products: JSON.stringify(
    {
      name: "Sample App",
      repo: "org/sample-app",
      visibility: "private",
      owner: "",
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

  const [namespace, setNamespace] = useState<NamespaceFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [q, setQ] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("updated_desc");
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [mobileSelectMode, setMobileSelectMode] = useState(false);
  const [pendingDeleteItems, setPendingDeleteItems] = useState<OntologyEntitySummary[]>([]);

  const [entityKey, setEntityKey] = useState("policy.");
  const [domainGroup, setDomainGroup] = useState<OntologyDomainGroup>("policies");
  const [newStatus, setNewStatus] = useState<OntologyStatus>("needs-review");
  const [attrsJson, setAttrsJson] = useState(DEFAULT_ATTRS_BY_GROUP.policies);
  const [formError, setFormError] = useState<string | null>(null);

  const debouncedQ = useDebouncedValue(q, 250);

  const queryParams = {
    q: debouncedQ.trim() || undefined,
    namespace: namespace === "all" ? undefined : (namespace as OntologyNamespace),
    status: status === "all" ? undefined : (status as OntologyStatus),
    size: 50,
  };

  const listQuery = useQuery({
    queryKey: denQueryKeys.ontologyList(queryParams),
    queryFn: () => denApi.ontology.list(queryParams),
    placeholderData: keepPreviousData,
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

  const approveBatchMutation = useMutation({
    mutationFn: async (keys: string[]) => {
      const results = await Promise.allSettled(keys.map((key) => denApi.ontology.approve(key)));
      const failed = results.filter((r) => r.status === "rejected").length;
      return { total: keys.length, succeeded: keys.length - failed, failed };
    },
    onSuccess: ({ succeeded, failed }) => {
      void queryClient.invalidateQueries({ queryKey: ["ontology"] });
      setSelectedKeys(new Set());
      toast.show({
        title:
          failed === 0
            ? `${succeeded}개 지식을 승인했습니다.`
            : `${succeeded}개 승인 완료, ${failed}개 실패`,
        color: failed === 0 ? "success" : "warning",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "승인 처리에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const deleteBatchMutation = useMutation({
    mutationFn: async (keys: string[]) => {
      const results = await Promise.allSettled(keys.map((key) => denApi.ontology.remove(key)));
      const failed = results.filter((r) => r.status === "rejected").length;
      return { total: keys.length, succeeded: keys.length - failed, failed };
    },
    onSuccess: ({ succeeded, failed }) => {
      void queryClient.invalidateQueries({ queryKey: ["ontology"] });
      setSelectedKeys(new Set());
      setPendingDeleteItems([]);
      toast.show({
        title:
          failed === 0
            ? `${succeeded}개 지식을 삭제했습니다.`
            : `${succeeded}개 삭제 완료, ${failed}개 실패`,
        color: failed === 0 ? "success" : "warning",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "삭제에 실패했습니다.",
        color: "danger",
      });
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

  const sortedItems = useMemo(() => {
    const rawItems = listQuery.data?.items ?? [];
    const copy = [...rawItems];
    copy.sort((a, b) => {
      switch (sortBy) {
        case "updated_asc":
          return new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
        case "title_asc":
          return a.title.localeCompare(b.title, "ko");
        case "title_desc":
          return b.title.localeCompare(a.title, "ko");
        case "updated_desc":
        default:
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      }
    });
    return copy;
  }, [listQuery.data?.items, sortBy]);

  const visibleSelectedItems = useMemo(
    () => sortedItems.filter((item) => selectedKeys.has(item.entityKey)),
    [sortedItems, selectedKeys],
  );
  const selectedCount = visibleSelectedItems.length;
  const allSelected = sortedItems.length > 0 && selectedCount === sortedItems.length;
  const someSelected = selectedCount > 0 && !allSelected;
  const approvableSelectedKeys = visibleSelectedItems
    .filter((item) => item.status !== "verified")
    .map((item) => item.entityKey);

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(sortedItems.map((item) => item.entityKey)));
    }
  };

  const toggleSelectRow = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const hasAnyFilter = Boolean(q.trim() || namespace !== "all" || status !== "all");
  const resetFilters = () => {
    setQ("");
    setNamespace("all");
    setStatus("all");
    setSelectedKeys(new Set());
  };

  const toggleTitleSort = () => {
    setSortBy((prev) => (prev === "title_asc" ? "title_desc" : "title_asc"));
  };
  const toggleUpdatedSort = () => {
    setSortBy((prev) => (prev === "updated_desc" ? "updated_asc" : "updated_desc"));
  };

  return (
    <Page
      crumbs={[{ label: "지식 허브" }]}
      actions={
        isAdmin ? (
          <Button
            render={<Link to="/admin/governance" />}
            variant="outlined"
            size="s"
            className="den-header-mobile-circle"
            aria-label="검토 · 가져오기"
            title="검토 · 가져오기"
            start={<Icon name="check-circle" size={16} />}
          >
            <span className="den-desktop-only">검토 · 가져오기</span>
          </Button>
        ) : null
      }
      create={
        <Button
          color="brand"
          variant="accent"
          size="s"
          className="den-header-mobile-circle"
          aria-label={isAdmin ? "새 지식" : "등록 요청"}
          title={isAdmin ? "새 지식" : "등록 요청"}
          start={<Icon name="plus" size={18} />}
          onClick={() => createDialogRef.current?.showModal()}
        >
          <span className="den-desktop-only">{isAdmin ? "새 지식" : "등록 요청"}</span>
        </Button>
      }
    >
      <TableControlBar
        searchValue={q}
        onSearchChange={setQ}
        searchPlaceholder="제목, 요약, 지식 ID 검색..."
        searchLabel="회사 지식 검색"
        filters={
          <>
            <TableFilterChip
              label="분류"
              icon="filter"
              value={namespace}
              defaultValue="all"
              options={NAMESPACE_FILTER_OPTIONS}
              onChange={(next) => {
                setNamespace(next);
                setSelectedKeys(new Set());
              }}
            />
            <TableFilterChip
              label="상태"
              value={status}
              defaultValue="all"
              options={STATUS_FILTER_OPTIONS}
              onChange={setStatus}
            />
          </>
        }
        filterGroups={[
          {
            id: "namespace",
            label: "분류",
            value: namespace,
            defaultValue: "all",
            options: NAMESPACE_FILTER_OPTIONS,
            onChange: (next) => {
              setNamespace(next as NamespaceFilter);
              setSelectedKeys(new Set());
            },
          },
          {
            id: "status",
            label: "상태",
            value: status,
            defaultValue: "all",
            options: STATUS_FILTER_OPTIONS,
            onChange: (next) => setStatus(next as StatusFilter),
          },
        ]}
        sortGroup={{
          value: sortBy,
          defaultValue: "updated_desc",
          options: SORT_OPTIONS,
          onChange: (next) => setSortBy(next as SortOption),
        }}
        resultCount={listQuery.isLoading ? undefined : sortedItems.length}
        resultUnit="건"
        hasActiveFilters={hasAnyFilter}
        onResetFilters={resetFilters}
        countLabel={listQuery.isLoading ? undefined : `총 ${sortedItems.length}건`}
        selectionMode={mobileSelectMode}
        onToggleSelectionMode={
          isAdmin
            ? () => {
                setMobileSelectMode((prev) => {
                  if (prev) setSelectedKeys(new Set());
                  return !prev;
                });
              }
            : undefined
        }
        sort={
          <TableSortMenu
            value={sortBy}
            options={SORT_OPTIONS}
            onChange={setSortBy}
            ariaLabel="회사 지식 정렬"
          />
        }
      />

      {listQuery.isLoading ? (
        <div className="den-row" style={{ justifyContent: "center", padding: "48px 0" }}>
          <Spinner label="회사 지식 목록 불러오는 중" />
        </div>
      ) : (
        <div
          className={isAdmin ? "den-table-canvas den-table-selectable" : "den-table-canvas"}
          data-has-selection={selectedCount > 0 ? "" : undefined}
          data-mobile-select={mobileSelectMode ? "" : undefined}
          data-fetching={listQuery.isPlaceholderData ? "" : undefined}
        >
          <Table size="m">
            <thead>
              <tr>
                {isAdmin ? (
                  <th scope="col" className="den-table-check-col">
                    <Checkbox
                      size="s"
                      aria-label="전체 지식 선택"
                      checked={allSelected}
                      indeterminate={someSelected}
                      disabled={sortedItems.length === 0}
                      onChange={toggleSelectAll}
                    />
                  </th>
                ) : null}
                <th
                  scope="col"
                  aria-sort={
                    sortBy === "title_asc"
                      ? "ascending"
                      : sortBy === "title_desc"
                        ? "descending"
                        : "none"
                  }
                >
                  <TableSortButton onClick={toggleTitleSort}>항목</TableSortButton>
                </th>
                <th scope="col">분류</th>
                <th scope="col">상태</th>
                <th
                  scope="col"
                  data-align="end"
                  aria-sort={
                    sortBy === "updated_desc"
                      ? "descending"
                      : sortBy === "updated_asc"
                        ? "ascending"
                        : "none"
                  }
                >
                  <TableSortButton onClick={toggleUpdatedSort}>수정</TableSortButton>
                </th>
                <th scope="col" className="den-table-action-col" aria-label="작업" />
              </tr>
            </thead>
            <tbody>
              {sortedItems.length === 0 ? (
                <tr className="den-table-empty-row">
                  <td colSpan={isAdmin ? 6 : 5} className="den-table-empty-cell">
                    <DenEmptyState
                      size="s"
                      kind={hasAnyFilter ? "search" : "empty"}
                      title={
                        hasAnyFilter
                          ? "조건에 맞는 지식 항목이 없습니다"
                          : "등록된 회사 지식이 없습니다"
                      }
                      description={
                        hasAnyFilter
                          ? "검색어나 분류·상태 필터를 조정해 다시 확인해 보세요."
                          : isAdmin
                            ? "새 지식을 등록하거나 운영·관리 > 검토·일괄 가져오기에서 YAML 문서를 불러오세요."
                            : "새 회사 지식 등록을 요청해 보세요."
                      }
                      actions={
                        hasAnyFilter ? (
                          <Button variant="filled" size="s" onClick={resetFilters}>
                            필터 초기화
                          </Button>
                        ) : (
                          <Button
                            color="brand"
                            variant="accent"
                            size="s"
                            start={<Icon name="plus" size={15} />}
                            onClick={() => createDialogRef.current?.showModal()}
                          >
                            {isAdmin ? "새 지식 등록" : "등록 요청"}
                          </Button>
                        )
                      }
                    />
                  </td>
                </tr>
              ) : (
                sortedItems.map((item) => {
                  const groupMeta = DOMAIN_GROUP_META[item.domainGroup] ?? {
                    icon: "document" as const,
                    tone: "neutral" as const,
                  };
                  const isSelected = selectedKeys.has(item.entityKey);

                  const rowMenuItems: Array<TableRowMenuItem | "separator"> = [
                    {
                      id: "open",
                      label: isAdmin ? "상세 · 수정" : "상세 보기",
                      icon: "edit",
                      onSelect: () => {
                        void navigate({
                          to: "/ontology/$entityKey",
                          params: { entityKey: item.entityKey },
                        });
                      },
                    },
                    {
                      id: "copy",
                      label: "지식 ID 복사",
                      icon: "copy",
                      onSelect: () => {
                        void navigator.clipboard.writeText(item.entityKey);
                        toast.show({
                          title: `'${item.entityKey}' 복사됨`,
                          color: "success",
                        });
                      },
                    },
                  ];

                  if (isAdmin && item.status !== "verified") {
                    rowMenuItems.push({
                      id: "approve",
                      label: "승인 처리",
                      icon: "check",
                      disabled: approveBatchMutation.isPending,
                      onSelect: () => approveBatchMutation.mutate([item.entityKey]),
                    });
                  }

                  if (isAdmin) {
                    rowMenuItems.push("separator", {
                      id: "delete",
                      label: "삭제",
                      icon: "trash",
                      danger: true,
                      onSelect: () => setPendingDeleteItems([item]),
                    });
                  }

                  return (
                    <tr
                      key={item.id}
                      data-interactive=""
                      data-selected={isSelected ? "" : undefined}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest("a, button, input, [popover]")) return;
                        void navigate({
                          to: "/ontology/$entityKey",
                          params: { entityKey: item.entityKey },
                        });
                      }}
                    >
                      {isAdmin ? (
                        <td className="den-table-check-col">
                          <Checkbox
                            size="s"
                            aria-label={`${item.title} 선택`}
                            checked={isSelected}
                            onChange={() => toggleSelectRow(item.entityKey)}
                          />
                        </td>
                      ) : null}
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
                        <span
                          className="den-table-meta-rest"
                          title={formatFullDateTime(item.updatedAt)}
                        >
                          {formatRelativeDate(item.updatedAt)} · v{item.currentRevisionNo}
                        </span>
                      </td>
                      <td className="den-table-action-col">
                        <div className="den-table-more-wrap">
                          <TableRowMenu
                            label={`${item.title} 작업 메뉴`}
                            items={rowMenuItems}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </Table>
        </div>
      )}

      {isAdmin ? (
        <TableBulkDock
          count={selectedCount}
          onClear={() => setSelectedKeys(new Set())}
          actions={[
            ...(approvableSelectedKeys.length > 0
              ? [
                  {
                    id: "bulk-approve",
                    label:
                      approvableSelectedKeys.length === selectedCount
                        ? "일괄 승인"
                        : `승인 (${approvableSelectedKeys.length})`,
                    icon: "check" as const,
                    loading: approveBatchMutation.isPending,
                    onClick: () => approveBatchMutation.mutate(approvableSelectedKeys),
                  },
                ]
              : []),
            {
              id: "bulk-delete",
              label: "삭제",
              icon: "trash",
              danger: true,
              loading: deleteBatchMutation.isPending,
              onClick: () => setPendingDeleteItems(visibleSelectedItems),
            },
          ]}
        />
      ) : null}

      <ConfirmAlertDialog
        id="delete-ontology-items-dialog"
        open={pendingDeleteItems.length > 0}
        onCancel={() => setPendingDeleteItems([])}
        title={
          pendingDeleteItems.length === 1
            ? `'${pendingDeleteItems[0]?.title}' 지식을 삭제할까요?`
            : `선택한 지식 ${pendingDeleteItems.length}개를 삭제할까요?`
        }
        description={
          pendingDeleteItems.length === 1
            ? `지식 ID '${pendingDeleteItems[0]?.entityKey}'와 연결된 버전 이력이 목록에서 삭제됩니다.`
            : "선택한 회사 지식 항목들이 일괄 삭제되며, 삭제 후에는 되돌릴 수 없습니다."
        }
        confirmLabel="삭제"
        loading={deleteBatchMutation.isPending}
        onConfirm={() => {
          if (pendingDeleteItems.length > 0) {
            deleteBatchMutation.mutate(pendingDeleteItems.map((i) => i.entityKey));
          }
        }}
      />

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
              <Button
                type="button"
                variant="plain"
                size="s"
                onClick={() => createDialogRef.current?.close()}
              >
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
