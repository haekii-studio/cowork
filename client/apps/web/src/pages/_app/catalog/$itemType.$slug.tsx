import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  SegmentedControl,
  Spinner,
  Tabs,
  TabsList,
  TabsTab,
  useToast,
} from "@haekii-studio/ui-react";
import {
  CatalogDetailBanner,
  CatalogSquareTile,
} from "@/features/catalog/catalog-artwork";
import { RUNTIME_SHORT_LABELS } from "@/features/catalog/catalog-categories";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type {
  AppCapability,
  CatalogItemType,
  CatalogSourceOrigin,
} from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { CodeSnippet } from "@/shared/ui/code-snippet";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import {
  DocumentReader,
  type DocumentReaderFileEntry,
  type DocumentReaderRelatedLink,
} from "@/shared/ui/document-reader/document-reader";
import { buildSkillGraph } from "@/shared/ui/document-reader/skill-graph";
import { SkillGraphView } from "@/shared/ui/document-reader/skill-graph-view";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import { FlatSection } from "@/shared/ui/layout/settings-page";
import { VisibilityBadge } from "@/shared/ui/status-badge";

const APP_CAPABILITY_LABELS: Record<AppCapability, string> = {
  ui: "화면 UI",
  mcp: "MCP",
  a2ui: "A2UI",
};

const SOURCE_LABELS: Record<CatalogSourceOrigin, string> = {
  official: "Haekii 공식",
  org: "우리 조직",
  external: "외부 피드",
};

const ITEM_KIND_LABELS: Record<CatalogItemType, string> = {
  app: "업무 앱",
  skill: "절차 스킬",
  guide: "상시 규칙",
  mcp: "MCP 커넥터",
  bundle: "추천 팩",
};

const SKILL_ENTRY_PATH = "SKILL.md";

function classifyReaderRole(relPath: string, isBinary: boolean, executable?: boolean): DocumentReaderFileEntry["role"] {
  const lower = relPath.toLowerCase();
  if (lower === "skill.md") return "entry";
  if (executable || lower.startsWith("scripts/") || /\.(sh|bash|zsh|ps1|mjs|cjs|js|ts|py)$/.test(lower)) {
    return "script";
  }
  if (!isBinary && /\.(md|mdx|txt)$/.test(lower)) return "reference";
  return "asset";
}

function roleLabelForPath(path: string, isGuide: boolean): string {
  if (isGuide) return "상시 규칙";
  const lower = path.toLowerCase();
  if (lower === "skill.md") return "진입점 문서";
  if (lower.startsWith("playbooks/")) return "플레이북";
  if (lower.startsWith("glossary/")) return "용어집";
  if (lower.startsWith("scripts/")) return "스크립트";
  if (lower.startsWith("templates/")) return "템플릿";
  if (lower.endsWith(".md")) return "참조 지침";
  return "포함 파일";
}

export const Route = createFileRoute("/_app/catalog/$itemType/$slug")({
  loader: ({ context, params }) => {
    const parsedType = params.itemType as CatalogItemType;
    return Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.catalogDetail(parsedType, params.slug),
        queryFn: () => denApi.catalog.get(parsedType, params.slug),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.assistantProfile,
        queryFn: () => denApi.assistant.getProfile(),
      }),
      parsedType === "app"
        ? prefetchQuiet(context.queryClient, {
            queryKey: denQueryKeys.appDetail(params.slug),
            queryFn: () => denApi.apps.get(params.slug),
          })
        : Promise.resolve(),
    ]);
  },
  component: ExtensionDetailPage,
});

function ExtensionDetailPage() {
  const { itemType, slug } = Route.useParams();
  return (
    <ExtensionDetailContent
      key={`${itemType}:${slug}`}
      parsedType={itemType as CatalogItemType}
      slug={slug}
    />
  );
}

function ExtensionDetailContent({
  parsedType,
  slug,
}: {
  parsedType: CatalogItemType;
  slug: string;
}) {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = isAdminRole(user.role);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const isDocExtension = parsedType === "skill" || parsedType === "guide";

  // 스킬·가이드는 집중 문서 리더를 기본으로 열고, 상단에서 관계 맵 / 적용·정보로 전환합니다.
  const [docSection, setDocSection] = useState<"read" | "graph" | "info">("read");
  const [activeDocPath, setActiveDocPath] = useState<string>(SKILL_ENTRY_PATH);
  const [selectedGraphNodeId, setSelectedGraphNodeId] = useState<string>(SKILL_ENTRY_PATH);
  const [loadedFileCache, setLoadedFileCache] = useState<Record<string, string>>({});

  // 앱·MCP·추천팩 상세 탭 상태
  const [activeTab, setActiveTab] = useState("overview");
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [issuedOAuth, setIssuedOAuth] = useState<{
    clientId: string;
    clientSecret: string;
  } | null>(null);

  const detailQuery = useQuery({
    queryKey: denQueryKeys.catalogDetail(parsedType, slug),
    queryFn: () => denApi.catalog.get(parsedType, slug),
  });

  const profileQuery = useQuery({
    queryKey: denQueryKeys.assistantProfile,
    queryFn: () => denApi.assistant.getProfile(),
  });

  const appDetailQuery = useQuery({
    queryKey: denQueryKeys.appDetail(slug),
    queryFn: () => denApi.apps.get(slug),
    enabled: parsedType === "app",
  });

  const item = detailQuery.data;
  const appDetail = appDetailQuery.data;
  const itemFiles = useMemo(() => item?.files ?? [], [item?.files]);
  const itemTags = useMemo(() => item?.tags ?? [], [item?.tags]);
  const itemScreenshots = useMemo(() => item?.screenshots ?? [], [item?.screenshots]);
  const itemBundleMembers = useMemo(() => item?.bundleMembers ?? [], [item?.bundleMembers]);
  const itemRefs = useMemo(() => item?.refs ?? [], [item?.refs]);

  const entryPath = parsedType === "guide" ? `${slug}.md` : SKILL_ENTRY_PATH;
  const resolvedDocPath =
    parsedType === "guide"
      ? entryPath
      : activeDocPath === SKILL_ENTRY_PATH || itemFiles.some((f) => f.relPath === activeDocPath)
        ? activeDocPath
        : SKILL_ENTRY_PATH;

  const isReadingSubFile = parsedType === "skill" && resolvedDocPath !== SKILL_ENTRY_PATH;

  const fileQuery = useQuery({
    queryKey: denQueryKeys.catalogSkillFile(slug, resolvedDocPath),
    queryFn: async () => {
      const res = await denApi.catalog.getSkillFile(slug, resolvedDocPath);
      if (!res.isBinary && typeof res.content === "string") {
        setLoadedFileCache((prev) =>
          prev[res.relPath] === res.content ? prev : { ...prev, [res.relPath]: res.content ?? "" },
        );
      }
      return res;
    },
    enabled: isReadingSubFile,
  });

  const skillGraph = useMemo(() => {
    if (!item || !isDocExtension) return null;
    return buildSkillGraph({
      entryPath,
      entryTitle: item.title,
      entryDescription: item.description,
      entryMarkdown: item.contentBody ?? "",
      files: itemFiles,
      loadedContents: loadedFileCache,
      ontologyRefs: itemRefs,
    });
  }, [entryPath, isDocExtension, item, itemFiles, itemRefs, loadedFileCache]);

  const readerFiles = useMemo<DocumentReaderFileEntry[]>(() => {
    if (!item || parsedType !== "skill") return [];
    const entryLines = item.contentBody ? item.contentBody.split("\n").length : 0;
    const entries: DocumentReaderFileEntry[] = [
      {
        path: SKILL_ENTRY_PATH,
        label: SKILL_ENTRY_PATH,
        role: "entry",
        meta: entryLines > 0 ? `${entryLines}줄` : undefined,
      },
    ];
    for (const f of itemFiles) {
      entries.push({
        path: f.relPath,
        label: f.relPath.split("/").pop() ?? f.relPath,
        role: classifyReaderRole(f.relPath, f.isBinary, f.executable),
        meta: f.isBinary ? `${Math.max(1, Math.round(f.sizeBytes / 1024))}KB` : `${f.lineCount}줄`,
        isBinary: f.isBinary,
      });
    }
    return entries;
  }, [item, itemFiles, parsedType]);

  const relatedDocLinks = useMemo<DocumentReaderRelatedLink[]>(() => {
    if (!skillGraph) return [];
    const nodeMap = new Map(skillGraph.nodes.map((n) => [n.id, n]));
    const links: DocumentReaderRelatedLink[] = [];
    const seen = new Set<string>();
    for (const edge of skillGraph.edges) {
      if (edge.from === resolvedDocPath) {
        const target = nodeMap.get(edge.to);
        if (target?.filePath && !seen.has(target.filePath)) {
          seen.add(target.filePath);
          links.push({ path: target.filePath, label: target.label, hint: edge.label });
        }
      } else if (edge.to === resolvedDocPath) {
        const source = nodeMap.get(edge.from);
        if (source?.filePath && !seen.has(source.filePath)) {
          seen.add(source.filePath);
          links.push({ path: source.filePath, label: source.label, hint: "상위 참조" });
        }
      }
    }
    return links;
  }, [resolvedDocPath, skillGraph]);

  const isEquipped = useMemo(() => {
    if (!item || !profileQuery.data) return false;
    return profileQuery.data.equipments.some((eq) => eq.canonicalKey === item.canonicalKey);
  }, [item, profileQuery.data]);

  const canEquipToBot = Boolean(
    item &&
      item.status === "verified" &&
      (item.itemType === "skill" || item.itemType === "mcp") &&
      (item.runtime === "assistant" || item.runtime === "universal"),
  );

  const equipMutation = useMutation({
    mutationFn: () =>
      denApi.assistant.equip({
        itemType: item!.itemType as "skill" | "mcp",
        slug: item!.slug,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantProfile });
      toast.show({
        title: `'${item?.title}'을 내 AI 봇에 장착했습니다.`,
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: "장착 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const unequipMutation = useMutation({
    mutationFn: () => denApi.assistant.unequip(item!.canonicalKey),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.assistantProfile });
      toast.show({ title: "내 AI 봇에서 장착을 해제했습니다.", color: "neutral" });
    },
  });

  const approveAppMutation = useMutation({
    mutationFn: () => denApi.apps.approve(slug, { installForOrg: true }),
    onSuccess: (res) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: denQueryKeys.apps }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.appDetail(slug) }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.adminNavApps }),
        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
      ]);
      if (res.oauthCredentials) {
        setIssuedOAuth(res.oauthCredentials);
      }
      toast.show({ title: `'${res.app.title}' 앱을 승인·활성화했습니다.`, color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "앱 승인에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const rejectUpdateMutation = useMutation({
    mutationFn: () => denApi.apps.rejectUpdate(slug),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: denQueryKeys.apps }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.appDetail(slug) }),
      ]);
      toast.show({ title: "보안 변경 요청을 거절하고 기존 설정을 유지했습니다.", color: "neutral" });
    },
  });

  const favoriteMutation = useMutation({
    mutationFn: async (favorited: boolean) => {
      if (favorited) {
        await denApi.apps.removeFavorite(slug);
      } else {
        await denApi.apps.addFavorite(slug);
      }
      return !favorited;
    },
    onSuccess: (next) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: denQueryKeys.apps }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.appDetail(slug) }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.appFavorites }),
      ]);
      toast.show({
        title: next ? "사이드바 즐겨찾기에 고정했습니다." : "즐겨찾기에서 해제했습니다.",
        color: next ? "success" : "neutral",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () =>
      parsedType === "app"
        ? denApi.apps.remove(slug)
        : denApi.catalog.remove(parsedType, slug),
    onSuccess: async () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.apps }),
        queryClient.invalidateQueries({ queryKey: denQueryKeys.appFavorites }),
      ]);
      setDeleteDialogOpen(false);
      toast.show({ title: "항목을 삭제했습니다.", color: "neutral" });
      await navigate({ to: "/catalog" });
    },
  });

  const handleCopyInstallPrompt = async () => {
    if (!item) return;
    const text = `Co-op 익스텐션에서 '${item.canonicalKey}' 항목을 이 프로젝트에 설치해 줘`;
    try {
      await navigator.clipboard.writeText(text);
      toast.show({ title: "설치 요청 문구를 복사했습니다.", color: "success" });
    } catch {
      toast.show({ title: "클립보드 복사에 실패했습니다.", color: "warning" });
    }
  };

  const targetPathHint =
    item?.itemType === "guide"
      ? `docs/guides/${item.slug}.md`
      : item?.itemType === "skill"
        ? `.agents/skills/${item.slug}/SKILL.md`
        : item?.itemType === "mcp"
          ? "Remote MCP · /mcp"
          : null;

  const sourceOrigin: CatalogSourceOrigin =
    item?.sourceOrigin ?? (itemTags.includes("haekii-official") ? "official" : "org");
  const appCaps: AppCapability[] =
    appDetail?.capabilities && appDetail.capabilities.length > 0
      ? appDetail.capabilities
      : ["ui"];

  const activeDocContent = isReadingSubFile
    ? (fileQuery.data?.content ?? "")
    : (item?.contentBody ?? "");

  const activeDocFormat: "markdown" | "code" | "binary" = isReadingSubFile
    ? fileQuery.data?.isBinary
      ? "binary"
      : resolvedDocPath.toLowerCase().endsWith(".md") || resolvedDocPath.toLowerCase().endsWith(".mdx")
        ? "markdown"
        : "code"
    : "markdown";

  const primaryDocAction = canEquipToBot ? (
    isEquipped ? (
      <Button
        variant="filled"
        color="neutral"
        size="s"
        start={<Icon name="check-circle" size={15} />}
        loading={unequipMutation.isPending}
        onClick={() => unequipMutation.mutate()}
      >
        내 봇에 장착됨
      </Button>
    ) : (
      <Button
        color="brand"
        variant="accent"
        size="s"
        start={<Icon name="sparkles" size={15} />}
        loading={equipMutation.isPending}
        onClick={() => equipMutation.mutate()}
      >
        내 봇에 장착
      </Button>
    )
  ) : (
    <Button
      color="brand"
      variant="accent"
      size="s"
      start={<Icon name="copy" size={14} />}
      onClick={() => void handleCopyInstallPrompt()}
    >
      설치 안내 복사
    </Button>
  );

  return (
    <Page
      crumbs={[
        { label: "익스텐션", to: "/catalog" },
        { label: item?.title ?? slug },
      ]}
      maxWidth={isDocExtension ? 1360 : 980}
    >
      {detailQuery.isLoading ? (
        <div className="den-row" style={{ justifyContent: "center", padding: "64px 0" }}>
          <Spinner label="익스텐션 상세 불러오는 중" />
        </div>
      ) : !item ? (
        <DenEmptyState
          kind="not-found"
          title="익스텐션을 찾을 수 없습니다"
          description="요청한 앱 또는 스킬이 존재하지 않거나 삭제되었습니다."
          actions={
            <Button
              render={<Link to="/catalog" />}
              variant="outlined"
              size="s"
              start={<Icon name="arrow-left" size={14} />}
            >
              익스텐션으로 돌아가기
            </Button>
          }
        />
      ) : isDocExtension ? (
        <div className="coop-doc-detail-shell">
          {/* 컴팩트 문서 헤더: 스토어 장식을 덜어내고 문서 읽기·관계 맵에 즉시 집중 */}
          <header className="coop-doc-detail-head">
            <div className="coop-doc-detail-identity">
              <CatalogSquareTile item={item} size="compact" />
              <div className="coop-doc-detail-meta">
                <div className="coop-doc-detail-title-row">
                  <h2 className="coop-doc-detail-title">{item.title}</h2>
                  <Badge
                    color={sourceOrigin === "official" ? "brand" : "neutral"}
                    variant="filled-outlined"
                    size="xs"
                  >
                    {SOURCE_LABELS[sourceOrigin]}
                  </Badge>
                  <Badge variant="outlined" size="xs">
                    {ITEM_KIND_LABELS[item.itemType]}
                  </Badge>
                  <span className="den-mono den-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                    v{item.version}
                  </span>
                </div>
                <p className="coop-doc-detail-desc">{item.description}</p>
              </div>
            </div>

            <div className="coop-doc-detail-actions">
              <SegmentedControl
                label="스킬 문서 보기 모드"
                size="s"
                fit="content"
                value={docSection}
                onValueChange={(next) => {
                  const val = next as "read" | "graph" | "info";
                  setDocSection(val);
                  if (val === "graph") {
                    setSelectedGraphNodeId(resolvedDocPath);
                  }
                }}
                options={[
                  { value: "read", label: "문서 읽기" },
                  ...(parsedType === "skill" || itemRefs.length > 0
                    ? [{ value: "graph", label: `관계 맵${itemFiles.length > 0 ? ` (${itemFiles.length + 1})` : ""}` }]
                    : []),
                  { value: "info", label: "적용 · 정보" },
                ]}
              />
              {primaryDocAction}
            </div>
          </header>

          {docSection === "read" ? (
            <DocumentReader
              collectionTitle={item.slug}
              activePath={resolvedDocPath}
              activeRoleLabel={roleLabelForPath(resolvedDocPath, parsedType === "guide")}
              content={activeDocContent}
              contentFormat={activeDocFormat}
              loading={isReadingSubFile && fileQuery.isLoading}
              binaryMeta={
                isReadingSubFile && fileQuery.data?.isBinary
                  ? {
                      mimeType: fileQuery.data.mimeType,
                      sizeBytes: fileQuery.data.sizeBytes,
                      downloadUrl: fileQuery.data.downloadUrl,
                    }
                  : null
              }
              downloadUrl={isReadingSubFile ? fileQuery.data?.downloadUrl ?? null : null}
              files={readerFiles}
              onSelectFile={(nextPath) => {
                setActiveDocPath(nextPath);
                setSelectedGraphNodeId(nextPath);
              }}
              relatedFiles={relatedDocLinks}
              ontologyRefs={itemRefs}
              extraToolbarActions={
                parsedType === "skill" || itemRefs.length > 0 ? (
                  <Button
                    type="button"
                    variant="plain"
                    size="xs"
                    start={<Icon name="git-branch" size={14} />}
                    onClick={() => {
                      setSelectedGraphNodeId(resolvedDocPath);
                      setDocSection("graph");
                    }}
                  >
                    관계 맵
                  </Button>
                ) : null
              }
              inspectorFooter={
                <div className="den-stack-xs">
                  {primaryDocAction}
                  {canEquipToBot ? (
                    <Button
                      type="button"
                      variant="filled"
                      size="s"
                      start={<Icon name="copy" size={14} />}
                      onClick={() => void handleCopyInstallPrompt()}
                    >
                      설치 안내 복사
                    </Button>
                  ) : null}
                </div>
              }
            />
          ) : docSection === "graph" && skillGraph ? (
            <SkillGraphView
              graph={skillGraph}
              selectedNodeId={selectedGraphNodeId}
              onSelectNode={setSelectedGraphNodeId}
              onOpenFileInReader={(filePath) => {
                setActiveDocPath(filePath);
                setSelectedGraphNodeId(filePath);
                setDocSection("read");
              }}
            />
          ) : (
            <div className="coop-doc-info-grid">
              <div className="den-flat-stack">
                {canEquipToBot ? (
                  <FlatSection
                    title="메시지 AI 봇에서 바로 쓰기"
                    actions={
                      <Button
                        render={<Link to="/messages" />}
                        variant="outlined"
                        size="s"
                        end={<Icon name="arrow-right" size={14} />}
                      >
                        메시지로 이동
                      </Button>
                    }
                  >
                    <p className="den-muted" style={{ margin: 0 }}>
                      상단의 <strong>내 봇에 장착</strong> 버튼을 누르면 채팅 중 AI 봇이 이
                      스킬을 즉시 활용합니다.
                    </p>
                  </FlatSection>
                ) : null}

                <CodeSnippet
                  title="로컬 코딩 에이전트(Claude Code · Codex · Cursor)에서 적용"
                  description={
                    targetPathHint
                      ? `프로젝트 저장소의 ${targetPathHint} 경로에 배치됩니다. 수정은 원본 Git 저장소의 PR로 관리하세요.`
                      : "Co-op MCP가 연결된 에이전트 채팅창에 아래 문장을 입력하세요."
                  }
                  code={`Co-op 익스텐션에서 '${item.canonicalKey}' 항목을 이 프로젝트에 설치해 줘`}
                />

                {itemRefs.length > 0 ? (
                  <FlatSection title="연결된 온톨로지 엔티티">
                    <div className="den-row" style={{ flexWrap: "wrap", gap: "8px" }}>
                      {itemRefs.map((ref) => (
                        <Link
                          key={`${ref.targetEntityKey}-${ref.refField}`}
                          to="/ontology/$entityKey"
                          params={{ entityKey: ref.targetEntityKey }}
                          className="den-feed-entity-chip"
                        >
                          <Icon name="layers" variant="duotone" size={12} />
                          <span className="den-mono">{ref.targetEntityKey}</span>
                        </Link>
                      ))}
                    </div>
                  </FlatSection>
                ) : null}
              </div>

              <aside className="den-detail-aside">
                <div className="den-detail-aside-card">
                  <div className="den-detail-aside-card-head">
                    <strong>익스텐션 정보</strong>
                    <span className="den-mono den-tabular den-detail-version-chip">
                      v{item.version}
                    </span>
                  </div>

                  <dl className="den-detail-spec-list">
                    <div className="den-detail-spec-row">
                      <dt>출처</dt>
                      <dd>{SOURCE_LABELS[sourceOrigin]}</dd>
                    </div>
                    <div className="den-detail-spec-row">
                      <dt>구분</dt>
                      <dd>{ITEM_KIND_LABELS[item.itemType]}</dd>
                    </div>
                    <div className="den-detail-spec-row">
                      <dt>실행 환경</dt>
                      <dd>{RUNTIME_SHORT_LABELS[item.runtime]}</dd>
                    </div>
                    <div className="den-detail-spec-row">
                      <dt>공개 범위</dt>
                      <dd>
                        <VisibilityBadge visibility={item.visibility} />
                      </dd>
                    </div>
                    {itemFiles.length > 0 ? (
                      <div className="den-detail-spec-row">
                        <dt>포함 파일</dt>
                        <dd className="den-tabular">{itemFiles.length + 1}개</dd>
                      </div>
                    ) : null}
                    {item.sourcePath ? (
                      <div className="den-detail-spec-row">
                        <dt>원본 경로</dt>
                        <dd className="den-mono">{item.sourcePath}</dd>
                      </div>
                    ) : null}
                    <div className="den-detail-spec-row">
                      <dt>갱신일</dt>
                      <dd>{new Date(item.updatedAt).toLocaleDateString("ko-KR")}</dd>
                    </div>
                  </dl>

                  {item.homepageUrl ? (
                    <a
                      href={item.homepageUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="den-detail-ext-link"
                      style={{ marginTop: "var(--hkui-sys-space-xs)" }}
                    >
                      <Icon name="git-branch" size={14} />
                      <span>Git 원본 보기</span>
                    </a>
                  ) : null}

                  {isAdmin ? (
                    <div className="den-stack-xs" style={{ marginTop: "var(--hkui-sys-space-s)" }}>
                      <Button
                        render={<Link to="/admin/git" />}
                        variant="outlined"
                        size="xs"
                        start={<Icon name="git-branch" size={13} />}
                      >
                        Git 동기화 관리
                      </Button>
                      <Button
                        type="button"
                        variant="plain"
                        color="danger"
                        size="xs"
                        start={<Icon name="trash" size={13} />}
                        onClick={() => setDeleteDialogOpen(true)}
                      >
                        익스텐션 삭제
                      </Button>
                    </div>
                  ) : null}
                </div>
              </aside>
            </div>
          )}

          {isAdmin ? (
            <ConfirmAlertDialog
              id="delete-extension-dialog"
              open={deleteDialogOpen}
              title={`'${item.title}' 항목을 삭제할까요?`}
              description="목록에서 제거되며, 원본 Git 저장소에 파일이 남아 있으면 다음 동기화 때 다시 반영될 수 있습니다."
              confirmLabel="삭제"
              loading={deleteMutation.isPending}
              onCancel={() => setDeleteDialogOpen(false)}
              onConfirm={() => deleteMutation.mutate()}
            />
          ) : null}
        </div>
      ) : (
        <div className="den-detail-shell">
          <section className="den-detail-hero">
            <CatalogDetailBanner item={item} coverUrl={itemScreenshots[0] ?? null} />

            <div className="den-detail-identity-bar">
              <div className="den-detail-overlap-logo">
                <CatalogSquareTile item={item} size="hero" />
              </div>

              <div className="den-detail-primary-cta">
                {item.itemType === "app" && appDetail ? (
                  <div className="den-row" style={{ gap: "var(--hkui-sys-space-xs)", flexWrap: "wrap" }}>
                    {appDetail.approvalStatus === "pending_install" ? (
                      isAdmin ? (
                        <Button
                          color="brand"
                          variant="accent"
                          size="m"
                          loading={approveAppMutation.isPending}
                          onClick={() => approveAppMutation.mutate()}
                        >
                          설치 · SSO 활성화
                        </Button>
                      ) : (
                        <Badge color="warning" variant="filled" size="s">
                          관리자 설치 승인 대기
                        </Badge>
                      )
                    ) : (
                      <>
                        <Button
                          variant="outlined"
                          size="m"
                          start={
                            <Icon
                              name="star"
                              variant={appDetail.favorited ? "solid" : "linear"}
                              size={15}
                            />
                          }
                          loading={favoriteMutation.isPending}
                          onClick={() => favoriteMutation.mutate(Boolean(appDetail.favorited))}
                        >
                          {appDetail.favorited ? "즐겨찾기됨" : "즐겨찾기"}
                        </Button>
                        {isAdmin && appDetail.adminUrl ? (
                          <Button
                            variant="outlined"
                            size="m"
                            start={<Icon name="settings" size={15} />}
                            render={<Link to="/admin/apps/$slug" params={{ slug: item.slug }} />}
                          >
                            앱 관리
                          </Button>
                        ) : null}
                        <Button
                          color="brand"
                          variant="accent"
                          size="m"
                          start={<Icon name="grid" size={16} />}
                          render={<Link to="/explore" search={{ app: item.slug }} />}
                        >
                          앱 열기
                        </Button>
                      </>
                    )}
                  </div>
                ) : (
                  primaryDocAction
                )}
              </div>
            </div>

            <div className="den-detail-intro">
              <div className="den-row" style={{ gap: "8px", flexWrap: "wrap" }}>
                <h2 className="den-detail-title">{item.title}</h2>
                <Badge
                  color={sourceOrigin === "official" ? "brand" : "neutral"}
                  variant="filled-outlined"
                  size="xs"
                >
                  {SOURCE_LABELS[sourceOrigin]}
                </Badge>
                {item.itemType === "app"
                  ? appCaps.map((cap) => (
                      <Badge
                        key={cap}
                        color={cap === "mcp" ? "brand" : cap === "a2ui" ? "success" : "neutral"}
                        variant="outlined"
                        size="xs"
                      >
                        {APP_CAPABILITY_LABELS[cap]}
                      </Badge>
                    ))
                  : (
                      <Badge variant="outlined" size="xs">
                        {ITEM_KIND_LABELS[item.itemType]}
                      </Badge>
                    )}
              </div>

              <div className="den-detail-meta-line">
                <span>
                  <Icon name="layers" size={14} />
                  {ITEM_KIND_LABELS[item.itemType]} · {RUNTIME_SHORT_LABELS[item.runtime]}
                </span>
                <span className="den-mono den-tabular">v{item.version}</span>
                {item.sourcePath ? <span className="den-mono">{item.sourcePath}</span> : null}
              </div>

              <p className="den-detail-pitch">{item.description}</p>

              {(itemTags.length > 0 || item.homepageUrl) ? (
                <div className="den-detail-tags-row">
                  {itemTags.map((tag) => (
                    <span key={tag} className="den-store-mini-tag">
                      #{tag}
                    </span>
                  ))}
                  {item.homepageUrl ? (
                    <a
                      href={item.homepageUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="den-detail-ext-link"
                    >
                      <Icon name="git-branch" size={14} />
                      <span>Git 원본 보기</span>
                    </a>
                  ) : null}
                </div>
              ) : null}
            </div>
          </section>

          {issuedOAuth ? (
            <div className="den-stack-xs">
              <Callout color="success" size="s">
                <p>OAuth 2.0 SSO 클라이언트가 발급되었습니다. 아래 자격증명은 지금 1회만 표시됩니다.</p>
              </Callout>
              <CodeSnippet
                title="발급된 OAuth 자격증명"
                code={`COOP_OAUTH_CLIENT_ID=${issuedOAuth.clientId}\nCOOP_OAUTH_CLIENT_SECRET=${issuedOAuth.clientSecret}`}
              />
            </div>
          ) : null}

          {appDetail?.sourceDisconnected ? (
            <Callout color="warning" size="s">
              <strong>원본 Git 연결 끊김 경고</strong>
              <p>
                {appDetail.sourceDisconnectedReason ??
                  "원본 저장소에서 coop-app.json을 찾을 수 없습니다."}{" "}
                업무 중단을 막기 위해 기존 OAuth SSO 연결은 유지 중입니다.
              </p>
            </Callout>
          ) : null}

          {isAdmin && appDetail?.approvalStatus === "pending_reapproval" && appDetail.pendingManifest ? (
            <Callout color="danger" size="s">
              <div className="den-stack-xs">
                <strong>보안 재승인 필요 (Origin 또는 OAuth 스코프 변경 감지)</strong>
                <p>{appDetail.pendingManifest.reasons.join(" · ")}</p>
                <div className="den-row" style={{ gap: "8px" }}>
                  <Button
                    type="button"
                    color="brand"
                    variant="accent"
                    size="xs"
                    loading={approveAppMutation.isPending}
                    onClick={() => approveAppMutation.mutate()}
                  >
                    변경 재승인 및 반영
                  </Button>
                  <Button
                    type="button"
                    variant="outlined"
                    size="xs"
                    loading={rejectUpdateMutation.isPending}
                    onClick={() => rejectUpdateMutation.mutate()}
                  >
                    변경 거절 (기존 설정 유지)
                  </Button>
                </div>
              </div>
            </Callout>
          ) : null}

          <hr className="den-store-divider" />

          <div className="den-detail-split">
            <div className="den-detail-main">
              <div className="den-detail-tabs-row">
                <Tabs
                  label="익스텐션 상세 탭"
                  variant="plain"
                  size="m"
                  value={activeTab}
                  onValueChange={setActiveTab}
                >
                  <TabsList>
                    <TabsTab value="overview">소개</TabsTab>
                    <TabsTab value="install">적용 · 사용법</TabsTab>
                  </TabsList>
                </Tabs>
              </div>

              {activeTab === "overview" ? (
                <div className="den-stack-m">
                  {item.itemType === "app" && appDetail ? (
                    <FlatSection title="실행 및 연동 명세">
                      <dl className="den-detail-spec-list">
                        <div className="den-detail-spec-row">
                          <dt>실행 주소</dt>
                          <dd className="den-mono">{appDetail.launchUrl}</dd>
                        </div>
                        {appDetail.adminUrl ? (
                          <div className="den-detail-spec-row">
                            <dt>관리 주소</dt>
                            <dd className="den-mono">{appDetail.adminUrl}</dd>
                          </div>
                        ) : null}
                        {appDetail.mcpUrl ? (
                          <div className="den-detail-spec-row">
                            <dt>MCP 서버</dt>
                            <dd className="den-mono">{appDetail.mcpUrl}</dd>
                          </div>
                        ) : null}
                        <div className="den-detail-spec-row">
                          <dt>인증 방식</dt>
                          <dd>{appDetail.authMode === "oauth" ? "OAuth 2.0 PKCE SSO" : "무인증 (Tier 1)"}</dd>
                        </div>
                        {appDetail.requestedScopes.length > 0 ? (
                          <div className="den-detail-spec-row">
                            <dt>요청 스코프</dt>
                            <dd className="den-mono">{appDetail.requestedScopes.join(", ")}</dd>
                          </div>
                        ) : null}
                      </dl>
                    </FlatSection>
                  ) : null}

                  {item.itemType === "mcp" ? (
                    <FlatSection title="MCP 연결 명세">
                      <pre className="den-code">{JSON.stringify(item.spec, null, 2)}</pre>
                    </FlatSection>
                  ) : null}

                  {item.itemType === "bundle" ? (
                    <FlatSection title="추천 팩 구성 항목">
                      {itemBundleMembers.length === 0 ? (
                        <div className="den-muted">연결된 하위 스킬·규칙이 없습니다.</div>
                      ) : (
                        <div className="den-cat-item-list">
                          {itemBundleMembers.map((m) => (
                            <Link
                              key={m.id}
                              to="/catalog/$itemType/$slug"
                              params={{ itemType: m.itemType, slug: m.slug }}
                              className="den-cat-item-row"
                            >
                              <CatalogSquareTile item={m} size="compact" />
                              <div className="den-cat-item-row-body">
                                <span className="den-store-featured-title">{m.title}</span>
                                <p className="den-cat-item-row-desc">{m.description}</p>
                              </div>
                            </Link>
                          ))}
                        </div>
                      )}
                    </FlatSection>
                  ) : null}

                  {itemRefs.length > 0 ? (
                    <FlatSection title="연결된 온톨로지 엔티티">
                      <div className="den-row" style={{ flexWrap: "wrap" }}>
                        {itemRefs.map((ref) => (
                          <Link
                            key={`${ref.targetEntityKey}-${ref.refField}`}
                            to="/ontology/$entityKey"
                            params={{ entityKey: ref.targetEntityKey }}
                            className="den-feed-entity-chip"
                          >
                            <Icon name="layers" variant="duotone" size={12} />
                            <span className="den-mono">{ref.targetEntityKey}</span>
                          </Link>
                        ))}
                      </div>
                    </FlatSection>
                  ) : null}
                </div>
              ) : (
                <div className="den-flat-stack">
                  <CodeSnippet
                    title="로컬 코딩 에이전트(Claude Code · Codex · Cursor)에서 적용"
                    description={
                      targetPathHint
                        ? `프로젝트 저장소의 ${targetPathHint} 경로에 배치됩니다. 수정은 원본 Git 저장소의 PR로 관리하세요.`
                        : "Co-op MCP가 연결된 에이전트 채팅창에 아래 문장을 입력하세요."
                    }
                    code={`Co-op 익스텐션에서 '${item.canonicalKey}' 항목을 이 프로젝트에 설치해 줘`}
                  />
                </div>
              )}
            </div>

            <aside className="den-detail-aside">
              <div className="den-detail-aside-card">
                <div className="den-detail-aside-card-head">
                  <strong>익스텐션 정보</strong>
                  <span className="den-mono den-tabular den-detail-version-chip">
                    v{item.version}
                  </span>
                </div>

                <dl className="den-detail-spec-list">
                  <div className="den-detail-spec-row">
                    <dt>출처</dt>
                    <dd>{SOURCE_LABELS[sourceOrigin]}</dd>
                  </div>
                  <div className="den-detail-spec-row">
                    <dt>구분</dt>
                    <dd>{ITEM_KIND_LABELS[item.itemType]}</dd>
                  </div>
                  <div className="den-detail-spec-row">
                    <dt>실행 환경</dt>
                    <dd>{RUNTIME_SHORT_LABELS[item.runtime]}</dd>
                  </div>
                  <div className="den-detail-spec-row">
                    <dt>공개 범위</dt>
                    <dd>
                      <VisibilityBadge visibility={item.visibility} />
                    </dd>
                  </div>
                  <div className="den-detail-spec-row">
                    <dt>갱신일</dt>
                    <dd>{new Date(item.updatedAt).toLocaleDateString("ko-KR")}</dd>
                  </div>
                </dl>

                {isAdmin ? (
                  <div className="den-stack-xs" style={{ marginTop: "var(--hkui-sys-space-s)" }}>
                    <Button
                      render={<Link to="/admin/git" />}
                      variant="outlined"
                      size="xs"
                      start={<Icon name="git-branch" size={13} />}
                    >
                      Git 동기화 관리
                    </Button>
                    <Button
                      type="button"
                      variant="plain"
                      color="danger"
                      size="xs"
                      start={<Icon name="trash" size={13} />}
                      onClick={() => setDeleteDialogOpen(true)}
                    >
                      익스텐션 삭제
                    </Button>
                  </div>
                ) : null}
              </div>
            </aside>
          </div>

          {isAdmin ? (
            <ConfirmAlertDialog
              id="delete-extension-dialog"
              open={deleteDialogOpen}
              title={`'${item.title}' 항목을 삭제할까요?`}
              description="목록에서 제거되며, 원본 Git 저장소에 파일이 남아 있으면 다음 동기화 때 다시 반영될 수 있습니다."
              confirmLabel="삭제"
              loading={deleteMutation.isPending}
              onCancel={() => setDeleteDialogOpen(false)}
              onConfirm={() => deleteMutation.mutate()}
            />
          ) : null}
        </div>
      )}
    </Page>
  );
}
