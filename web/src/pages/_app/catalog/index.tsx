import { useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Button,
  Callout,
  Card,
  Field,
  FieldGroup,
  ModalDialog,
  SegmentedControl,
  Select,
  Spinner,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  CatalogItemType,
  CatalogRuntime,
  CatalogVisibility,
  OntologyStatus,
} from "@/shared/api/types";
import {
  SkillFolderPicker,
  type DetectedSkillFrontmatter,
  type SelectedSkillUploadFile,
} from "@/features/catalog/skill-folder-picker";
import { isAdminRole } from "@/shared/lib/permissions";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import {
  CatalogTypeBadge,
  OntologyStatusBadge,
  RuntimeBadge,
} from "@/shared/ui/status-badge";

export const Route = createFileRoute("/_app/catalog/")({
  component: CatalogPage,
});

const AUDIENCE_LABELS: Record<string, string> = {
  dev: "개발",
  all: "전사",
  ops: "운영",
};

const ORIGIN_LABELS: Record<string, string> = {
  local: "사내 등록",
  synced: "외부 동기화",
  feed: "외부 동기화",
};

function CatalogPage() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = isAdminRole(user.role);
  const queryClient = useQueryClient();
  const toast = useToast();
  const createItemDialogRef = useRef<HTMLDialogElement>(null);

  const [itemType, setItemType] = useState<string>("all");
  const [runtimeFilter, setRuntimeFilter] = useState<string>("all");
  const [visibility, setVisibility] = useState<string>("all");
  const [q, setQ] = useState("");

  const [newType, setNewType] = useState<CatalogItemType>("skill");
  const [newRuntime, setNewRuntime] = useState<CatalogRuntime>("universal");
  const [newSlug, setNewSlug] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newVis, setNewVis] = useState<CatalogVisibility>("org_private");
  const [newStatus, setNewStatus] = useState<OntologyStatus>("needs-review");
  const [newBody, setNewBody] = useState("# 절차\n\n1. 작업을 확인합니다.\n");
  const [newFiles, setNewFiles] = useState<SelectedSkillUploadFile[]>([]);
  const [newMcpSpec, setNewMcpSpec] = useState(
    JSON.stringify(
      {
        transport: "stdio",
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-github"],
        env_refs: [],
      },
      null,
      2,
    ),
  );
  const [itemFormError, setItemFormError] = useState<string | null>(null);

  const searchParams = {
    q: q.trim() || undefined,
    itemType: itemType === "all" ? undefined : (itemType as CatalogItemType),
    runtime: runtimeFilter === "all" ? undefined : (runtimeFilter as CatalogRuntime),
    visibility: visibility === "all" ? undefined : (visibility as CatalogVisibility),
    size: 48,
  };

  const catalogQuery = useQuery({
    queryKey: denQueryKeys.catalogList(searchParams),
    queryFn: () => denApi.catalog.list(searchParams),
  });

  const createItemMutation = useMutation({
    mutationFn: denApi.catalog.create,
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      toast.show({
        title: isAdmin
          ? `'${res.item.title}' 항목을 등록했습니다.`
          : `'${res.item.title}' 등록을 요청했습니다.`,
        description:
          res.warnings.length > 0
            ? `확인 필요 ${res.warnings.length}건`
            : isAdmin
              ? undefined
              : "관리자 승인 후 마켓스토어에 게시됩니다.",
        color: res.warnings.length > 0 ? "warning" : "success",
      });
      setNewSlug("");
      setNewTitle("");
      setNewDesc("");
      setNewFiles([]);
      createItemDialogRef.current?.close();
    },
    onError: (err) => {
      setItemFormError(err instanceof ProblemDetailsError ? err.message : "등록에 실패했습니다.");
    },
  });

  const handleCreateItem = (e: FormEvent) => {
    e.preventDefault();
    setItemFormError(null);
    let spec: Record<string, unknown> = {};
    if (newType === "mcp") {
      try {
        spec = JSON.parse(newMcpSpec) as Record<string, unknown>;
      } catch {
        setItemFormError("MCP 명세 JSON 구문이 올바르지 않습니다.");
        return;
      }
    }
    createItemMutation.mutate({
      itemType: newType,
      slug: newSlug,
      title: newTitle,
      description: newDesc,
      visibility: newVis,
      runtime: newRuntime,
      status: isAdmin ? newStatus : "needs-review",
      contentBody: newType === "skill" || newType === "guide" ? newBody : null,
      files:
        newType === "skill" && newFiles.length > 0
          ? newFiles.map((f) => ({
              relPath: f.relPath,
              content: f.content,
              contentBase64: f.contentBase64,
              mimeType: f.mimeType,
              isBinary: f.isBinary,
              executable: f.executable,
            }))
          : undefined,
      spec,
    });
  };

  const handleTypeChange = (next: CatalogItemType) => {
    setNewType(next);
    if (next === "guide" || next === "bundle") {
      setNewRuntime("workspace");
    } else if (newRuntime === "workspace" && next === "mcp") {
      setNewRuntime("universal");
    }
  };

  const handleDetectedSkillMd = (content: string, meta: DetectedSkillFrontmatter) => {
    setNewBody(content);
    if (!newSlug.trim() && meta.slug) setNewSlug(meta.slug);
    if (!newTitle.trim() && meta.title) setNewTitle(meta.title);
    if (!newDesc.trim() && meta.description) setNewDesc(meta.description);
  };

  const items = catalogQuery.data?.items ?? [];
  const hasFilter = Boolean(
    q.trim() || itemType !== "all" || runtimeFilter !== "all" || visibility !== "all",
  );

  return (
    <Page
      crumbs={[{ label: "마켓스토어" }]}
      toolsActive={Boolean(q.trim() || runtimeFilter !== "all" || visibility !== "all")}
      actions={
        isAdmin ? (
          <Button
            render={<Link to="/admin/feeds" />}
            variant="outlined"
            size="s"
            start={<Icon name="refresh" size={14} />}
          >
            외부 스킬 동기화
          </Button>
        ) : null
      }
      create={
        <Button
          color="brand"
          variant="accent"
          size="s"
          start={<Icon name="plus" size={15} />}
          onClick={() => createItemDialogRef.current?.showModal()}
        >
          {isAdmin ? "스킬 · 도구 등록" : "등록 요청"}
        </Button>
      }
      views={
        <SegmentedControl
          label="카탈로그 유형"
          size="s"
          fit="content"
          value={itemType}
          onValueChange={setItemType}
          options={[
            { value: "all", label: "전체" },
            { value: "guide", label: "가이드" },
            { value: "skill", label: "스킬" },
            { value: "mcp", label: "승인 MCP" },
            { value: "bundle", label: "번들" },
          ]}
        />
      }
      tools={
        <>
          <TextField
            size="s"
            aria-label="카탈로그 검색"
            placeholder="스킬, MCP, 태그 검색..."
            start={<Icon name="search" size={15} />}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <Select
            size="s"
            aria-label="실행 환경"
            value={runtimeFilter}
            onChange={(e) => setRuntimeFilter(e.target.value)}
          >
            <option value="all">전체 실행 환경</option>
            <option value="workspace">코딩 에이전트용</option>
            <option value="assistant">AI 비서용</option>
            <option value="universal">공통</option>
          </Select>
          <Select
            size="s"
            aria-label="공개 범위"
            value={visibility}
            onChange={(e) => setVisibility(e.target.value)}
          >
            <option value="all">전체 공개 범위</option>
            <option value="public">외부 공개</option>
            <option value="org_private">사내 전용</option>
          </Select>
        </>
      }
    >
      {catalogQuery.isLoading ? (
        <div className="den-row" style={{ justifyContent: "center", padding: "48px 0" }}>
          <Spinner label="마켓스토어 불러오는 중" />
        </div>
      ) : items.length === 0 ? (
        <DenEmptyState
          kind={hasFilter ? "search" : "empty"}
          title="등록된 스킬이나 도구가 없습니다"
          description={
            isAdmin
              ? "사내 스킬을 등록하거나 운영·관리 > 외부 스킬 동기화에서 공개 저장소를 연결하세요."
              : "조건을 변경하거나 새 스킬·도구 등록을 요청해 보세요."
          }
          actions={
            <Button
              color="brand"
              variant="accent"
              start={<Icon name="plus" size={15} />}
              onClick={() => createItemDialogRef.current?.showModal()}
            >
              {isAdmin ? "첫 항목 등록" : "등록 요청"}
            </Button>
          }
        />
      ) : (
        <div className="den-grid-cards">
          {items.map((item) => (
            <Card
              key={item.id}
              variant="outlined"
              size="m"
              header={
                <div className="den-stack-xs">
                  <div className="den-row-between">
                    <CatalogTypeBadge itemType={item.itemType} />
                    {item.status !== "verified" ? (
                      <OntologyStatusBadge status={item.status} />
                    ) : (
                      <span className="den-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                        {item.visibility === "public" ? "외부 공개" : "사내 전용"}
                      </span>
                    )}
                  </div>
                  <Link
                    to="/catalog/$itemType/$slug"
                    params={{ itemType: item.itemType, slug: item.slug }}
                    className="hkui-card-link"
                    style={{
                      fontWeight: 700,
                      fontSize: "var(--hkui-sys-font-size-l)",
                    }}
                  >
                    {item.title}
                  </Link>
                  <div className="den-mono den-muted">{item.canonicalKey}</div>
                </div>
              }
              footer={
                <div className="den-row-between">
                  <div className="den-row" style={{ gap: "var(--hkui-sys-space-xs)" }}>
                    <RuntimeBadge runtime={item.runtime} />
                    <span className="den-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                      {AUDIENCE_LABELS[item.audience] ?? item.audience} ·{" "}
                      {ORIGIN_LABELS[item.origin] ?? item.origin}
                    </span>
                  </div>
                  <span className="den-mono den-muted den-tabular">v{item.version}</span>
                </div>
              }
            >
              <p style={{ margin: 0, fontSize: "var(--hkui-sys-font-size-s)" }}>
                {item.description}
              </p>
            </Card>
          ))}
        </div>
      )}

      <ModalDialog
        id="create-catalog-item-dialog"
        ref={createItemDialogRef}
        size="l"
        label={isAdmin ? "스킬 · 도구 등록" : "스킬 · 도구 등록 요청"}
      >
        <form className="den-dialog-content" onSubmit={handleCreateItem}>
          <h2 className="den-dialog-title">
            {isAdmin ? "스킬 · MCP · 번들 등록" : "스킬 · 도구 등록 요청"}
          </h2>
          {!isAdmin ? (
            <Callout color="brand" size="s">
              <p>
                요청한 항목은 <strong>검토 필요</strong> 상태로 접수되며, 관리자 승인 후
                마켓스토어에 게시됩니다.
              </p>
            </Callout>
          ) : null}
          {itemFormError ? (
            <Callout color="danger" size="s" role="alert">
              <p>{itemFormError}</p>
            </Callout>
          ) : null}
          <FieldGroup>
            <Field label="항목 유형" required>
              <Select
                value={newType}
                onChange={(e) => handleTypeChange(e.target.value as CatalogItemType)}
              >
                <option value="guide">가이드 (docs/guides/*.md)</option>
                <option value="skill">스킬 (.agents/skills/*/SKILL.md)</option>
                <option value="mcp">승인 MCP 명세</option>
                <option value="bundle">스택 번들</option>
              </Select>
            </Field>
            <Field label="슬러그 (소문자·하이픈)" required>
              <TextField
                placeholder="예: repo-security-check"
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value)}
                required
              />
            </Field>
            <Field label="표시 이름" required>
              <TextField
                placeholder="항목 제목"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                required
              />
            </Field>
            <Field label="설명" required>
              <TextField
                placeholder="언제·왜 사용하는지 간결히 설명"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                required
              />
            </Field>
            {newType === "skill" ? (
              <Field
                label="스킬 폴더 · 하위 첨부 파일 (선택)"
                description="폴더를 통째로 선택하면 SKILL.md 본문과 references/·scripts/·assets/ 하위 파일(이미지·문서 템플릿 포함)이 자동 분류됩니다."
              >
                <SkillFolderPicker
                  files={newFiles}
                  onChange={setNewFiles}
                  onSkillMdDetected={handleDetectedSkillMd}
                  hint="파일 실물은 Den CAS 파일 스토리지에 중복 제거 보관됩니다 (파일당 최대 10MB, 최대 200개)."
                />
              </Field>
            ) : null}
            {newType === "skill" || newType === "guide" ? (
              <Field
                label={newType === "guide" ? "가이드 마크다운 본문" : "SKILL.md 본문"}
                description={
                  newType === "guide"
                    ? "프로젝트의 docs/guides/<slug>.md로 배포되며 AGENTS.md에 자동 연결됩니다."
                    : "500줄 이하 권장. 시크릿·프롬프트 인젝션 패턴을 자동 검사합니다."
                }
              >
                <Textarea
                  rows={8}
                  value={newBody}
                  onChange={(e) => setNewBody(e.target.value)}
                  className="den-mono"
                />
              </Field>
            ) : null}
            {newType === "mcp" ? (
              <Field
                label="MCP 연결 명세 (JSON)"
                description="실제 시크릿 값 없이 env_refs(secret.*) 이름표만 기록합니다."
              >
                <Textarea
                  rows={8}
                  value={newMcpSpec}
                  onChange={(e) => setNewMcpSpec(e.target.value)}
                  className="den-mono"
                />
              </Field>
            ) : null}
          </FieldGroup>

          <details className="den-details-disclosure">
            <summary>실행 환경 · 공개 범위 설정 (기본: {newRuntime === "workspace" ? "코딩 에이전트" : newRuntime === "assistant" ? "AI 비서" : "공통"} · {newVis === "public" ? "외부 공개" : "사내 전용"})</summary>
            <FieldGroup>
              <Field
                label="실행 환경"
                description="코딩 에이전트 전용 스킬은 프로젝트 Git에 설치되며 웹 AI 비서 목록에는 나타나지 않습니다."
              >
                <Select
                  value={newRuntime}
                  onChange={(e) => setNewRuntime(e.target.value as CatalogRuntime)}
                >
                  <option value="workspace">코딩 에이전트용 (Claude Code · Codex · Antigravity)</option>
                  <option value="assistant">웹 AI 비서용 (전 직원 · Git 불필요)</option>
                  <option value="universal">공통 (웹 AI 비서 + 코딩 에이전트 모두)</option>
                </Select>
              </Field>
              <Field label="공개 범위">
                <Select
                  value={newVis}
                  onChange={(e) => setNewVis(e.target.value as CatalogVisibility)}
                >
                  <option value="org_private">사내 전용</option>
                  <option value="public">외부 공개</option>
                </Select>
              </Field>
              {isAdmin ? (
                <Field label="초기 상태">
                  <Select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as OntologyStatus)}
                  >
                    <option value="needs-review">검토 필요</option>
                    <option value="verified">승인됨</option>
                  </Select>
                </Field>
              ) : null}
            </FieldGroup>
          </details>

          <div className="den-row-end">
            <Button variant="outlined" onClick={() => createItemDialogRef.current?.close()}>
              취소
            </Button>
            <Button
              type="submit"
              color="brand"
              variant="accent"
              loading={createItemMutation.isPending}
            >
              {isAdmin ? "등록" : "등록 요청"}
            </Button>
          </div>
        </form>
      </ModalDialog>
    </Page>
  );
}
