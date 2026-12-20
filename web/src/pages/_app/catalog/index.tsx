import { useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Field,
  FieldGroup,
  ModalDialog,
  Select,
  Spinner,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { RegisterAppDialog } from "@/features/apps/register-app-dialog";
import {
  CATALOG_TYPE_SHORT_LABELS,
  CatalogMediaUploader,
  CatalogSquareTile,
} from "@/features/catalog/catalog-artwork";
import {
  CATALOG_CATEGORIES,
  extractTopTags,
  filterItemsByCategory,
  findCatalogCategory,
  RUNTIME_EXPLORER_TABS,
  RUNTIME_SHORT_LABELS,
  type CatalogCategorySpec,
} from "@/features/catalog/catalog-categories";
import { CatalogWelcomeSplash } from "@/features/catalog/catalog-welcome-splash";
import {
  SkillFolderPicker,
  type DetectedSkillFrontmatter,
  type SelectedSkillUploadFile,
} from "@/features/catalog/skill-folder-picker";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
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
import { DitherArtwork, parseArtworkPosition } from "@/shared/ui/dither-artwork";
import { FormStepFooter, FormStepper } from "@/shared/ui/form-stepper";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import { DenRichDocument } from "@/shared/ui/rich-editor/den-rich-document";
import { OntologyStatusBadge } from "@/shared/ui/status-badge";
import { UnifiedFilterSheet } from "@/shared/ui/table-controls";

const CATALOG_WIZARD_STEPS = [
  { id: "basic", label: "유형 · 기본 정보" },
  { id: "content", label: "콘텐츠 · 자산" },
  { id: "publish", label: "공개 · 게시" },
] as const;

const CATALOG_TAG_PRESETS = ["design", "code", "review", "docs", "security", "ops"] as const;

const CATALOG_ITEM_TYPE_FILTER_OPTIONS = [
  { value: "all", label: "전체" },
  { value: "app", label: "업무 인앱" },
  { value: "skill", label: "스킬" },
  { value: "mcp", label: "MCP 도구" },
  { value: "guide", label: "가이드" },
  { value: "bundle", label: "번들" },
] as const;

type CatalogItemTypeFilter = (typeof CATALOG_ITEM_TYPE_FILTER_OPTIONS)[number]["value"];

const CATALOG_SORT_OPTIONS = [
  { value: "recommended", label: "추천순" },
  { value: "updated_desc", label: "최신 업데이트" },
  { value: "title_asc", label: "이름 가나다순" },
] as const;

type CatalogSortOption = (typeof CATALOG_SORT_OPTIONS)[number]["value"];

export const Route = createFileRoute("/_app/catalog/")({
  validateSearch: (search: Record<string, unknown>): { category?: string } =>
    typeof search.category === "string" && search.category.trim().length > 0
      ? { category: search.category.trim() }
      : {},
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.catalogList({ size: 100 }),
        queryFn: () => denApi.catalog.list({ size: 100 }),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.assistantProfile,
        queryFn: () => denApi.assistant.getProfile(),
      }),
    ]),
  component: CatalogPage,
});

function welcomeStorageKey(userId: string): string {
  return `den:catalog:welcome-seen:${userId}`;
}

function readWelcomeSeen(userId: string): boolean {
  try {
    return localStorage.getItem(welcomeStorageKey(userId)) === "1";
  } catch {
    return false;
  }
}

function matchesSearchQuery(item: CatalogItemSummary, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const normalized = q.startsWith("#") ? q.slice(1) : q;
  return (
    item.title.toLowerCase().includes(normalized) ||
    item.slug.toLowerCase().includes(normalized) ||
    item.description.toLowerCase().includes(normalized) ||
    item.tags.some((t) => t.toLowerCase().includes(normalized))
  );
}

/** 3단 추천 도구 카드 — 불투명 라운드 프레임 정사각형 로고 + 우측 상태/유형 필 + 제목·2줄 설명 */
function CatalogFeaturedCard({
  item,
  equipped,
}: {
  item: CatalogItemSummary;
  equipped: boolean;
}) {
  return (
    <Link
      to="/catalog/$itemType/$slug"
      params={{ itemType: item.itemType, slug: item.slug }}
      className="den-store-featured-card"
    >
      <div className="den-store-featured-top">
        <CatalogSquareTile item={item} size="compact" />
        <span
          className="den-store-featured-pill"
          data-equipped={equipped ? "" : undefined}
        >
          {equipped ? "장착됨" : CATALOG_TYPE_SHORT_LABELS[item.itemType]}
        </span>
      </div>

      <div className="den-store-featured-body">
        <div className="den-store-tile-title-row">
          <span className="den-store-featured-title">{item.title}</span>
          {item.status !== "verified" ? (
            <OntologyStatusBadge status={item.status} />
          ) : null}
        </div>
        <p className="den-store-featured-desc">{item.description}</p>
      </div>

      <div className="den-store-featured-foot">
        <span>{RUNTIME_SHORT_LABELS[item.runtime]}</span>
        <span className="den-mono den-tabular">v{item.version}</span>
      </div>
    </Link>
  );
}

function CatalogPage() {
  const { category: categorySlug } = Route.useSearch();
  const activeCategory = useMemo(
    () => findCatalogCategory(categorySlug),
    [categorySlug],
  );

  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = isAdminRole(user.role);
  const queryClient = useQueryClient();
  const toast = useToast();
  const createItemDialogRef = useRef<HTMLDialogElement>(null);
  const registerAppDialogRef = useRef<HTMLDialogElement>(null);

  const [dismissedWelcomeForUser, setDismissedWelcomeForUser] = useState<string | null>(null);
  const enteredMarket =
    dismissedWelcomeForUser === user.id || readWelcomeSeen(user.id);

  const markEnteredMarket = () => {
    try {
      localStorage.setItem(welcomeStorageKey(user.id), "1");
    } catch {
      // storage 접근 불가 환경에서는 메모리 상태만 갱신합니다.
    }
    setDismissedWelcomeForUser(user.id);
  };

  // 탐색 홈 검색·유형·실행환경 필터 + 카테고리 상세 검색
  const [exploreQuery, setExploreQuery] = useState("");
  const [itemTypeFilter, setItemTypeFilter] = useState<CatalogItemTypeFilter>("all");
  const [runtimeTab, setRuntimeTab] = useState<"all" | CatalogRuntime>("all");
  const [catalogSort, setCatalogSort] = useState<CatalogSortOption>("recommended");
  const catalogFilterSheetRef = useRef<HTMLDialogElement>(null);
  const [categorySearch, setCategorySearch] = useState<{ slug?: string; value: string }>({
    slug: categorySlug,
    value: "",
  });
  const categoryQuery = categorySearch.slug === categorySlug ? categorySearch.value : "";
  const setCategoryQuery = (value: string) =>
    setCategorySearch({ slug: categorySlug, value });

  // 등록 모달 상태 (F1 3단계 위자드)
  const [createStep, setCreateStep] = useState(0);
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
  const [newBody, setNewBody] = useState("## 절차\n\n1. 작업을 확인합니다.\n");
  const [guideEditorMode, setGuideEditorMode] = useState<"rich" | "markdown">("rich");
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

  const openCreateModal = (preset?: CatalogCategorySpec) => {
    if (preset?.defaultType === "app" && isAdmin) {
      registerAppDialogRef.current?.showModal();
      return;
    }
    if (preset) {
      setNewType(preset.defaultType === "app" ? "skill" : preset.defaultType);
      setNewRuntime(
        preset.defaultType === "guide" || preset.defaultType === "bundle"
          ? "workspace"
          : "universal",
      );
      setNewTags(preset.defaultTag);
    }
    setCreateStep(0);
    setItemFormError(null);
    createItemDialogRef.current?.showModal();
  };

  const handleEnterAndCreate = () => {
    markEnteredMarket();
    requestAnimationFrame(() => openCreateModal());
  };

  // 전체 마켓스토어 카탈로그 조회 (카테고리 카운트·실행환경 필터·검색 즉시 반영)
  const catalogQuery = useQuery({
    queryKey: denQueryKeys.catalogList({ size: 100 }),
    queryFn: () => denApi.catalog.list({ size: 100 }),
  });

  const profileQuery = useQuery({
    queryKey: denQueryKeys.assistantProfile,
    queryFn: () => denApi.assistant.getProfile(),
  });

  const equippedKeys = useMemo(
    () => new Set((profileQuery.data?.equipments ?? []).map((eq) => eq.canonicalKey)),
    [profileQuery.data],
  );

  const allItems = useMemo(() => catalogQuery.data?.items ?? [], [catalogQuery.data]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const cat of CATALOG_CATEGORIES) {
      map.set(cat.slug, filterItemsByCategory(allItems, cat).length);
    }
    return map;
  }, [allItems]);

  const exploreFilteredItems = useMemo(() => {
    const filtered = allItems.filter((item) => {
      if (itemTypeFilter !== "all" && item.itemType !== itemTypeFilter) return false;
      if (runtimeTab !== "all" && item.runtime !== runtimeTab) return false;
      return matchesSearchQuery(item, exploreQuery);
    });
    if (catalogSort === "updated_desc") {
      return [...filtered].sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );
    }
    if (catalogSort === "title_asc") {
      return [...filtered].sort((a, b) => a.title.localeCompare(b.title, "ko"));
    }
    return filtered;
  }, [allItems, itemTypeFilter, runtimeTab, exploreQuery, catalogSort]);

  const activeCatalogFilterCount =
    (itemTypeFilter !== "all" ? 1 : 0) + (runtimeTab !== "all" ? 1 : 0);
  const hasAnyCatalogFilter =
    activeCatalogFilterCount > 0 || catalogSort !== "recommended" || Boolean(exploreQuery.trim());
  const resetCatalogFilters = () => {
    setItemTypeFilter("all");
    setRuntimeTab("all");
    setCatalogSort("recommended");
  };

  const runtimeScopedItems = useMemo(
    () =>
      runtimeTab === "all"
        ? allItems
        : allItems.filter((item) => item.runtime === runtimeTab),
    [allItems, runtimeTab],
  );

  const explorerTags = useMemo(
    () => extractTopTags(runtimeScopedItems, 8),
    [runtimeScopedItems],
  );

  const activeCategoryItems = useMemo(() => {
    if (!activeCategory) return [];
    return filterItemsByCategory(allItems, activeCategory);
  }, [allItems, activeCategory]);

  const activeCategoryFiltered = useMemo(() => {
    return activeCategoryItems.filter((item) =>
      matchesSearchQuery(item, categoryQuery),
    );
  }, [activeCategoryItems, categoryQuery]);

  const activeCategorySpotlight = useMemo(() => {
    const verified = activeCategoryItems.filter((i) => i.status === "verified");
    const source = verified.length > 0 ? verified : activeCategoryItems;
    return source.slice(0, 6);
  }, [activeCategoryItems]);

  const activeCategoryCircleImage = useMemo(() => {
    for (const item of activeCategoryItems) {
      if (item.screenshots[0]) return item.screenshots[0];
      if (item.iconUrl) return item.iconUrl;
    }
    return null;
  }, [activeCategoryItems]);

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
      setItemFormError(
        err instanceof ProblemDetailsError ? err.message : "등록에 실패했습니다.",
      );
    },
  });

  const canProceedCreateStep0 = Boolean(newTitle.trim() && newSlug.trim() && newDesc.trim());

  const handleNextCreateStep = () => {
    setItemFormError(null);
    if (createStep === 0 && !canProceedCreateStep0) {
      setItemFormError("표시 이름, 슬러그, 한 줄 소개를 모두 입력해 주세요.");
      return;
    }
    if (createStep === 1 && newType === "mcp") {
      try {
        JSON.parse(newMcpSpec);
      } catch {
        setItemFormError("MCP 명세 JSON 구문이 올바르지 않습니다.");
        return;
      }
    }
    setCreateStep((prev) => Math.min(prev + 1, CATALOG_WIZARD_STEPS.length - 1));
  };

  const handleCreateItem = (e: FormEvent) => {
    e.preventDefault();
    if (createStep < CATALOG_WIZARD_STEPS.length - 1) {
      handleNextCreateStep();
      return;
    }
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

  // 사용자별 최초 진입 시(카테고리 직접 링크가 아닐 때) 오비탈 웰컴 화면 표시
  if (!enteredMarket && !activeCategory) {
    return (
      <CatalogWelcomeSplash
        items={allItems}
        isAdmin={isAdmin}
        onExplore={markEnteredMarket}
        onCreate={handleEnterAndCreate}
      />
    );
  }

  const headerActions = isAdmin ? (
    <>
      <Button
        variant="outlined"
        size="s"
        className="den-header-mobile-circle"
        aria-label="인앱 등록"
        title="인앱 등록"
        start={<Icon name="grid" size={16} />}
        onClick={() => registerAppDialogRef.current?.showModal()}
      >
        <span className="den-desktop-only">인앱 등록</span>
      </Button>
      <Button
        render={<Link to="/admin/feeds" />}
        variant="outlined"
        size="s"
        className="den-header-mobile-circle"
        aria-label="외부 스킬 동기화"
        title="외부 스킬 동기화"
        start={<Icon name="refresh" size={16} />}
      >
        <span className="den-desktop-only">외부 스킬 동기화</span>
      </Button>
    </>
  ) : null;

  const headerCreate = (
    <Button
      color="brand"
      variant="accent"
      size="s"
      className="den-header-mobile-circle"
      aria-label={isAdmin ? "스킬 · 도구 등록" : "등록 요청"}
      title={isAdmin ? "스킬 · 도구 등록" : "등록 요청"}
      start={<Icon name="plus" size={18} />}
      onClick={() => openCreateModal(activeCategory)}
    >
      <span className="den-desktop-only">{isAdmin ? "스킬 · 도구 등록" : "등록 요청"}</span>
    </Button>
  );

  // =========================================================================
  // 화면 3 — 카테고리 상세 뷰 (/catalog?category=<slug>)
  // =========================================================================
  if (activeCategory) {
    const verifiedCount = activeCategoryItems.filter((i) => i.status === "verified").length;
    const assistantReadyCount = activeCategoryItems.filter(
      (i) => i.runtime === "assistant" || i.runtime === "universal",
    ).length;

    return (
      <Page
        crumbs={[
          { label: "마켓스토어", to: "/catalog" },
          { label: activeCategory.label },
        ]}
        maxWidth={980}
        actions={headerActions}
        create={headerCreate}
      >
        <div
          className="den-cat-shell"
          style={{ "--den-cat-accent": activeCategory.accent } as CSSProperties}
        >
          {/* 2단 에디토리얼 카테고리 히어로 */}
          <section className="den-cat-hero">
            <div className="den-cat-hero-copy">
              <h2 className="den-cat-hero-title">{activeCategory.label}</h2>
              <div className="den-cat-hero-stats">
                <span>
                  <Icon name="layers" size={14} />
                  {activeCategoryItems.length}개 항목
                </span>
                <span>
                  <Icon name="check-circle" size={14} />
                  승인됨 {verifiedCount}개
                </span>
                <span>
                  <Icon name="sparkles" size={14} />
                  AI 비서 호환 {assistantReadyCount}개
                </span>
              </div>
              <p className="den-cat-hero-desc">{activeCategory.description}</p>

              <div className="den-cat-hero-controls">
                <div className="den-cat-search-field">
                  <TextField
                    variant="filled"
                    size="s"
                    aria-label={`${activeCategory.label} 내 검색`}
                    placeholder={`${activeCategory.label}에서 도구 검색...`}
                    start={<Icon name="search" size={15} />}
                    end={
                      categoryQuery ? (
                        <button
                          type="button"
                          className="den-table-search-clear"
                          aria-label="검색어 지우기"
                          onClick={() => setCategoryQuery("")}
                        >
                          <Icon name="close" size={13} />
                        </button>
                      ) : undefined
                    }
                    value={categoryQuery}
                    onChange={(e) => setCategoryQuery(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="den-cat-hero-cta"
                  onClick={() => openCreateModal(activeCategory)}
                >
                  {isAdmin ? "도구 등록" : "등록 요청"}
                </button>
              </div>
            </div>

            {/* 우측 정사각형 에디토리얼 원형 아트워크 카드 */}
            <div className="den-cat-art-card" aria-hidden="true">
              <span className="den-cat-art-badge">
                <Icon name={activeCategory.icon} variant="duotone" size={20} />
              </span>

              <div className="den-cat-art-disc">
                {activeCategoryCircleImage ? (
                  <img
                    src={activeCategoryCircleImage}
                    alt=""
                    className="den-cat-art-disc-img"
                  />
                ) : (
                  <DitherArtwork
                    src="/brand/market-banner.webp"
                    pixelSize={2}
                    {...parseArtworkPosition(activeCategory.artPosition)}
                    zoom={1.18}
                    className="den-cat-art-disc-dither"
                  />
                )}
                <span className="den-cat-art-disc-tint" />
              </div>

              <span className="den-cat-art-vertical">{activeCategory.verticalLabel}</span>
              <span className="den-cat-art-corner-left">DISCOVER</span>
              <span className="den-cat-art-corner-right">
                <strong>{activeCategory.kicker}</strong> CATALOG
              </span>
            </div>
          </section>

          <hr className="den-store-divider" />

          {catalogQuery.isLoading ? (
            <div className="den-row" style={{ justifyContent: "center", padding: "56px 0" }}>
              <Spinner label="카테고리 항목 불러오는 중" />
            </div>
          ) : (
            <>
              {/* 섹션 1: 인기 · 추천 도구 */}
              {activeCategorySpotlight.length > 0 && !categoryQuery.trim() ? (
                <section className="den-store-section" aria-label="추천 도구">
                  <div className="den-store-section-head">
                    <h3 className="den-store-section-title">인기 · 추천 도구</h3>
                    <span className="den-store-section-count">
                      {activeCategorySpotlight.length}개
                    </span>
                  </div>
                  <div className="den-store-featured-grid">
                    {activeCategorySpotlight.map((item) => (
                      <CatalogFeaturedCard
                        key={item.id}
                        item={item}
                        equipped={equippedKeys.has(item.canonicalKey)}
                      />
                    ))}
                  </div>
                </section>
              ) : null}

              {/* 섹션 2: 하단 2단 구성 — 좌측 전체 항목 목록 + 우측 카테고리 안내 카드 */}
              <section className="den-cat-bottom-split" aria-label="카테고리 전체 항목">
                <div className="den-stack-m" style={{ minWidth: 0 }}>
                  <div className="den-store-section-head">
                    <h3 className="den-store-section-title">
                      {categoryQuery.trim()
                        ? `'${categoryQuery.trim()}' 검색 결과`
                        : `모든 ${activeCategory.label}`}
                    </h3>
                    {categoryQuery.trim() ? (
                      <Button
                        type="button"
                        variant="plain"
                        size="xs"
                        onClick={() => setCategoryQuery("")}
                      >
                        검색 초기화
                      </Button>
                    ) : (
                      <span className="den-store-section-count">
                        {activeCategoryFiltered.length}개
                      </span>
                    )}
                  </div>

                  {activeCategoryFiltered.length === 0 ? (
                    <DenEmptyState
                      kind={categoryQuery.trim() ? "search" : "empty"}
                      title={
                        categoryQuery.trim()
                          ? "일치하는 도구가 없습니다"
                          : `아직 등록된 ${activeCategory.label} 항목이 없습니다`
                      }
                      description={
                        categoryQuery.trim()
                          ? "다른 키워드로 검색하거나 검색어를 지워 전체 항목을 확인해 보세요."
                          : "이 카테고리에 어울리는 첫 스킬·도구를 등록해 팀과 공유해 보세요."
                      }
                      actions={
                        categoryQuery.trim() ? (
                          <Button
                            type="button"
                            variant="outlined"
                            size="s"
                            onClick={() => setCategoryQuery("")}
                          >
                            검색 초기화
                          </Button>
                        ) : (
                          <Button
                            color="brand"
                            variant="accent"
                            size="s"
                            start={<Icon name="plus" size={15} />}
                            onClick={() => openCreateModal(activeCategory)}
                          >
                            {isAdmin ? "첫 항목 등록" : "등록 요청"}
                          </Button>
                        )
                      }
                    />
                  ) : (
                    <div className="den-cat-item-list">
                      {activeCategoryFiltered.map((item) => (
                        <Link
                          key={item.id}
                          to="/catalog/$itemType/$slug"
                          params={{ itemType: item.itemType, slug: item.slug }}
                          className="den-cat-item-row"
                        >
                          <CatalogSquareTile item={item} size="compact" />
                          <div className="den-cat-item-row-body">
                            <div className="den-store-tile-title-row">
                              <span className="den-store-featured-title">{item.title}</span>
                              {item.status !== "verified" ? (
                                <OntologyStatusBadge status={item.status} />
                              ) : null}
                            </div>
                            <p className="den-cat-item-row-desc">{item.description}</p>
                            <div className="den-cat-item-row-meta">
                              <span>{CATALOG_TYPE_SHORT_LABELS[item.itemType]}</span>
                              <span>{RUNTIME_SHORT_LABELS[item.runtime]}</span>
                              <span className="den-mono den-tabular">v{item.version}</span>
                              <span>
                                {new Date(item.updatedAt).toLocaleDateString("ko-KR")}
                              </span>
                            </div>
                          </div>
                          <span className="den-cat-item-row-arrow" aria-hidden="true">
                            <Icon name="chevron-right" size={16} />
                          </span>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>

                {/* 우측 카테고리 안내 & 다른 카테고리 빠른 전환 */}
                <aside className="den-cat-side-stack">
                  <div className="den-cat-side-card">
                    <span className="den-cat-side-icon">
                      <Icon name={activeCategory.icon} variant="duotone" size={22} />
                    </span>
                    <strong className="den-cat-side-title">{activeCategory.label}</strong>
                    <p className="den-cat-side-desc">
                      팀에서 자주 쓰는 {activeCategory.label} 자산을 등록하면 모든 AI 비서와
                      코딩 에이전트에서 즉시 검색·설치할 수 있습니다.
                    </p>
                    <button
                      type="button"
                      className="den-cat-side-cta"
                      onClick={() => openCreateModal(activeCategory)}
                    >
                      {isAdmin
                        ? `새 ${activeCategory.label} 등록`
                        : `${activeCategory.label} 등록 요청`}
                    </button>
                  </div>

                  <div className="den-cat-side-nav">
                    <span className="den-cat-side-nav-label">다른 카테고리</span>
                    <div className="den-cat-side-pills">
                      {CATALOG_CATEGORIES.filter((c) => c.slug !== activeCategory.slug).map(
                        (cat) => (
                          <Link
                            key={cat.slug}
                            to="/catalog"
                            search={{ category: cat.slug }}
                            className="den-cat-side-pill"
                          >
                            <Icon name={cat.icon} size={13} />
                            <span>{cat.label}</span>
                            <span className="den-cat-side-pill-count">
                              {categoryCounts.get(cat.slug) ?? 0}
                            </span>
                          </Link>
                        ),
                      )}
                    </div>
                  </div>
                </aside>
              </section>
            </>
          )}
        </div>

        {renderCreateDialog()}
        <RegisterAppDialog dialogRef={registerAppDialogRef} />
      </Page>
    );
  }

  // =========================================================================
  // 화면 2 — 마켓스토어 탐색 홈 (/catalog)
  // =========================================================================
  const isSearching = Boolean(exploreQuery.trim());

  function renderCreateDialog() {
    return (
      <ModalDialog
        id="create-catalog-item-dialog"
        ref={createItemDialogRef}
        size="l"
        label={isAdmin ? "스킬 · 도구 등록" : "스킬 · 도구 등록 요청"}
      >
        <form className="den-dialog-content" onSubmit={handleCreateItem}>
          <div className="den-row-between">
            <div className="den-row" style={{ gap: "8px" }}>
              <h2 className="den-dialog-title">
                {isAdmin ? "새 스킬 · 도구 등록" : "스킬 · 도구 등록 요청"}
              </h2>
              <Badge color="neutral" variant="filled" size="xs">
                {createStep + 1} / {CATALOG_WIZARD_STEPS.length}
              </Badge>
            </div>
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

          <FormStepper
            steps={CATALOG_WIZARD_STEPS}
            current={createStep}
            onStepChange={setCreateStep}
          />

          {!isAdmin && createStep === 0 ? (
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

          {createStep === 0 ? (
            <FieldGroup>
              <div className="den-form-grid-2">
                <Field label="항목 유형" required>
                  <Select
                    variant="filled"
                    aria-label="항목 유형"
                    value={newType}
                    onChange={(e) => handleTypeChange(e.target.value as CatalogItemType)}
                  >
                    <option value="skill">스킬</option>
                    <option value="mcp">MCP 도구</option>
                    <option value="guide">가이드</option>
                    <option value="bundle">번들</option>
                  </Select>
                </Field>
                <Field label="실행 환경" required>
                  <Select
                    variant="filled"
                    aria-label="실행 환경"
                    value={newRuntime}
                    onChange={(e) => setNewRuntime(e.target.value as CatalogRuntime)}
                  >
                    <option value="universal">AI 비서 · 코딩 공통</option>
                    <option value="assistant">AI 비서용</option>
                    <option value="workspace">코딩 에이전트용</option>
                  </Select>
                </Field>
              </div>

              <div className="den-form-grid-2">
                <Field label="표시 이름" required>
                  <TextField
                    variant="filled"
                    placeholder="예: UI 전수 점검 스킬"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    required
                  />
                </Field>
                <Field label="슬러그 (영문 소문자·하이픈)" required>
                  <TextField
                    variant="filled"
                    placeholder="예: ui-craft"
                    value={newSlug}
                    onChange={(e) => setNewSlug(e.target.value)}
                    required
                  />
                </Field>
              </div>

              <Field label="한 줄 소개" required>
                <TextField
                  variant="filled"
                  placeholder="어떤 일을 도와주는지 한 줄로 소개해 주세요"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  required
                />
              </Field>
            </FieldGroup>
          ) : null}

          {createStep === 1 ? (
            <FieldGroup>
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

              {newType === "guide" ? (
                <div className="den-stack-xs">
                  <div className="den-row-between">
                    <span className="den-field-inline-label">가이드 본문</span>
                    <div
                      className="den-rich-mode-switch"
                      role="tablist"
                      aria-label="가이드 편집 방식"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={guideEditorMode === "rich"}
                        className="den-rich-mode-btn"
                        data-active={guideEditorMode === "rich" ? "" : undefined}
                        onClick={() => setGuideEditorMode("rich")}
                      >
                        리치 편집
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={guideEditorMode === "markdown"}
                        className="den-rich-mode-btn"
                        data-active={guideEditorMode === "markdown" ? "" : undefined}
                        onClick={() => setGuideEditorMode("markdown")}
                      >
                        Markdown 원문
                      </button>
                    </div>
                  </div>
                  {guideEditorMode === "rich" ? (
                    <DenRichDocument
                      editable
                      value={newBody}
                      onChangeMarkdown={setNewBody}
                      minHeight={180}
                      placeholder="팀 가이드 내용을 작성하세요. '/'를 입력해 제목, 체크리스트, 표, 코드 블록을 바로 삽입할 수 있습니다..."
                    />
                  ) : (
                    <Textarea
                      variant="filled"
                      rows={8}
                      aria-label="가이드 Markdown 원문"
                      value={newBody}
                      onChange={(e) => setNewBody(e.target.value)}
                      className="den-mono"
                    />
                  )}
                </div>
              ) : null}

              {newType === "skill" ? (
                <Field label="SKILL.md 본문">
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

              <CatalogMediaUploader
                iconUrl={newIconUrl}
                screenshots={newScreenshots}
                onIconChange={setNewIconUrl}
                onScreenshotsChange={setNewScreenshots}
              />
            </FieldGroup>
          ) : null}

          {createStep === 2 ? (
            <FieldGroup>
              <div className="den-form-grid-2">
                <Field label="공개 범위">
                  <Select
                    variant="filled"
                    aria-label="공개 범위"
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
                      variant="filled"
                      aria-label="초기 상태"
                      value={newStatus}
                      onChange={(e) => setNewStatus(e.target.value as OntologyStatus)}
                    >
                      <option value="verified">바로 게시 (승인됨)</option>
                      <option value="needs-review">검토 필요</option>
                    </Select>
                  </Field>
                ) : null}
              </div>

              <Field label="태그 (프리셋 탭 또는 직접 입력)">
                <div className="den-stack-xs">
                  <div className="den-preset-chips">
                    {CATALOG_TAG_PRESETS.map((preset) => {
                      const currentList = newTags
                        .split(",")
                        .map((t) => t.trim().toLowerCase())
                        .filter(Boolean);
                      const active = currentList.includes(preset);
                      return (
                        <button
                          key={preset}
                          type="button"
                          className="den-preset-chip"
                          data-active={active ? "" : undefined}
                          onClick={() => {
                            const next = active
                              ? currentList.filter((t) => t !== preset)
                              : [...currentList, preset];
                            setNewTags(next.join(", "));
                          }}
                        >
                          #{preset}
                        </button>
                      );
                    })}
                  </div>
                  <TextField
                    variant="filled"
                    size="s"
                    placeholder="예: design, review, docs"
                    value={newTags}
                    onChange={(e) => setNewTags(e.target.value)}
                  />
                </div>
              </Field>

              <div className="den-wizard-summary">
                <div className="den-wizard-summary-row">
                  <span>항목</span>
                  <strong>
                    {newTitle || "-"} ({CATALOG_TYPE_SHORT_LABELS[newType]})
                  </strong>
                </div>
                <div className="den-wizard-summary-row">
                  <span>식별자</span>
                  <strong className="den-mono">
                    {newType}:{newSlug || "-"}
                  </strong>
                </div>
                <div className="den-wizard-summary-row">
                  <span>실행 환경 · 공개</span>
                  <strong>
                    {RUNTIME_SHORT_LABELS[newRuntime]} ·{" "}
                    {newVis === "public" ? "외부 공개" : "사내 전용"}
                  </strong>
                </div>
              </div>
            </FieldGroup>
          ) : null}

          <FormStepFooter
            step={createStep}
            totalSteps={CATALOG_WIZARD_STEPS.length}
            canProceed={createStep === 0 ? canProceedCreateStep0 : true}
            submitting={createItemMutation.isPending}
            submitLabel={isAdmin ? "게시하기" : "등록 요청"}
            hint={
              createStep === 2
                ? "등록 시 시크릿 및 프롬프트 인젝션 안전 검사를 자동 실행합니다."
                : undefined
            }
            onCancel={() => createItemDialogRef.current?.close()}
            onBack={() => setCreateStep((prev) => Math.max(prev - 1, 0))}
            onNext={handleNextCreateStep}
          />
        </form>
      </ModalDialog>
    );
  }

  return (
    <Page
      crumbs={[{ label: "마켓스토어" }]}
      maxWidth={980}
      borderlessChrome
      backdrop={
        <div className="den-store-banner-art">
          <DitherArtwork
            src="/brand/market-banner.webp"
            pixelSize={2}
            focalX={0.5}
            focalY={0.56}
            fadeBottom
            className="den-store-banner-dither"
          />
        </div>
      }
      actions={headerActions}
      create={headerCreate}
    >
      <div className="den-store-shell">
        {/* 에디토리얼 헤더 + 인라인 검색 */}
        <header className="den-store-hero">
          <div className="den-store-hero-row">
            <div className="den-stack-2xs" style={{ minWidth: 0 }}>
              <h2 className="den-store-hero-title">마켓스토어 탐색</h2>
              <p className="den-store-hero-sub">
                팀과 에이전트가 함께 쓰는 스킬, MCP 도구, 운영 가이드를 카테고리별로 찾아보세요.
              </p>
            </div>

            <div className="den-store-hero-search">
              <TextField
                variant="filled"
                size="s"
                aria-label="마켓스토어 검색"
                placeholder="스킬, MCP, #태그 검색..."
                start={<Icon name="search" size={15} />}
                end={
                  exploreQuery ? (
                    <button
                      type="button"
                      className="den-table-search-clear"
                      aria-label="검색어 지우기"
                      onClick={() => setExploreQuery("")}
                    >
                      <Icon name="close" size={13} />
                    </button>
                  ) : undefined
                }
                value={exploreQuery}
                onChange={(e) => setExploreQuery(e.target.value)}
              />
              <button
                type="button"
                className="den-search-filter-circle den-search-filter-circle--glass den-mobile-only"
                data-active={activeCatalogFilterCount > 0 || catalogSort !== "recommended" ? "" : undefined}
                aria-label="마켓 필터 및 정렬"
                aria-haspopup="dialog"
                onClick={() => catalogFilterSheetRef.current?.showModal()}
              >
                <Icon name="sliders" size={17} />
                {activeCatalogFilterCount > 0 ? (
                  <span className="den-search-filter-badge">{activeCatalogFilterCount}</span>
                ) : null}
              </button>
            </div>
          </div>

          <div className="den-store-mobile-chips den-mobile-only" role="tablist" aria-label="항목 유형 필터">
            {CATALOG_ITEM_TYPE_FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={itemTypeFilter === opt.value}
                className="den-store-mobile-chip"
                data-active={itemTypeFilter === opt.value ? "" : undefined}
                onClick={() => setItemTypeFilter(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </header>

        {/* 검색어나 모바일 유형 필터가 활성화된 경우 최상단에 즉시 결과 표시 */}
        {isSearching || itemTypeFilter !== "all" ? (
          <section className="den-store-section" aria-label="필터링된 항목">
            <div className="den-store-section-head">
              <h3 className="den-store-section-title">
                {isSearching
                  ? `'${exploreQuery.trim()}' 검색 결과 (${exploreFilteredItems.length})`
                  : `${CATALOG_ITEM_TYPE_FILTER_OPTIONS.find((o) => o.value === itemTypeFilter)?.label ?? ""} (${exploreFilteredItems.length})`}
              </h3>
              <Button
                type="button"
                variant="plain"
                size="xs"
                onClick={() => {
                  setExploreQuery("");
                  resetCatalogFilters();
                }}
              >
                필터 초기화
              </Button>
            </div>

            {exploreFilteredItems.length === 0 ? (
              <DenEmptyState
                kind="search"
                title="일치하는 스킬이나 도구가 없습니다"
                description="다른 키워드나 태그로 다시 검색해 보세요."
                actions={
                  <Button
                    type="button"
                    variant="outlined"
                    size="s"
                    onClick={() => setExploreQuery("")}
                  >
                    전체 보기
                  </Button>
                }
              />
            ) : (
              <div className="den-store-featured-grid">
                {exploreFilteredItems.map((item) => (
                  <CatalogFeaturedCard
                    key={item.id}
                    item={item}
                    equipped={equippedKeys.has(item.canonicalKey)}
                  />
                ))}
              </div>
            )}
          </section>
        ) : null}

        {/* 섹션 1: 카테고리별 탐색 (3단 그리드) */}
        <section className="den-store-section" aria-label="카테고리별 탐색">
          <div className="den-store-section-head">
            <h3 className="den-store-section-title">카테고리별 탐색</h3>
          </div>
          <div className="den-store-cat-grid">
            {CATALOG_CATEGORIES.map((cat) => {
              const count = categoryCounts.get(cat.slug) ?? 0;
              return (
                <Link
                  key={cat.slug}
                  to="/catalog"
                  search={{ category: cat.slug }}
                  className="den-store-cat-card"
                  style={{ "--den-cat-accent": cat.accent } as CSSProperties}
                >
                  <span className="den-store-cat-icon" aria-hidden="true">
                    <Icon name={cat.icon} variant="duotone" size={20} />
                  </span>
                  <span className="den-store-cat-text">
                    <span className="den-store-cat-name">{cat.label}</span>
                    <span className="den-store-cat-count">{count}개 항목</span>
                  </span>
                </Link>
              );
            })}
          </div>
        </section>

        {/* 섹션 2: 추천 · 등록된 도구 (3단 불투명 스퀘어 로고 카드) */}
        <section className="den-store-section" aria-label="추천 도구">
          <div className="den-store-section-head">
            <h3 className="den-store-section-title">
              {runtimeTab === "all"
                ? "추천 · 등록된 도구"
                : `${RUNTIME_EXPLORER_TABS.find((t) => t.value === runtimeTab)?.label ?? ""} 도구`}
            </h3>
            {runtimeTab !== "all" ? (
              <Button
                type="button"
                variant="plain"
                size="xs"
                onClick={() => setRuntimeTab("all")}
              >
                전체 보기
              </Button>
            ) : (
              <span className="den-store-section-count">{allItems.length}개</span>
            )}
          </div>

          {catalogQuery.isLoading ? (
            <div className="den-row" style={{ justifyContent: "center", padding: "48px 0" }}>
              <Spinner label="마켓스토어 불러오는 중" />
            </div>
          ) : exploreFilteredItems.length === 0 ? (
            <DenEmptyState
              kind={runtimeTab !== "all" ? "search" : "empty"}
              title={
                runtimeTab !== "all"
                  ? "선택한 실행 환경의 도구가 없습니다"
                  : "등록된 스킬이나 도구가 없습니다"
              }
              description={
                isAdmin
                  ? "사내 스킬을 등록하거나 외부 스킬 동기화에서 공개 저장소를 연결해 마켓스토어를 채워 보세요."
                  : "조건을 변경하거나 새 스킬·도구 등록을 요청해 보세요."
              }
              actions={
                runtimeTab !== "all" ? (
                  <Button
                    type="button"
                    variant="outlined"
                    size="s"
                    onClick={() => setRuntimeTab("all")}
                  >
                    전체 도구 보기
                  </Button>
                ) : (
                  <Button
                    color="brand"
                    variant="accent"
                    size="s"
                    start={<Icon name="plus" size={15} />}
                    onClick={() => openCreateModal()}
                  >
                    {isAdmin ? "첫 항목 등록" : "등록 요청"}
                  </Button>
                )
              }
            />
          ) : (
            <div className="den-store-featured-grid">
              {exploreFilteredItems.map((item) => (
                <CatalogFeaturedCard
                  key={item.id}
                  item={item}
                  equipped={equippedKeys.has(item.canonicalKey)}
                />
              ))}
            </div>
          )}
        </section>

        {/* 섹션 3: 실행 환경 · 태그별 탐색 */}
        <section className="den-store-section" aria-label="실행 환경별 탐색">
          <div className="den-store-section-head">
            <h3 className="den-store-section-title">실행 환경별 탐색</h3>
          </div>

          <div className="den-store-runtime-tabs" role="tablist" aria-label="실행 환경 필터">
            {RUNTIME_EXPLORER_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={runtimeTab === tab.value}
                className="den-store-runtime-tab"
                data-active={runtimeTab === tab.value ? "" : undefined}
                onClick={() => setRuntimeTab(tab.value)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="den-store-tag-grid">
            {explorerTags.length > 0 ? (
              explorerTags.map((entry) => (
                <button
                  key={entry.tag}
                  type="button"
                  className="den-store-tag-chip"
                  style={{ "--den-tag-accent": entry.accent } as CSSProperties}
                  onClick={() => setExploreQuery(`#${entry.tag}`)}
                >
                  <span className="den-store-tag-orb" aria-hidden="true">
                    <Icon name={entry.icon} variant="duotone" size={16} />
                  </span>
                  <span className="den-store-tag-text">
                    <span className="den-store-tag-name">#{entry.tag}</span>
                    <span className="den-store-tag-count">{entry.count}개 항목</span>
                  </span>
                </button>
              ))
            ) : (
              CATALOG_CATEGORIES.slice(0, 4).map((cat) => (
                <Link
                  key={cat.slug}
                  to="/catalog"
                  search={{ category: cat.slug }}
                  className="den-store-tag-chip"
                  style={{ "--den-tag-accent": cat.accent } as CSSProperties}
                >
                  <span className="den-store-tag-orb" aria-hidden="true">
                    <Icon name={cat.icon} variant="duotone" size={16} />
                  </span>
                  <span className="den-store-tag-text">
                    <span className="den-store-tag-name">{cat.label}</span>
                    <span className="den-store-tag-count">
                      {categoryCounts.get(cat.slug) ?? 0}개 항목
                    </span>
                  </span>
                </Link>
              ))
            )}
          </div>
        </section>
      </div>

      {renderCreateDialog()}
      <RegisterAppDialog dialogRef={registerAppDialogRef} />
      <UnifiedFilterSheet
        sheetRef={catalogFilterSheetRef}
        title="마켓 필터 · 정렬"
        groups={[
          {
            id: "itemType",
            label: "유형",
            value: itemTypeFilter,
            defaultValue: "all",
            options: CATALOG_ITEM_TYPE_FILTER_OPTIONS,
            onChange: (next) => setItemTypeFilter(next as CatalogItemTypeFilter),
          },
          {
            id: "runtime",
            label: "실행 환경",
            value: runtimeTab,
            defaultValue: "all",
            options: RUNTIME_EXPLORER_TABS,
            onChange: (next) => setRuntimeTab(next as "all" | CatalogRuntime),
          },
        ]}
        sortGroup={{
          value: catalogSort,
          defaultValue: "recommended",
          options: CATALOG_SORT_OPTIONS,
          onChange: (next) => setCatalogSort(next as CatalogSortOption),
        }}
        resultCount={catalogQuery.isLoading ? undefined : exploreFilteredItems.length}
        resultUnit="개 항목"
        hasActiveFilters={hasAnyCatalogFilter}
        onResetAll={() => {
          setExploreQuery("");
          resetCatalogFilters();
        }}
      />
    </Page>
  );
}
