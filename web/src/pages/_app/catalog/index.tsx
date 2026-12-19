import { useMemo, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Field,
  ModalDialog,
  SegmentedControl,
  Select,
  Spinner,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import {
  CATALOG_TYPE_SHORT_LABELS,
  CatalogAppIcon,
  CatalogMediaUploader,
  CatalogProductCover,
} from "@/features/catalog/catalog-artwork";
import {
  SkillFolderPicker,
  type DetectedSkillFrontmatter,
  type SelectedSkillUploadFile,
} from "@/features/catalog/skill-folder-picker";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  CatalogItemSummary,
  CatalogItemType,
  CatalogRuntime,
  CatalogVisibility,
  OntologyStatus,
} from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import { OntologyStatusBadge } from "@/shared/ui/status-badge";

export const Route = createFileRoute("/_app/catalog/")({
  component: CatalogPage,
});

const RUNTIME_SHORT_LABELS: Record<CatalogRuntime, string> = {
  workspace: "코딩 에이전트",
  assistant: "AI 비서",
  universal: "AI 비서 · 코딩 공통",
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
  const [featuredIndex, setFeaturedIndex] = useState(0);

  const [newType, setNewType] = useState<CatalogItemType>("skill");
  const [newRuntime, setNewRuntime] = useState<CatalogRuntime>("universal");
  const [newSlug, setNewSlug] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newTags, setNewTags] = useState("");
  const [newIconUrl, setNewIconUrl] = useState<string | null>(null);
  const [newScreenshots, setNewScreenshots] = useState<string[]>([]);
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
          ? `'${res.item.title}' 항목을 마켓스토어에 게시했습니다.`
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
      setNewTags("");
      setNewIconUrl(null);
      setNewScreenshots([]);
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
    const parsedTags = newTags
      .split(",")
      .map((t) => t.trim().replace(/^#/, "").toLowerCase())
      .filter(Boolean)
      .slice(0, 10);

    createItemMutation.mutate({
      itemType: newType,
      slug: newSlug,
      title: newTitle,
      description: newDesc,
      visibility: newVis,
      runtime: newRuntime,
      status: isAdmin ? newStatus : "needs-review",
      iconUrl: newIconUrl,
      screenshots: newScreenshots,
      tags: parsedTags.length > 0 ? parsedTags : undefined,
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

  const items = useMemo(() => catalogQuery.data?.items ?? [], [catalogQuery.data]);
  const hasFilter = Boolean(
    q.trim() || itemType !== "all" || runtimeFilter !== "all" || visibility !== "all",
  );

  // 스포트라이트 후보: 이미지가 있거나 승인된 스킬/MCP 우선으로 최대 4종 선별
  const featuredItems = useMemo<CatalogItemSummary[]>(() => {
    if (hasFilter || items.length === 0) return [];
    const scored = [...items].sort((a, b) => {
      const score = (x: CatalogItemSummary) =>
        (x.screenshots.length > 0 ? 4 : 0) +
        (x.iconUrl ? 2 : 0) +
        (x.status === "verified" ? 2 : 0) +
        (x.itemType === "skill" ? 1 : 0);
      return score(b) - score(a);
    });
    return scored.slice(0, Math.min(4, scored.length));
  }, [hasFilter, items]);

  const activeFeatured = featuredItems[featuredIndex % Math.max(1, featuredItems.length)] ?? null;

  return (
    <Page
      crumbs={[{ label: "마켓스토어" }]}
      maxWidth={1280}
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
            { value: "skill", label: "스킬" },
            { value: "mcp", label: "MCP 도구" },
            { value: "guide", label: "가이드" },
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
            <option value="all">모든 실행 환경</option>
            <option value="assistant">AI 비서용</option>
            <option value="workspace">코딩 에이전트용</option>
            <option value="universal">공통</option>
          </Select>
          <Select
            size="s"
            aria-label="공개 범위"
            value={visibility}
            onChange={(e) => setVisibility(e.target.value)}
          >
            <option value="all">모든 공개 범위</option>
            <option value="public">외부 공개</option>
            <option value="org_private">사내 전용</option>
          </Select>
        </>
      }
    >
      {catalogQuery.isLoading ? (
        <div className="den-row" style={{ justifyContent: "center", padding: "64px 0" }}>
          <Spinner label="마켓스토어 불러오는 중" />
        </div>
      ) : items.length === 0 ? (
        <DenEmptyState
          kind={hasFilter ? "search" : "empty"}
          title="등록된 스킬이나 도구가 없습니다"
          description={
            isAdmin
              ? "사내 스킬을 등록하거나 외부 스킬 동기화에서 공개 저장소를 연결해 마켓스토어를 채워 보세요."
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
        <div className="den-store-shell">
          {/* 스포트라이트 쇼케이스 (기본 전체 화면에서 제품 감성 강조) */}
          {activeFeatured ? (
            <section className="den-store-spotlight" aria-label="추천 스킬과 도구">
              <div className="den-store-spotlight-info">
                <div className="den-row" style={{ gap: "var(--hkui-sys-space-xs)" }}>
                  <Badge color="brand" variant="filled-outlined" size="xs">
                    추천 {CATALOG_TYPE_SHORT_LABELS[activeFeatured.itemType]}
                  </Badge>
                  <span className="den-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                    {RUNTIME_SHORT_LABELS[activeFeatured.runtime]} · v{activeFeatured.version}
                  </span>
                </div>

                <div className="den-store-spotlight-head">
                  <CatalogAppIcon item={activeFeatured} size="l" />
                  <div className="den-stack-2xs" style={{ minWidth: 0 }}>
                    <h2 className="den-store-spotlight-title">{activeFeatured.title}</h2>
                    <p className="den-store-spotlight-desc">{activeFeatured.description}</p>
                  </div>
                </div>

                <div className="den-row" style={{ gap: "var(--hkui-sys-space-s)" }}>
                  <Button
                    render={
                      <Link
                        to="/catalog/$itemType/$slug"
                        params={{ itemType: activeFeatured.itemType, slug: activeFeatured.slug }}
                      />
                    }
                    color="brand"
                    variant="accent"
                    size="m"
                    end={<Icon name="arrow-right" size={15} />}
                  >
                    상세 보기
                  </Button>
                  {featuredItems.length > 1 ? (
                    <div className="den-store-spotlight-dots" role="tablist" aria-label="추천 항목 전환">
                      {featuredItems.map((candidate, idx) => (
                        <button
                          key={candidate.id}
                          type="button"
                          role="tab"
                          aria-selected={candidate.id === activeFeatured.id}
                          className="den-store-spotlight-dot"
                          onClick={() => setFeaturedIndex(idx)}
                          title={candidate.title}
                        >
                          <CatalogAppIcon item={candidate} size="s" />
                          <span>{candidate.title}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>

              <Link
                to="/catalog/$itemType/$slug"
                params={{ itemType: activeFeatured.itemType, slug: activeFeatured.slug }}
                className="den-store-spotlight-visual"
                aria-label={`${activeFeatured.title} 상세 페이지로 이동`}
              >
                <CatalogProductCover item={activeFeatured} variant="hero" />
              </Link>
            </section>
          ) : null}

          {/* 앱스토어 비주얼 상품 그리드 */}
          <section className="den-stack-s" aria-label="전체 마켓스토어 항목">
            <div className="den-row-between">
              <h2 className="den-section-title">
                {itemType === "all"
                  ? "모든 스킬 · 도구"
                  : CATALOG_TYPE_SHORT_LABELS[itemType as CatalogItemType]}
              </h2>
              <span className="den-muted den-tabular" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                {items.length}개 항목
              </span>
            </div>

            <div className="den-store-grid">
              {items.map((item) => (
                <Link
                  key={item.id}
                  to="/catalog/$itemType/$slug"
                  params={{ itemType: item.itemType, slug: item.slug }}
                  className="den-store-card"
                >
                  <CatalogProductCover item={item} />

                  <div className="den-store-card-body">
                    <div className="den-store-card-head">
                      <CatalogAppIcon item={item} size="m" />
                      <div className="den-store-card-titles">
                        <div className="den-store-card-title-row">
                          <span className="den-store-card-title">{item.title}</span>
                          {item.status !== "verified" ? (
                            <OntologyStatusBadge status={item.status} />
                          ) : null}
                        </div>
                        <span className="den-store-card-sub">
                          {RUNTIME_SHORT_LABELS[item.runtime]} · v{item.version}
                        </span>
                      </div>
                    </div>

                    <p className="den-store-card-desc">{item.description}</p>

                    <div className="den-store-card-foot">
                      <div className="den-row" style={{ gap: "6px" }}>
                        {item.tags.slice(0, 2).map((tag) => (
                          <span key={tag} className="den-store-mini-tag">
                            #{tag}
                          </span>
                        ))}
                        {item.tags.length === 0 ? (
                          <span className="den-store-mini-tag">
                            {item.visibility === "public" ? "외부 공개" : "사내 전용"}
                          </span>
                        ) : null}
                      </div>
                      <span className="den-store-card-cta">열기</span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Linear 스타일 스킬 · 도구 등록 모달 (아이콘·스크린샷 첨부 포함) */}
      <ModalDialog
        id="create-catalog-item-dialog"
        ref={createItemDialogRef}
        size="l"
        label={isAdmin ? "스킬 · 도구 등록" : "스킬 · 도구 등록 요청"}
      >
        <form className="den-dialog-content" onSubmit={handleCreateItem}>
          <div className="den-row-between">
            <h2 className="den-dialog-title">
              {isAdmin ? "새 스킬 · 도구 등록" : "스킬 · 도구 등록 요청"}
            </h2>
            <Button
              type="button"
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => createItemDialogRef.current?.close()}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>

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

          {/* 상단 메타데이터 스트립 */}
          <div className="den-linear-prop-strip">
            <Select
              variant="filled"
              size="s"
              aria-label="항목 유형"
              value={newType}
              onChange={(e) => handleTypeChange(e.target.value as CatalogItemType)}
            >
              <option value="skill">스킬</option>
              <option value="mcp">MCP 도구</option>
              <option value="guide">가이드</option>
              <option value="bundle">번들</option>
            </Select>
            <Select
              variant="filled"
              size="s"
              aria-label="실행 환경"
              value={newRuntime}
              onChange={(e) => setNewRuntime(e.target.value as CatalogRuntime)}
            >
              <option value="universal">AI 비서 · 코딩 공통</option>
              <option value="assistant">AI 비서용</option>
              <option value="workspace">코딩 에이전트용</option>
            </Select>
            <Select
              variant="filled"
              size="s"
              aria-label="공개 범위"
              value={newVis}
              onChange={(e) => setNewVis(e.target.value as CatalogVisibility)}
            >
              <option value="org_private">사내 전용</option>
              <option value="public">외부 공개</option>
            </Select>
            {isAdmin ? (
              <Select
                variant="filled"
                size="s"
                aria-label="초기 상태"
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as OntologyStatus)}
              >
                <option value="verified">바로 게시 (승인됨)</option>
                <option value="needs-review">검토 필요</option>
              </Select>
            ) : null}
          </div>

          <TextField
            variant="plain"
            size="l"
            className="den-linear-title-field"
            aria-label="표시 이름"
            placeholder="스킬 또는 도구 이름"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            required
          />

          <TextField
            variant="filled"
            size="m"
            aria-label="한 줄 소개"
            placeholder="어떤 일을 도와주는지 한 줄로 소개해 주세요"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            required
          />

          <div className="den-form-grid-2">
            <Field label="슬러그 (영문 소문자·하이픈)" required>
              <TextField
                variant="filled"
                size="s"
                placeholder="예: ui-craft"
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value)}
                required
              />
            </Field>
            <Field label="태그 (쉼표 구분)">
              <TextField
                variant="filled"
                size="s"
                placeholder="예: design, review, docs"
                value={newTags}
                onChange={(e) => setNewTags(e.target.value)}
              />
            </Field>
          </div>

          {/* 앱 아이콘 & 스크린샷 첨부 */}
          <CatalogMediaUploader
            iconUrl={newIconUrl}
            screenshots={newScreenshots}
            onIconChange={setNewIconUrl}
            onScreenshotsChange={setNewScreenshots}
          />

          {newType === "skill" ? (
            <Field
              label="스킬 폴더 · 하위 첨부 파일 (선택)"
              description="폴더를 통째로 올리면 SKILL.md 본문과 하위 파일(이미지·참고 문서·스크립트)이 자동 분류됩니다."
            >
              <SkillFolderPicker
                files={newFiles}
                onChange={setNewFiles}
                onSkillMdDetected={handleDetectedSkillMd}
                hint="첨부 파일은 CAS 파일 스토리지에 중복 제거 보관됩니다 (파일당 최대 10MB)."
              />
            </Field>
          ) : null}

          {newType === "skill" || newType === "guide" ? (
            <Field label={newType === "guide" ? "가이드 본문 (Markdown)" : "SKILL.md 본문"}>
              <Textarea
                variant="filled"
                rows={7}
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
                variant="filled"
                rows={7}
                value={newMcpSpec}
                onChange={(e) => setNewMcpSpec(e.target.value)}
                className="den-mono"
              />
            </Field>
          ) : null}

          <div className="den-linear-footer">
            <span className="den-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
              등록 시 시크릿 및 프롬프트 인젝션 안전 검사를 자동 실행합니다.
            </span>
            <div className="den-row">
              <Button type="button" variant="plain" size="s" onClick={() => createItemDialogRef.current?.close()}>
                취소
              </Button>
              <Button
                type="submit"
                color="brand"
                variant="accent"
                size="s"
                loading={createItemMutation.isPending}
              >
                {isAdmin ? "게시하기" : "등록 요청"}
              </Button>
            </div>
          </div>
        </form>
      </ModalDialog>
    </Page>
  );
}
