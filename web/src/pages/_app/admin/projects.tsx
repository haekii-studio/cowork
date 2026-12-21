import { useMemo, useRef, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Callout,
  Field,
  FieldGroup,
  ModalDialog,
  Select,
  Spinner,
  Table,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { ProblemDetailsError } from "@/shared/api/http";
import type { ProjectView } from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { CodeSnippet } from "@/shared/ui/code-snippet";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import { FlatSection } from "@/shared/ui/layout/settings-page";
import {
  CatalogTypeBadge,
  DriftStatusBadge,
  StatusDotBadge,
} from "@/shared/ui/status-badge";
import {
  TableControlBar,
  TableFilterChip,
  TableRowMenu,
} from "@/shared/ui/table-controls";

const PROJECT_VISIBILITY_OPTIONS = [
  { value: "all", label: "전체" },
  { value: "private", label: "사내 전용" },
  { value: "internal", label: "내부 전용" },
  { value: "public", label: "외부 공개" },
] as const;

type ProjectVisibilityFilter = (typeof PROJECT_VISIBILITY_OPTIONS)[number]["value"];

export const Route = createFileRoute("/_app/admin/projects")({
  loader: ({ context }) =>
    prefetchQuiet(context.queryClient, {
      queryKey: denQueryKeys.projects,
      queryFn: () => denApi.projects.list(),
    }),
  component: AdminProjectsPage,
});

function AdminProjectsPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const createDialogRef = useRef<HTMLDialogElement>(null);

  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [pendingDeleteProject, setPendingDeleteProject] = useState<ProjectView | null>(null);
  const [queryText, setQueryText] = useState("");
  const [visibilityFilter, setVisibilityFilter] = useState<ProjectVisibilityFilter>("all");
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [repoSlug, setRepoSlug] = useState("");
  const [productKey, setProductKey] = useState("");
  const [visibility, setVisibility] = useState<"public" | "private" | "internal">("private");
  const [formError, setFormError] = useState<string | null>(null);

  const projectsQuery = useQuery({
    queryKey: denQueryKeys.projects,
    queryFn: () => denApi.projects.list(),
  });

  const snippetsQuery = useQuery({
    queryKey: denQueryKeys.projectSnippets(selectedSlug ?? ""),
    queryFn: () => denApi.projects.snippets(selectedSlug!),
    enabled: selectedSlug !== null,
  });

  const createMutation = useMutation({
    mutationFn: denApi.projects.create,
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.projects });
      setSelectedSlug(created.slug);
      setSlug("");
      setName("");
      setRepoSlug("");
      setProductKey("");
      createDialogRef.current?.close();
      toast.show({
        title: `프로젝트 '${created.slug}'를 허용 목록에 등록했습니다.`,
        color: "success",
      });
    },
    onError: (err) => {
      setFormError(err instanceof ProblemDetailsError ? err.message : "등록에 실패했습니다.");
    },
  });

  const rotateMutation = useMutation({
    mutationFn: denApi.projects.rotateMarker,
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.projects });
      void queryClient.invalidateQueries({
        queryKey: denQueryKeys.projectSnippets(updated.slug),
      });
      toast.show({
        title: `'${updated.slug}' 연결 토큰을 재발급했습니다.`,
        description: "저장소 루트의 .den-project.json을 새 토큰으로 갱신하세요.",
        color: "warning",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: denApi.projects.remove,
    onSuccess: (_, deletedSlug) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.projects });
      if (selectedSlug === deletedSlug) {
        setSelectedSlug(null);
      }
      toast.show({ title: `프로젝트 '${deletedSlug}'를 비활성화했습니다.`, color: "neutral" });
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    createMutation.mutate({
      slug,
      name,
      repoSlug: repoSlug.trim() || null,
      ontologyProductKey: productKey.trim() || null,
      visibility,
    });
  };

  const projects = projectsQuery.data ?? [];
  const selectedProject = projects.find((p) => p.slug === selectedSlug) ?? null;

  const bindingsQuery = useQuery({
    queryKey: denQueryKeys.projectBindings(selectedProject?.id ?? ""),
    queryFn: () => denApi.catalog.listProjectBindings(selectedProject!.id),
    enabled: selectedProject !== null,
  });

  const bindings = bindingsQuery.data ?? [];

  return (
    <Page
      crumbs={[
        { label: "운영 · 관리", to: "/admin/governance" },
        { label: "허용된 프로젝트" },
      ]}
      description="등록된 팀 프로젝트에서만 외부 개발 도구(MCP) 연결을 허용해 개인 저장소와 섞이지 않도록 보호합니다."
      create={
        <Button
          color="brand"
          variant="accent"
          size="s"
          className="den-header-mobile-circle"
          aria-label="프로젝트 등록"
          title="프로젝트 등록"
          start={<Icon name="plus" size={18} />}
          onClick={() => createDialogRef.current?.showModal()}
        >
          <span className="den-desktop-only">프로젝트 등록</span>
        </Button>
      }
    >
      {projectsQuery.isLoading ? (
        <Spinner label="프로젝트 목록 불러오는 중" />
      ) : projects.length === 0 ? (
        <DenEmptyState
          kind="empty"
          title="등록된 프로젝트가 없습니다"
          description="MCP에 연결할 팀 프로젝트를 먼저 등록하세요."
          actions={
            <Button
              color="brand"
              variant="accent"
              size="s"
              start={<Icon name="plus" size={14} />}
              onClick={() => createDialogRef.current?.showModal()}
            >
              첫 프로젝트 등록
            </Button>
          }
        />
      ) : (
        <ProjectsTableSection
          projects={projects}
          selectedSlug={selectedSlug}
          onSelectSlug={setSelectedSlug}
          queryText={queryText}
          onQueryChange={setQueryText}
          visibilityFilter={visibilityFilter}
          onVisibilityFilterChange={setVisibilityFilter}
          rotatingSlug={rotateMutation.isPending ? rotateMutation.variables : null}
          onRotate={(s) => rotateMutation.mutate(s)}
          onRequestDelete={setPendingDeleteProject}
        />
      )}

      {selectedProject ? (
        <FlatSection
          title={`채택된 규칙 · 스킬 현황 (${selectedProject.name} · ${bindings.length}건)`}
          actions={<span className="den-mono den-muted">.agents/context.lock.json</span>}
        >
          {bindingsQuery.isLoading ? (
            <Spinner size="s" label="채택 규칙 현황 불러오는 중" />
          ) : bindings.length === 0 ? (
            <div className="den-muted">
              아직 이 프로젝트에 온보딩된 규칙·스킬이 없습니다. 에이전트에서{" "}
              <code className="den-mono">den_recommend_context</code> ·{" "}
              <code className="den-mono">den_pull_context</code>를 호출하면 자동으로 추적됩니다.
            </div>
          ) : (
            <div className="den-table-canvas">
              <Table size="m">
                <thead>
                  <tr>
                    <th scope="col">항목 · 배치 경로</th>
                    <th scope="col">유형</th>
                    <th scope="col">버전</th>
                    <th scope="col">상태</th>
                    <th scope="col" data-align="end">
                      최근 검진
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {bindings.map((b) => (
                    <tr key={b.id}>
                      <td>
                        <div className="den-table-entity-text">
                          <div className="den-table-title">{b.title}</div>
                          <div className="den-table-sub">
                            <span className="den-table-sub-code">{b.targetPath}</span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <CatalogTypeBadge itemType={b.itemType} />
                      </td>
                      <td className="den-mono">
                        v{b.lockedVersion}
                        {b.lockedVersion !== b.latestVersion ? (
                          <span className="den-muted"> → v{b.latestVersion}</span>
                        ) : null}
                      </td>
                      <td>
                        <DriftStatusBadge status={b.driftStatus} />
                      </td>
                      <td data-align="end">
                        <span
                          className="den-table-meta-rest"
                          title={b.lastCheckedAt ? formatFullDateTime(b.lastCheckedAt) : undefined}
                        >
                          {b.frozenReason ??
                            (b.lastCheckedAt ? formatRelativeDate(b.lastCheckedAt) : "-")}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </FlatSection>
      ) : null}

      {selectedSlug && snippetsQuery.data ? (
        <div className="den-grid-two">
          <CodeSnippet
            title=".mcp.json (프로젝트별 설정 권장)"
            description="Claude Code · Cursor 등 프로젝트 단위 MCP를 지원하는 도구용"
            code={JSON.stringify(snippetsQuery.data.mcpJson, null, 2)}
          />
          <CodeSnippet
            title=".den-project.json (저장소 루트 연결 파일)"
            description="전역 MCP만 지원하는 도구용 프로젝트 식별 파일"
            code={JSON.stringify(snippetsQuery.data.markerJson, null, 2)}
          />
        </div>
      ) : null}

      <ModalDialog
        id="create-project-dialog"
        ref={createDialogRef}
        size="m"
        label="허용 프로젝트 등록"
      >
        <form className="den-dialog-content" onSubmit={handleSubmit}>
          <div className="den-row-between">
            <h2 className="den-dialog-title">허용 프로젝트 등록</h2>
            <Button type="button" variant="plain" size="xs" aria-label="닫기" onClick={() => createDialogRef.current?.close()}>
              <Icon name="close" size={16} />
            </Button>
          </div>
          {formError ? (
            <Callout color="danger" size="s" role="alert">
              <p>{formError}</p>
            </Callout>
          ) : null}
          <FieldGroup>
            <div className="den-form-grid-2">
              <Field label="프로젝트 이름" required>
                <TextField variant="filled" placeholder="예: Co-op 플랫폼" value={name} onChange={(e) => setName(e.target.value)} required />
              </Field>
              <Field label="슬러그" required>
                <TextField variant="filled" placeholder="예: den" value={slug} onChange={(e) => setSlug(e.target.value)} required />
              </Field>
            </div>
            <div className="den-form-grid-2">
              <Field label="Git 저장소 (선택)">
                <TextField
                  variant="filled"
                  placeholder="org/repo"
                  value={repoSlug}
                  onChange={(e) => setRepoSlug(e.target.value)}
                />
              </Field>
              <Field label="공개 범위">
                <Select
                  variant="filled"
                  value={visibility}
                  onChange={(e) =>
                    setVisibility(e.target.value as "public" | "private" | "internal")
                  }
                >
                  <option value="private">사내 전용</option>
                  <option value="internal">내부 전용</option>
                  <option value="public">외부 공개</option>
                </Select>
              </Field>
            </div>
            <Field label="연결할 제품 지식 ID (선택)">
              <TextField
                variant="filled"
                placeholder="product.sample-app"
                value={productKey}
                onChange={(e) => setProductKey(e.target.value)}
              />
            </Field>
          </FieldGroup>
          <div className="den-linear-footer">
            <span />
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
                등록
              </Button>
            </div>
          </div>
        </form>
      </ModalDialog>

      <ConfirmAlertDialog
        id="delete-project-dialog"
        open={pendingDeleteProject !== null}
        title="프로젝트 허용을 해제할까요?"
        description={
          pendingDeleteProject ? (
            <>
              <strong>{pendingDeleteProject.name}</strong> (
              <code className="den-mono">{pendingDeleteProject.slug}</code>) 프로젝트가 비활성화되며
              연결된 외부 개발 도구의 MCP 호출이 차단됩니다.
            </>
          ) : null
        }
        confirmLabel="프로젝트 삭제"
        loading={deleteMutation.isPending}
        onCancel={() => setPendingDeleteProject(null)}
        onConfirm={() => {
          if (!pendingDeleteProject) return;
          deleteMutation.mutate(pendingDeleteProject.slug, {
            onSettled: () => setPendingDeleteProject(null),
          });
        }}
      />
    </Page>
  );
}

interface ProjectsTableSectionProps {
  projects: ProjectView[];
  selectedSlug: string | null;
  onSelectSlug: (slug: string) => void;
  queryText: string;
  onQueryChange: (value: string) => void;
  visibilityFilter: ProjectVisibilityFilter;
  onVisibilityFilterChange: (value: ProjectVisibilityFilter) => void;
  rotatingSlug: string | null;
  onRotate: (slug: string) => void;
  onRequestDelete: (project: ProjectView) => void;
}

function ProjectsTableSection({
  projects,
  selectedSlug,
  onSelectSlug,
  queryText,
  onQueryChange,
  visibilityFilter,
  onVisibilityFilterChange,
  rotatingSlug,
  onRotate,
  onRequestDelete,
}: ProjectsTableSectionProps) {
  const debouncedQuery = useDebouncedValue(queryText, 200);

  const filtered = useMemo(() => {
    const keyword = debouncedQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (visibilityFilter !== "all" && p.visibility !== visibilityFilter) return false;
      if (!keyword) return true;
      return (
        p.name.toLowerCase().includes(keyword) ||
        p.slug.toLowerCase().includes(keyword) ||
        (p.repoSlug ?? "").toLowerCase().includes(keyword) ||
        (p.ontologyProductKey ?? "").toLowerCase().includes(keyword)
      );
    });
  }, [projects, debouncedQuery, visibilityFilter]);

  const hasActiveFilters = Boolean(queryText.trim() || visibilityFilter !== "all");
  const resetFilters = () => {
    onQueryChange("");
    onVisibilityFilterChange("all");
  };

  const countLabel =
    filtered.length === projects.length
      ? `총 ${projects.length}개`
      : `${filtered.length} / ${projects.length}개`;

  return (
    <>
      <TableControlBar
        searchValue={queryText}
        onSearchChange={onQueryChange}
        searchPlaceholder="이름, 슬러그, 저장소 검색..."
        searchLabel="프로젝트 검색"
        filters={
          <TableFilterChip
            label="공개 범위"
            icon="filter"
            value={visibilityFilter}
            defaultValue="all"
            options={PROJECT_VISIBILITY_OPTIONS}
            onChange={onVisibilityFilterChange}
          />
        }
        filterGroups={[
          {
            id: "visibility",
            label: "공개 범위",
            value: visibilityFilter,
            defaultValue: "all",
            options: PROJECT_VISIBILITY_OPTIONS,
            onChange: (next) => onVisibilityFilterChange(next as ProjectVisibilityFilter),
          },
        ]}
        resultCount={filtered.length}
        resultUnit="개"
        hasActiveFilters={hasActiveFilters}
        onResetFilters={resetFilters}
        countLabel={countLabel}
      />

      <div className="den-table-canvas">
        <Table size="m">
          <thead>
            <tr>
              <th scope="col">프로젝트</th>
              <th scope="col">공개 범위</th>
              <th scope="col">상태</th>
              <th scope="col" className="den-table-action-col" aria-label="작업" />
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr className="den-table-empty-row">
                <td colSpan={4} className="den-table-empty-cell">
                  <DenEmptyState
                    size="s"
                    kind="search"
                    title="조건에 맞는 프로젝트가 없습니다"
                    description="검색어나 공개 범위 필터를 조정해 보세요."
                    actions={
                      <Button variant="filled" size="s" onClick={resetFilters}>
                        필터 초기화
                      </Button>
                    }
                  />
                </td>
              </tr>
            ) : (
              filtered.map((p) => {
                const isSelected = selectedSlug === p.slug;
                const visibilityLabel =
                  p.visibility === "public"
                    ? "외부 공개"
                    : p.visibility === "internal"
                      ? "내부 전용"
                      : "사내 전용";
                return (
                  <tr
                    key={p.id}
                    data-interactive=""
                    data-selected={isSelected ? "" : undefined}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest("a, button, [popover]")) return;
                      onSelectSlug(p.slug);
                    }}
                  >
                    <td>
                      <div className="den-table-entity">
                        <div
                          className="den-table-icon"
                          data-tone={isSelected ? "brand" : "neutral"}
                          aria-hidden="true"
                        >
                          <Icon name="folder" size={18} />
                        </div>
                        <div className="den-table-entity-text">
                          <div className="den-table-title">{p.name}</div>
                          <div className="den-table-sub">
                            <span className="den-table-sub-code">{p.slug}</span>
                            {p.repoSlug ? (
                              <>
                                {" · "}
                                <span className="den-table-sub-code">{p.repoSlug}</span>
                              </>
                            ) : null}
                            {p.ontologyProductKey ? (
                              <>
                                {" · "}
                                <span className="den-table-sub-code">{p.ontologyProductKey}</span>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="den-table-cat">{visibilityLabel}</span>
                    </td>
                    <td>
                      <StatusDotBadge color={p.isActive ? "success" : "neutral"}>
                        {p.isActive ? "활성" : "비활성"}
                      </StatusDotBadge>
                    </td>
                    <td className="den-table-action-col">
                      <div className="den-table-more-wrap">
                        <TableRowMenu
                          label={`${p.name} 프로젝트 작업 메뉴`}
                          items={[
                            {
                              id: "mcp",
                              label: "MCP 설정 보기",
                              icon: "code",
                              onSelect: () => onSelectSlug(p.slug),
                            },
                            {
                              id: "rotate",
                              label: "토큰 재발급",
                              icon: "refresh",
                              disabled: rotatingSlug === p.slug,
                              onSelect: () => onRotate(p.slug),
                            },
                            "separator",
                            {
                              id: "delete",
                              label: "프로젝트 삭제",
                              icon: "trash",
                              danger: true,
                              onSelect: () => onRequestDelete(p),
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
    </>
  );
}
