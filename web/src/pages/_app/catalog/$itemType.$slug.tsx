import { useMemo, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Card,
  Field,
  FieldGroup,
  ModalDialog,
  SegmentedControl,
  Select,
  Spinner,
  Tabs,
  TabsList,
  TabsTab,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { ChatMarkdown } from "@/features/assistant/chat-markdown";
import {
  CATALOG_TYPE_SHORT_LABELS,
  CatalogAppIcon,
  CatalogMediaUploader,
} from "@/features/catalog/catalog-artwork";
import {
  SkillFolderPicker,
  type SelectedSkillUploadFile,
} from "@/features/catalog/skill-folder-picker";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { CatalogItemType, CatalogRuntime } from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { CodeSnippet } from "@/shared/ui/code-snippet";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import {
  OntologyStatusBadge,
  RuntimeBadge,
  VisibilityBadge,
} from "@/shared/ui/status-badge";

export const Route = createFileRoute("/_app/catalog/$itemType/$slug")({
  component: CatalogDetailPage,
});

function suggestNextVersion(current: string): string {
  const parts = current.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return `${parts[0]}.${parts[1]}.${parts[2]! + 1}`;
  }
  return `${current}.1`;
}

function CatalogDetailPage() {
  const { itemType, slug } = Route.useParams();
  const parsedType = itemType as CatalogItemType;
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = isAdminRole(user.role);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [activeTab, setActiveTab] = useState("overview");
  const [docViewMode, setDocViewMode] = useState<"rendered" | "raw">("rendered");
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; caption: string } | null>(null);

  const publishDialogRef = useRef<HTMLDialogElement>(null);
  const editMetaDialogRef = useRef<HTMLDialogElement>(null);

  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [nextVersion, setNextVersion] = useState("");
  const [changelog, setChangelog] = useState("");
  const [draftRuntime, setDraftRuntime] = useState<CatalogRuntime>("universal");
  const [draftBody, setDraftBody] = useState("");
  const [draftFiles, setDraftFiles] = useState<SelectedSkillUploadFile[]>([]);
  const [publishError, setPublishError] = useState<string | null>(null);

  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editIconUrl, setEditIconUrl] = useState<string | null>(null);
  const [editScreenshots, setEditScreenshots] = useState<string[]>([]);
  const [editMetaError, setEditMetaError] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: denQueryKeys.catalogDetail(parsedType, slug),
    queryFn: () => denApi.catalog.get(parsedType, slug),
  });

  const profileQuery = useQuery({
    queryKey: denQueryKeys.assistantProfile,
    queryFn: () => denApi.assistant.getProfile(),
  });

  const revisionsQuery = useQuery({
    queryKey: denQueryKeys.catalogRevisions(parsedType, slug),
    queryFn: () => denApi.catalog.listRevisions(parsedType, slug),
    enabled: parsedType === "guide" || parsedType === "skill",
  });

  const item = detailQuery.data;
  const activeFilePath = selectedFilePath ?? item?.files[0]?.relPath ?? null;

  const fileQuery = useQuery({
    queryKey: denQueryKeys.catalogSkillFile(slug, activeFilePath ?? ""),
    queryFn: () => denApi.catalog.getSkillFile(slug, activeFilePath!),
    enabled: parsedType === "skill" && activeFilePath !== null && activeTab === "files",
  });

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
        title: `'${item?.title}'을 내 AI 비서에 장착했습니다.`,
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
      toast.show({ title: "내 AI 비서에서 장착을 해제했습니다.", color: "neutral" });
    },
  });

  const approveMutation = useMutation({
    mutationFn: () => denApi.catalog.update(parsedType, slug, { status: "verified" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      toast.show({ title: "항목을 승인했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: "승인 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const editMetaMutation = useMutation({
    mutationFn: () =>
      denApi.catalog.update(parsedType, slug, {
        title: editTitle.trim(),
        description: editDesc.trim(),
        iconUrl: editIconUrl,
        screenshots: editScreenshots,
        tags: editTags
          .split(",")
          .map((t) => t.trim().replace(/^#/, "").toLowerCase())
          .filter(Boolean)
          .slice(0, 10),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      editMetaDialogRef.current?.close();
      toast.show({ title: "상품 소개와 이미지를 업데이트했습니다.", color: "success" });
    },
    onError: (err) => {
      setEditMetaError(
        err instanceof ProblemDetailsError ? err.message : "수정에 실패했습니다.",
      );
    },
  });

  const publishMutation = useMutation({
    mutationFn: (payload: {
      version: string;
      changelog: string;
      runtime: CatalogRuntime;
      contentBody: string;
      files?: SelectedSkillUploadFile[];
    }) =>
      denApi.catalog.publishRevision(parsedType, slug, {
        version: payload.version,
        changelog: payload.changelog,
        runtime: payload.runtime,
        contentBody: payload.contentBody,
        files:
          payload.files && payload.files.length > 0
            ? payload.files.map((f) => ({
                relPath: f.relPath,
                content: f.content,
                contentBase64: f.contentBase64,
                mimeType: f.mimeType,
                isBinary: f.isBinary,
                executable: f.executable,
              }))
            : undefined,
        status: "verified",
      }),
    onSuccess: (rev) => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      publishDialogRef.current?.close();
      setPublishError(null);
      toast.show({
        title: `새 버전 v${rev.version}을 발행했습니다.`,
        description: "이 규칙을 추적 중인 프로젝트 검진 시 업데이트가 제안됩니다.",
        color: "success",
      });
    },
    onError: (err) => {
      setPublishError(
        err instanceof ProblemDetailsError ? err.message : "새 버전 발행에 실패했습니다.",
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => denApi.catalog.remove(parsedType, slug),
    onSuccess: async () => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      setDeleteDialogOpen(false);
      toast.show({ title: "항목을 삭제했습니다.", color: "neutral" });
      await navigate({ to: "/catalog" });
    },
    onError: (err) => {
      toast.show({
        title: "삭제 실패",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const revisions = revisionsQuery.data ?? [];
  const canPublishRevision = isAdmin && (parsedType === "guide" || parsedType === "skill");

  // 상품 스크린샷 + 스킬 CAS 이미지 첨부파일을 하나의 갤러리로 합쳐 보여줍니다.
  const galleryImages = useMemo(() => {
    if (!item) return [];
    const list: Array<{ url: string; caption: string }> = item.screenshots.map((url, idx) => ({
      url,
      caption: `${item.title} 미리보기 ${idx + 1}`,
    }));
    for (const f of item.files) {
      if (f.isBinary && f.mimeType.startsWith("image/") && f.mimeType !== "image/svg+xml") {
        list.push({ url: f.downloadUrl, caption: f.relPath });
      }
    }
    return list;
  }, [item]);

  const openEditMetaModal = () => {
    if (!item) return;
    setEditTitle(item.title);
    setEditDesc(item.description);
    setEditTags(item.tags.join(", "));
    setEditIconUrl(item.iconUrl);
    setEditScreenshots(item.screenshots);
    setEditMetaError(null);
    editMetaDialogRef.current?.showModal();
  };

  const openPublishModal = () => {
    if (!item) return;
    setNextVersion(suggestNextVersion(item.version));
    setChangelog("");
    setDraftRuntime(item.runtime);
    setDraftBody(item.contentBody ?? "");
    setDraftFiles([]);
    setPublishError(null);
    publishDialogRef.current?.showModal();
  };

  const handlePublishSubmit = (e: FormEvent) => {
    e.preventDefault();
    setPublishError(null);
    publishMutation.mutate({
      version: nextVersion.trim(),
      changelog: changelog.trim(),
      runtime: draftRuntime,
      contentBody: draftBody,
      files: parsedType === "skill" && draftFiles.length > 0 ? draftFiles : undefined,
    });
  };

  const handleCopyInstallPrompt = async () => {
    if (!item) return;
    const text = `Den 마켓스토어에서 '${item.canonicalKey}' 항목을 이 프로젝트에 설치해 줘`;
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
        : null;

  return (
    <Page
      crumbs={[
        { label: "마켓스토어", to: "/catalog" },
        { label: item?.title ?? slug },
      ]}
      maxWidth={1120}
      actions={
        item && isAdmin ? (
          <>
            <Button
              variant="outlined"
              size="s"
              start={<Icon name="edit" size={14} />}
              onClick={openEditMetaModal}
            >
              소개 · 이미지 편집
            </Button>
            {canPublishRevision ? (
              <Button
                variant="outlined"
                size="s"
                start={<Icon name="upload" size={14} />}
                onClick={openPublishModal}
              >
                새 버전 발행
              </Button>
            ) : null}
            {item.status !== "verified" ? (
              <Button
                color="success"
                variant="accent"
                size="s"
                start={<Icon name="check-circle" size={15} />}
                loading={approveMutation.isPending}
                onClick={() => approveMutation.mutate()}
              >
                승인
              </Button>
            ) : null}
            <Button
              color="danger"
              variant="plain"
              size="s"
              aria-label="삭제"
              onClick={() => setDeleteDialogOpen(true)}
            >
              <Icon name="trash" size={15} />
            </Button>
          </>
        ) : null
      }
    >
      {detailQuery.isLoading ? (
        <div className="den-row" style={{ justifyContent: "center", padding: "64px 0" }}>
          <Spinner label="항목 상세 불러오는 중" />
        </div>
      ) : !item ? (
        <DenEmptyState
          kind="not-found"
          title="항목을 찾을 수 없습니다"
          description="요청한 가이드, 스킬 또는 도구가 존재하지 않거나 삭제되었습니다."
          actions={
            <Button
              render={<Link to="/catalog" />}
              variant="outlined"
              start={<Icon name="arrow-left" size={15} />}
            >
              마켓스토어로 돌아가기
            </Button>
          }
        />
      ) : (
        <div className="den-stack-l">
          {/* 앱스토어 상품 히어로 헤더 */}
          <section className="den-store-detail-hero">
            <div className="den-store-detail-id">
              <CatalogAppIcon item={item} size="l" />
              <div className="den-stack-xs" style={{ minWidth: 0 }}>
                <div className="den-row" style={{ gap: "var(--hkui-sys-space-xs)" }}>
                  <Badge color="brand" variant="filled-outlined" size="xs">
                    {CATALOG_TYPE_SHORT_LABELS[item.itemType]}
                  </Badge>
                  <RuntimeBadge runtime={item.runtime} />
                  <VisibilityBadge visibility={item.visibility} />
                  {item.status !== "verified" ? <OntologyStatusBadge status={item.status} /> : null}
                </div>
                <h2 className="den-store-detail-title">{item.title}</h2>
                <p className="den-store-detail-pitch">{item.description}</p>
                {item.tags.length > 0 ? (
                  <div className="den-row" style={{ gap: "6px" }}>
                    {item.tags.map((tag) => (
                      <span key={tag} className="den-store-mini-tag">
                        #{tag}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="den-store-detail-actions">
              {canEquipToBot ? (
                isEquipped ? (
                  <Button
                    variant="filled"
                    color="neutral"
                    size="m"
                    start={<Icon name="check-circle" size={16} />}
                    loading={unequipMutation.isPending}
                    onClick={() => unequipMutation.mutate()}
                  >
                    내 봇에 장착됨
                  </Button>
                ) : (
                  <Button
                    color="brand"
                    variant="accent"
                    size="m"
                    start={<Icon name="sparkles" size={16} />}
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
                  size="m"
                  start={<Icon name="copy" size={15} />}
                  onClick={() => void handleCopyInstallPrompt()}
                >
                  설치 안내 복사
                </Button>
              )}
              <div className="den-store-detail-meta-bar">
                <span className="den-mono den-tabular">v{item.version}</span>
                {item.files.length > 0 ? (
                  <span>첨부 {item.files.length}개</span>
                ) : null}
                <span>{new Date(item.updatedAt).toLocaleDateString("ko-KR")}</span>
              </div>
            </div>
          </section>

          {/* 스크린샷 갤러리 (이미지가 있거나 관리자 편집 안내) */}
          {galleryImages.length > 0 ? (
            <section className="den-stack-xs" aria-label="미리보기 갤러리">
              <div className="den-store-gallery">
                {galleryImages.map((img, idx) => (
                  <button
                    key={`${img.url}-${idx}`}
                    type="button"
                    className="den-store-gallery-shot"
                    onClick={() => setLightboxImage(img)}
                  >
                    <img src={img.url} alt={img.caption} loading="lazy" />
                  </button>
                ))}
              </div>
            </section>
          ) : isAdmin ? (
            <div className="den-store-gallery-hint">
              <div className="den-row" style={{ gap: "var(--hkui-sys-space-xs)" }}>
                <Icon name="image" size={16} />
                <span>실행 예시 스크린샷이나 대표 아이콘을 첨부하면 상품 페이지가 훨씬 풍성해집니다.</span>
              </div>
              <Button variant="filled" size="xs" onClick={openEditMetaModal}>
                이미지 추가
              </Button>
            </div>
          ) : null}

          {/* 깔끔한 탭 내비게이션 */}
          <Tabs
            label="상품 상세 탭"
            variant="plain"
            size="m"
            value={activeTab}
            onValueChange={setActiveTab}
          >
            <TabsList>
              <TabsTab value="overview">소개</TabsTab>
              {item.itemType === "skill" && item.files.length > 0 ? (
                <TabsTab value="files">포함 파일 ({item.files.length})</TabsTab>
              ) : null}
              <TabsTab value="install">설치 · 사용법</TabsTab>
              {parsedType === "guide" || parsedType === "skill" ? (
                <TabsTab value="revisions">버전 이력 ({revisions.length})</TabsTab>
              ) : null}
            </TabsList>
          </Tabs>

          {/* 탭 1: 소개 */}
          {activeTab === "overview" ? (
            <div className="den-stack-m">
              {(item.itemType === "skill" || item.itemType === "guide") ? (
                <Card
                  variant="outlined"
                  size="m"
                  header={
                    <div className="den-row-between">
                      <strong>{item.itemType === "guide" ? "가이드 문서" : "스킬 안내서 (SKILL.md)"}</strong>
                      <SegmentedControl
                        label="문서 보기 형식"
                        size="xs"
                        fit="content"
                        value={docViewMode}
                        onValueChange={(next) => setDocViewMode(next as "rendered" | "raw")}
                        options={[
                          { value: "rendered", label: "읽기 보기" },
                          { value: "raw", label: "마크다운 원문" },
                        ]}
                      />
                    </div>
                  }
                >
                  {!item.contentBody ? (
                    <div className="den-muted">(본문 없음)</div>
                  ) : docViewMode === "rendered" ? (
                    <div className="den-doc-markdown">
                      <ChatMarkdown content={item.contentBody} />
                    </div>
                  ) : (
                    <pre className="den-code">{item.contentBody}</pre>
                  )}
                </Card>
              ) : null}

              {item.itemType === "mcp" ? (
                <Card
                  variant="outlined"
                  size="m"
                  header={<strong>MCP 연결 명세 (실물 시크릿 제외)</strong>}
                >
                  <pre className="den-code">{JSON.stringify(item.spec, null, 2)}</pre>
                </Card>
              ) : null}

              {item.itemType === "bundle" ? (
                <Card variant="outlined" size="m" header={<strong>번들 구성 항목</strong>}>
                  {item.bundleMembers.length === 0 ? (
                    <div className="den-muted">연결된 하위 가이드·스킬·MCP가 없습니다.</div>
                  ) : (
                    <div className="den-store-grid">
                      {item.bundleMembers.map((m) => (
                        <Link
                          key={m.id}
                          to="/catalog/$itemType/$slug"
                          params={{ itemType: m.itemType, slug: m.slug }}
                          className="den-store-bundle-row"
                        >
                          <CatalogAppIcon item={m} size="s" />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600 }}>{m.title}</div>
                            <div className="den-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                              {m.description}
                            </div>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </Card>
              ) : null}

              {item.refs.length > 0 ? (
                <Card variant="outlined" size="m" header={<strong>연결된 회사 지식</strong>}>
                  <div className="den-row">
                    {item.refs.map((ref) => (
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
                </Card>
              ) : null}
            </div>
          ) : null}

          {/* 탭 2: 포함 파일 (2단 탐색기 + 즉시 미리보기) */}
          {activeTab === "files" && item.itemType === "skill" ? (
            <div className="den-store-file-browser">
              <div className="den-store-file-list">
                {item.files.map((f) => (
                  <button
                    key={f.relPath}
                    type="button"
                    className="den-store-file-row"
                    data-active={activeFilePath === f.relPath ? "" : undefined}
                    onClick={() => setSelectedFilePath(f.relPath)}
                  >
                    <Icon name={f.isBinary ? "image" : "document"} size={15} />
                    <span className="den-store-file-name">{f.relPath}</span>
                    <span className="den-store-file-meta">
                      {f.isBinary
                        ? `${Math.max(1, Math.round(f.sizeBytes / 1024))}KB`
                        : `${f.lineCount}줄`}
                    </span>
                  </button>
                ))}
              </div>

              <div className="den-store-file-preview">
                {fileQuery.isLoading ? (
                  <div className="den-row" style={{ justifyContent: "center", padding: "48px 0" }}>
                    <Spinner size="s" label="파일 불러오는 중" />
                  </div>
                ) : fileQuery.data ? (
                  <div className="den-stack-s">
                    <div className="den-row-between">
                      <div className="den-row" style={{ gap: "6px" }}>
                        <span className="den-mono" style={{ fontWeight: 600 }}>
                          {fileQuery.data.relPath}
                        </span>
                        <Badge color="neutral" variant="outlined" size="xs">
                          {fileQuery.data.mimeType}
                        </Badge>
                      </div>
                      <Button
                        href={fileQuery.data.downloadUrl}
                        linkProps={{ download: true }}
                        size="xs"
                        variant="filled"
                        start={<Icon name="download" size={13} />}
                      >
                        다운로드
                      </Button>
                    </div>
                    {fileQuery.data.isBinary ? (
                      fileQuery.data.mimeType.startsWith("image/") &&
                      fileQuery.data.mimeType !== "image/svg+xml" ? (
                        <div className="den-store-file-image-stage">
                          <img
                            src={fileQuery.data.downloadUrl}
                            alt={fileQuery.data.relPath}
                          />
                        </div>
                      ) : (
                        <Callout color="neutral" size="s">
                          <p>
                            바이너리 파일({fileQuery.data.mimeType} ·{" "}
                            {fileQuery.data.sizeBytes.toLocaleString()} bytes)입니다. 우측 상단
                            다운로드 버튼으로 내려받으세요.
                          </p>
                        </Callout>
                      )
                    ) : fileQuery.data.relPath.endsWith(".md") ? (
                      <div className="den-doc-markdown">
                        <ChatMarkdown content={fileQuery.data.content ?? ""} />
                      </div>
                    ) : (
                      <pre className="den-code">{fileQuery.data.content ?? ""}</pre>
                    )}
                  </div>
                ) : (
                  <div className="den-muted">왼쪽에서 미리 볼 파일을 선택하세요.</div>
                )}
              </div>
            </div>
          ) : null}

          {/* 탭 3: 설치 · 사용법 */}
          {activeTab === "install" ? (
            <div className="den-stack-m">
              {canEquipToBot ? (
                <Card variant="outlined" size="m" header={<strong>웹 AI 비서 · 봇에서 바로 쓰기</strong>}>
                  <div className="den-row-between">
                    <p className="den-muted" style={{ margin: 0 }}>
                      상단의 <strong>내 봇에 장착</strong> 버튼을 누르거나 봇 스튜디오에서 장착하면
                      채팅 중 바로 이 능력을 활용할 수 있습니다.
                    </p>
                    <Button
                      render={<Link to="/assistant" />}
                      variant="outlined"
                      size="s"
                      end={<Icon name="arrow-right" size={14} />}
                    >
                      AI 비서로 이동
                    </Button>
                  </div>
                </Card>
              ) : null}

              <CodeSnippet
                title="로컬 코딩 에이전트(Claude Code · Codex · Cursor)에서 설치"
                description={
                  targetPathHint
                    ? `프로젝트 저장소의 ${targetPathHint} 경로에 배치되고 .agents/context.lock.json으로 자동 추적됩니다.`
                    : "Den MCP가 연결된 프로젝트 채팅창에 아래 문장을 입력하면 자동으로 적용됩니다."
                }
                code={`Den 마켓스토어에서 '${item.canonicalKey}' 항목을 이 프로젝트에 설치해 줘`}
              />

              <Card variant="outlined" size="m" header={<strong>식별자 정보</strong>}>
                <dl className="den-attr-dl">
                  <div className="den-attr-row">
                    <dt className="den-attr-key">식별자 (Canonical Key)</dt>
                    <dd className="den-attr-val den-mono">{item.canonicalKey}</dd>
                  </div>
                  {targetPathHint ? (
                    <div className="den-attr-row">
                      <dt className="den-attr-key">프로젝트 배치 경로</dt>
                      <dd className="den-attr-val den-mono">{targetPathHint}</dd>
                    </div>
                  ) : null}
                  <div className="den-attr-row">
                    <dt className="den-attr-key">현재 버전</dt>
                    <dd className="den-attr-val den-mono">v{item.version}</dd>
                  </div>
                </dl>
              </Card>
            </div>
          ) : null}

          {/* 탭 4: 버전 이력 */}
          {activeTab === "revisions" ? (
            <Card variant="outlined" size="m">
              {revisions.length === 0 ? (
                <div className="den-muted">
                  아직 기록된 버전 스냅샷이 없습니다. 새 버전을 발행하면 이곳에 이력이 남습니다.
                </div>
              ) : (
                <div className="den-stack-xs">
                  {revisions.map((rev) => (
                    <div
                      key={rev.id}
                      className="den-row-between"
                      style={{
                        padding: "var(--hkui-sys-space-xs) 0",
                        borderBottom: "1px solid var(--hkui-sys-color-surface-border)",
                      }}
                    >
                      <div className="den-stack-2xs">
                        <div className="den-row">
                          <Badge color="brand" variant="filled-outlined" size="xs">
                            v{rev.version}
                          </Badge>
                          <span style={{ fontWeight: 500 }}>
                            {rev.changelog || "변경 요약 없음"}
                          </span>
                        </div>
                        <span className="den-mono den-muted" style={{ fontSize: "11px" }}>
                          {rev.contentHash.slice(0, 20)}...
                        </span>
                      </div>
                      <span className="den-muted" style={{ fontSize: "12px" }}>
                        {new Date(rev.createdAt).toLocaleString("ko-KR")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ) : null}

          {/* 스크린샷 확대 라이트박스 */}
          {lightboxImage ? (
            <div
              className="den-lightbox-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label={lightboxImage.caption}
              onClick={() => setLightboxImage(null)}
            >
              <div className="den-lightbox-frame" onClick={(e) => e.stopPropagation()}>
                <div className="den-row-between">
                  <span style={{ fontWeight: 600, fontSize: "var(--hkui-sys-font-size-s)" }}>
                    {lightboxImage.caption}
                  </span>
                  <Button
                    type="button"
                    variant="plain"
                    size="xs"
                    aria-label="닫기"
                    onClick={() => setLightboxImage(null)}
                  >
                    <Icon name="close" size={16} />
                  </Button>
                </div>
                <img src={lightboxImage.url} alt={lightboxImage.caption} />
              </div>
            </div>
          ) : null}

          {/* 상품 소개 · 아이콘 · 스크린샷 편집 모달 */}
          {isAdmin ? (
            <ModalDialog
              id="edit-catalog-meta-dialog"
              ref={editMetaDialogRef}
              size="l"
              label="상품 소개 및 이미지 편집"
            >
              <form
                className="den-dialog-content"
                onSubmit={(e) => {
                  e.preventDefault();
                  setEditMetaError(null);
                  editMetaMutation.mutate();
                }}
              >
                <div className="den-row-between">
                  <h2 className="den-dialog-title">상품 소개 · 이미지 편집</h2>
                  <Button
                    type="button"
                    variant="plain"
                    size="xs"
                    aria-label="닫기"
                    onClick={() => editMetaDialogRef.current?.close()}
                  >
                    <Icon name="close" size={16} />
                  </Button>
                </div>
                {editMetaError ? (
                  <Callout color="danger" size="s" role="alert">
                    <p>{editMetaError}</p>
                  </Callout>
                ) : null}

                <TextField
                  variant="plain"
                  size="l"
                  className="den-linear-title-field"
                  aria-label="표시 이름"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  required
                />
                <TextField
                  variant="filled"
                  size="m"
                  aria-label="한 줄 소개"
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  required
                />
                <Field label="태그 (쉼표 구분)">
                  <TextField
                    variant="filled"
                    size="s"
                    placeholder="예: design, frontend, workflow"
                    value={editTags}
                    onChange={(e) => setEditTags(e.target.value)}
                  />
                </Field>
                <CatalogMediaUploader
                  iconUrl={editIconUrl}
                  screenshots={editScreenshots}
                  onIconChange={setEditIconUrl}
                  onScreenshotsChange={setEditScreenshots}
                />
                <div className="den-linear-footer">
                  <span />
                  <div className="den-row">
                    <Button
                      type="button"
                      variant="plain"
                      size="s"
                      onClick={() => editMetaDialogRef.current?.close()}
                    >
                      취소
                    </Button>
                    <Button
                      type="submit"
                      color="brand"
                      variant="accent"
                      size="s"
                      loading={editMetaMutation.isPending}
                    >
                      저장
                    </Button>
                  </div>
                </div>
              </form>
            </ModalDialog>
          ) : null}

          {/* 새 버전 발행 모달 */}
          {canPublishRevision ? (
            <ModalDialog
              id="publish-revision-dialog"
              ref={publishDialogRef}
              size="l"
              label="새 버전 발행"
            >
              <form className="den-dialog-content" onSubmit={handlePublishSubmit}>
                <div className="den-row-between">
                  <h2 className="den-dialog-title">새 버전 발행 ({item.title})</h2>
                  <Button
                    type="button"
                    variant="plain"
                    size="xs"
                    aria-label="닫기"
                    onClick={() => publishDialogRef.current?.close()}
                  >
                    <Icon name="close" size={16} />
                  </Button>
                </div>
                {publishError ? (
                  <Callout color="danger" size="s" role="alert">
                    <p>{publishError}</p>
                  </Callout>
                ) : null}
                <FieldGroup>
                  <div className="den-form-grid-2">
                    <Field label="새 버전 번호" description={`현재 버전: v${item.version}`} required>
                      <TextField
                        variant="filled"
                        value={nextVersion}
                        onChange={(e) => setNextVersion(e.target.value)}
                        placeholder="예: 0.2.0"
                        required
                      />
                    </Field>
                    <Field label="실행 환경" required>
                      <Select
                        variant="filled"
                        value={draftRuntime}
                        onChange={(e) => setDraftRuntime(e.target.value as CatalogRuntime)}
                      >
                        <option value="workspace">코딩 에이전트용</option>
                        <option value="assistant">AI 비서용</option>
                        <option value="universal">공통</option>
                      </Select>
                    </Field>
                  </div>
                  <Field
                    label="변경 요약 (Changelog)"
                    description="프로젝트 검진 시 업데이트 이유로 표시됩니다."
                    required
                  >
                    <TextField
                      variant="filled"
                      value={changelog}
                      onChange={(e) => setChangelog(e.target.value)}
                      placeholder="예: 계층별 한국어 주석 작성 기준 추가"
                      required
                    />
                  </Field>
                  {parsedType === "skill" ? (
                    <Field
                      label="하위 첨부 파일 교체 (선택)"
                      description={`새 폴더를 선택하지 않으면 기존 첨부 파일 ${item.files.length}건이 유지됩니다.`}
                    >
                      <SkillFolderPicker
                        files={draftFiles}
                        onChange={setDraftFiles}
                        onSkillMdDetected={(content) => setDraftBody(content)}
                        hint="폴더를 통째로 올리면 SKILL.md 본문과 하위 파일 전체가 새 버전 스냅샷으로 갱신됩니다."
                      />
                    </Field>
                  ) : null}
                  <Field label="본문 마크다운" required>
                    <Textarea
                      variant="filled"
                      rows={10}
                      resize="vertical"
                      value={draftBody}
                      onChange={(e) => setDraftBody(e.target.value)}
                      className="den-mono"
                    />
                  </Field>
                </FieldGroup>
                <div className="den-linear-footer">
                  <span />
                  <div className="den-row">
                    <Button
                      type="button"
                      variant="plain"
                      size="s"
                      onClick={() => publishDialogRef.current?.close()}
                    >
                      취소
                    </Button>
                    <Button
                      type="submit"
                      color="brand"
                      variant="accent"
                      size="s"
                      loading={publishMutation.isPending}
                    >
                      v{nextVersion || "?"} 발행
                    </Button>
                  </div>
                </div>
              </form>
            </ModalDialog>
          ) : null}

          {isAdmin ? (
            <ConfirmAlertDialog
              id="delete-catalog-dialog"
              open={deleteDialogOpen}
              title="카탈로그 항목을 삭제할까요?"
              description={
                <>
                  <strong>{item.title}</strong> (<code className="den-mono">{item.canonicalKey}</code>)
                  항목을 마켓스토어에서 삭제합니다.
                </>
              }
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
