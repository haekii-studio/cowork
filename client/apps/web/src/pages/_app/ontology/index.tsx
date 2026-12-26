import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Spinner,
  Table,
  TableSortButton,
  useToast,
} from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type { OntologyNamespace, OntologyStatus } from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { isAdminRole } from "@/shared/lib/permissions";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import {
  DOMAIN_GROUP_LABELS,
  DOMAIN_GROUP_META,
  OntologyStatusBadge,
} from "@/shared/ui/status-badge";
import {
  TableControlBar,
  TableFilterChip,
  TableRowMenu,
  TableSortMenu,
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
      queryKey: coworkQueryKeys.ontologyList(DEFAULT_ONTOLOGY_LIST_PARAMS),
      queryFn: () => coworkApi.ontology.list(DEFAULT_ONTOLOGY_LIST_PARAMS),
    }),
  component: OntologyReadOnlyListPage,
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
  { value: "updated_desc", label: "최근 동기화순" },
  { value: "updated_asc", label: "오래된 순" },
  { value: "title_asc", label: "제목 가나다순" },
  { value: "title_desc", label: "제목 역순" },
] as const;

type StatusFilter = (typeof STATUS_FILTER_OPTIONS)[number]["value"];
type SortOption = (typeof SORT_OPTIONS)[number]["value"];

/**
 * Git 저장소(ontology/*.yaml) 자동 동기화 기반 읽기 전용 온톨로지 탐색기 (ADR-0009).
 * 웹 생성·수정·삭제를 제거하고 관계 그래프, 영향도 분석(ontology_impact), AI/MCP 검색에 집중합니다.
 */
function OntologyReadOnlyListPage() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = isAdminRole(user.role);
  const navigate = useNavigate();
  const toast = useToast();

  const [namespace, setNamespace] = useState<NamespaceFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [q, setQ] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("updated_desc");

  const debouncedQ = useDebouncedValue(q, 250);

  const queryParams = {
    q: debouncedQ.trim() || undefined,
    namespace: namespace === "all" ? undefined : (namespace as OntologyNamespace),
    status: status === "all" ? undefined : (status as OntologyStatus),
    size: 50,
  };

  const listQuery = useQuery({
    queryKey: coworkQueryKeys.ontologyList(queryParams),
    queryFn: () => coworkApi.ontology.list(queryParams),
    placeholderData: keepPreviousData,
  });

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

  const hasAnyFilter = Boolean(q.trim() || namespace !== "all" || status !== "all");
  const resetFilters = () => {
    setQ("");
    setNamespace("all");
    setStatus("all");
  };

  return (
    <Page
      crumbs={[{ label: "온톨로지 (읽기 전용)" }]}
      description="사내 Git 저장소(ontology/**/*.yaml)에서 자동 동기화되는 회사 제품·인프라·정책 관계 및 영향도 인덱스입니다."
      actions={
        <div className="cowork-row" style={{ gap: "8px" }}>
          <Badge variant="outlined" size="xs" className="cowork-desktop-only">
            Git 읽기 전용
          </Badge>
          {isAdmin ? (
            <Button
              render={<Link to="/admin/git" />}
              variant="outlined"
              size="s"
              className="cowork-header-mobile-circle"
              aria-label="Git 연동 설정"
              title="Git 연동 설정"
              start={<Icon name="git-branch" size={15} />}
            >
              <span className="cowork-desktop-only">Git 연동 설정</span>
            </Button>
          ) : null}
        </div>
      }
    >
      <TableControlBar
        searchValue={q}
        onSearchChange={setQ}
        searchPlaceholder="제목, 요약, 엔티티 ID 검색..."
        searchLabel="온톨로지 검색"
        filters={
          <>
            <TableFilterChip
              label="분류"
              icon="filter"
              value={namespace}
              defaultValue="all"
              options={NAMESPACE_FILTER_OPTIONS}
              onChange={setNamespace}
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
            onChange: (next) => setNamespace(next as NamespaceFilter),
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
        sort={
          <TableSortMenu
            value={sortBy}
            options={SORT_OPTIONS}
            onChange={setSortBy}
            ariaLabel="온톨로지 정렬"
          />
        }
      />

      {listQuery.isLoading ? (
        <div className="cowork-row" style={{ justifyContent: "center", padding: "48px 0" }}>
          <Spinner label="온톨로지 인덱스 불러오는 중" />
        </div>
      ) : (
        <div
          className="cowork-table-canvas"
          data-fetching={listQuery.isPlaceholderData ? "" : undefined}
        >
          <Table size="m">
            <thead>
              <tr>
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
                  <TableSortButton
                    onClick={() =>
                      setSortBy((prev) => (prev === "title_asc" ? "title_desc" : "title_asc"))
                    }
                  >
                    항목
                  </TableSortButton>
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
                  <TableSortButton
                    onClick={() =>
                      setSortBy((prev) =>
                        prev === "updated_desc" ? "updated_asc" : "updated_desc",
                      )
                    }
                  >
                    동기화
                  </TableSortButton>
                </th>
                <th scope="col" className="cowork-table-action-col" aria-label="작업" />
              </tr>
            </thead>
            <tbody>
              {sortedItems.length === 0 ? (
                <tr className="cowork-table-empty-row">
                  <td colSpan={5} className="cowork-table-empty-cell">
                    <CoworkEmptyState
                      size="m"
                      kind={hasAnyFilter ? "search" : "empty"}
                      title={
                        hasAnyFilter
                          ? "조건에 맞는 온톨로지 항목이 없습니다"
                          : "동기화된 온톨로지 데이터가 없습니다"
                      }
                      description={
                        hasAnyFilter
                          ? "검색어나 분류·상태 필터를 조정해 보세요."
                          : "Git 연동에서 사내 저장소의 ontology/**/*.yaml 파일을 동기화하면 관계 그래프와 영향도 분석이 활성화됩니다."
                      }
                      actions={
                        hasAnyFilter ? (
                          <Button variant="filled" size="s" onClick={resetFilters}>
                            필터 초기화
                          </Button>
                        ) : isAdmin ? (
                          <Button
                            render={<Link to="/admin/git" />}
                            color="brand"
                            variant="accent"
                            size="s"
                            start={<Icon name="git-branch" size={15} />}
                          >
                            Git 연동 설정
                          </Button>
                        ) : null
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
                  return (
                    <tr
                      key={item.id}
                      data-interactive=""
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest("a, button, [popover]")) return;
                        void navigate({
                          to: "/ontology/$entityKey",
                          params: { entityKey: item.entityKey },
                        });
                      }}
                    >
                      <td>
                        <div className="cowork-table-entity">
                          <div
                            className="cowork-table-icon"
                            data-tone={groupMeta.tone}
                            aria-hidden="true"
                          >
                            <Icon name={groupMeta.icon} size={18} />
                          </div>
                          <div className="cowork-table-entity-text">
                            <div className="cowork-table-title">
                              <Link
                                to="/ontology/$entityKey"
                                params={{ entityKey: item.entityKey }}
                                className="cowork-table-title-link"
                              >
                                {item.title}
                              </Link>
                            </div>
                            <div className="cowork-table-sub">
                              {item.summary ? `${item.summary} · ` : ""}
                              <span className="cowork-table-sub-code">{item.entityKey}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="cowork-table-cat">
                          {DOMAIN_GROUP_LABELS[item.domainGroup] ?? item.domainGroup}
                        </span>
                      </td>
                      <td>
                        <OntologyStatusBadge status={item.status} />
                      </td>
                      <td data-align="end">
                        <span
                          className="cowork-table-meta-rest"
                          title={formatFullDateTime(item.updatedAt)}
                        >
                          {formatRelativeDate(item.updatedAt)}
                        </span>
                      </td>
                      <td className="cowork-table-action-col">
                        <div className="cowork-table-more-wrap">
                          <TableRowMenu
                            label={`${item.title} 메뉴`}
                            items={[
                              {
                                id: "open",
                                label: "상세 · 영향도 보기",
                                icon: "layers",
                                onSelect: () => {
                                  void navigate({
                                    to: "/ontology/$entityKey",
                                    params: { entityKey: item.entityKey },
                                  });
                                },
                              },
                              {
                                id: "copy",
                                label: "엔티티 ID 복사",
                                icon: "copy",
                                onSelect: () => {
                                  void navigator.clipboard.writeText(item.entityKey);
                                  toast.show({
                                    title: `'${item.entityKey}' 복사됨`,
                                    color: "success",
                                  });
                                },
                              },
                            ]}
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
    </Page>
  );
}
