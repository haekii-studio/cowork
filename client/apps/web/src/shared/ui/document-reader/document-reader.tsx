import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  Badge,
  BottomSheet,
  Button,
  Callout,
  SegmentedControl,
  Spinner,
} from "@haekii-studio/ui-react";
import { ChatMarkdown } from "@/shared/ui/markdown/chat-markdown";
import { Icon } from "@/shared/ui/icon";
const FellowRichDocument = lazy(() =>
  import("@/shared/ui/rich-editor/fellow-rich-document").then((m) => ({
    default: m.FellowRichDocument,
  })),
);
import {
  extractMarkdownHeadings,
  resolveRelativeDocPath,
  stripYamlFrontmatter,
} from "./skill-graph";

export interface DocumentReaderFileEntry {
  readonly path: string;
  readonly label: string;
  readonly role: "entry" | "reference" | "script" | "asset";
  readonly meta?: string;
  readonly isBinary?: boolean;
}

export interface DocumentReaderRelatedLink {
  readonly path: string;
  readonly label: string;
  readonly hint?: string;
}

export interface DocumentReaderProps {
  /** 문서 묶음 이름(예: 스킬 슬러그 또는 엔티티 키) */
  readonly collectionTitle: string;
  /** 현재 선택된 문서 경로(예: SKILL.md, references/composition.md) */
  readonly activePath: string;
  /** 현재 문서 역할 배지 문구 */
  readonly activeRoleLabel?: string;
  /** 현재 문서 본문(마크다운 · 코드 · HTML) */
  readonly content: string;
  /** 본문 형식 */
  readonly contentFormat: "markdown" | "html" | "code" | "binary";
  /** 로딩 중 여부 */
  readonly loading?: boolean;
  /** 바이너리 파일 정보(이미지 미리보기·다운로드) */
  readonly binaryMeta?: {
    readonly mimeType: string;
    readonly sizeBytes: number;
    readonly downloadUrl: string;
  } | null;
  /** 다운로드 URL (텍스트/바이너리 공용 선택) */
  readonly downloadUrl?: string | null;
  /** 다중 파일 목록 (2개 이상이면 좌측 파일 트리 자동 표시) */
  readonly files?: readonly DocumentReaderFileEntry[];
  readonly onSelectFile?: (path: string) => void;
  /** 현재 문서에서 연결된 다른 문서 링크 */
  readonly relatedFiles?: readonly DocumentReaderRelatedLink[];
  /** 연결된 온톨로지 엔티티 키 */
  readonly ontologyRefs?: ReadonlyArray<{ targetEntityKey: string; refField: string }>;
  /** 상단 바 좌측/우측 추가 액션 (예: '관계 맵' 전환 버튼) */
  readonly extraToolbarActions?: ReactNode;
  /** 우측 인스펙터 하단 고정 액션 (예: 내 봇에 장착, 설치 복사) */
  readonly inspectorFooter?: ReactNode;
  /** 우측 인스펙터 상단 추가 요약 슬롯 */
  readonly inspectorMeta?: ReactNode;
}

interface FolderGroup {
  readonly folder: string;
  readonly items: DocumentReaderFileEntry[];
}

function groupFilesByFolder(files: readonly DocumentReaderFileEntry[]): {
  rootItems: DocumentReaderFileEntry[];
  folders: FolderGroup[];
} {
  const rootItems: DocumentReaderFileEntry[] = [];
  const folderMap = new Map<string, DocumentReaderFileEntry[]>();

  for (const file of files) {
    if (!file.path.includes("/")) {
      rootItems.push(file);
    } else {
      const folder = file.path.split("/").slice(0, -1).join("/");
      const list = folderMap.get(folder) ?? [];
      list.push(file);
      folderMap.set(folder, list);
    }
  }

  const folders = [...folderMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([folder, items]) => ({ folder, items }));

  return { rootItems, folders };
}

function extractHtmlHeadings(html: string, prefix: string): Array<{ id: string; level: 1 | 2 | 3 | 4; text: string }> {
  if (typeof DOMParser === "undefined" || !html.trim()) return [];
  try {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const nodes = doc.querySelectorAll("h1, h2, h3, h4");
    const items: Array<{ id: string; level: 1 | 2 | 3 | 4; text: string }> = [];
    nodes.forEach((el, idx) => {
      const text = (el.textContent ?? "").trim();
      if (!text) return;
      const lvl = Number(el.tagName.slice(1)) as 1 | 2 | 3 | 4;
      items.push({ id: `${prefix}-h-${idx}`, level: lvl, text });
    });
    return items;
  } catch {
    return [];
  }
}

/**
 * Fellow 공용 집중 문서 리더.
 * - 다중 파일 스킬은 좌측 파일 트리 + 중앙 68~72ch 집중 본문 + 우측 접이식 목차·인스펙터로 표시합니다.
 * - 단일 문서(가이드·온톨로지)는 좌측 트리 없이 중앙 본문 + 우측 목차로 집중도를 높입니다.
 * - 상단 '집중 읽기' 버튼으로 양쪽 패널을 한 번에 접고 넓게 볼 수 있습니다.
 */
export function DocumentReader({
  collectionTitle,
  activePath,
  activeRoleLabel,
  content,
  contentFormat,
  loading = false,
  binaryMeta,
  downloadUrl,
  files = [],
  onSelectFile,
  relatedFiles = [],
  ontologyRefs = [],
  extraToolbarActions,
  inspectorFooter,
  inspectorMeta,
}: DocumentReaderProps) {
  const [viewMode, setViewMode] = useState<"rendered" | "raw">("rendered");
  const [focusMode, setFocusMode] = useState(false);
  const [showInspector, setShowInspector] = useState(true);
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(() => new Set());
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const mobileSheetRef = useRef<HTMLDialogElement>(null);
  const proseRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = mobileSheetRef.current;
    if (!dialog) return;
    if (mobileSheetOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [mobileSheetOpen]);

  const hasFileTree = files.length > 1;
  const headingPrefix = useMemo(
    () => `doc-${activePath.replace(/[^a-zA-Z0-9_-]/g, "-")}`,
    [activePath],
  );

  const parsedFrontmatter = useMemo(
    () => (contentFormat === "markdown" ? stripYamlFrontmatter(content).frontmatter : {}),
    [content, contentFormat],
  );

  const headings = useMemo(() => {
    if (contentFormat === "markdown" && viewMode === "rendered") {
      return extractMarkdownHeadings(content, headingPrefix);
    }
    if (contentFormat === "html") {
      return extractHtmlHeadings(content, headingPrefix);
    }
    return [];
  }, [content, contentFormat, headingPrefix, viewMode]);

  const { rootItems, folders } = useMemo(() => groupFilesByFolder(files), [files]);

  const fileLookup = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of files) {
      map.set(f.path.toLowerCase(), f.path);
    }
    return map;
  }, [files]);

  // HTML 문서에도 목차 점프가 동작하도록 렌더 후 헤딩 ID 부여
  useEffect(() => {
    if (contentFormat !== "html" || !proseRef.current) return;
    const nodes = proseRef.current.querySelectorAll("h1, h2, h3, h4");
    nodes.forEach((el, idx) => {
      if (!el.id) {
        el.id = `${headingPrefix}-h-${idx}`;
      }
    });
  }, [content, contentFormat, headingPrefix]);

  const handleToggleFolder = (folder: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folder)) next.delete(folder);
      else next.add(folder);
      return next;
    });
  };

  const handleScrollToHeading = (id: string) => {
    setActiveHeadingId(id);
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    setMobileSheetOpen(false);
  };

  const handleRelativeLink = (href: string) => {
    if (!onSelectFile) return;
    const resolved = resolveRelativeDocPath(activePath, href);
    if (!resolved) return;
    const matched = fileLookup.get(resolved.toLowerCase());
    if (matched) {
      onSelectFile(matched);
      proseRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleSelectFileAndCloseSheet = (path: string) => {
    onSelectFile?.(path);
    setMobileSheetOpen(false);
  };

  const hasInspectorContent = Boolean(
    headings.length > 0 ||
      relatedFiles.length > 0 ||
      ontologyRefs.length > 0 ||
      inspectorMeta ||
      inspectorFooter,
  );

  const showLeftRail = hasFileTree && !focusMode;
  const showRightRail = hasInspectorContent && showInspector && !focusMode;

  const renderFileTree = () => (
    <nav className="fellow-reader-tree" aria-label="문서 파일 탐색">
      <div className="fellow-reader-rail-head">
        <span>파일 ({files.length})</span>
      </div>
      <div className="fellow-reader-tree-list">
        {rootItems.map((file) => (
          <button
            key={file.path}
            type="button"
            className="fellow-reader-tree-item"
            data-active={file.path === activePath ? "" : undefined}
            onClick={() => handleSelectFileAndCloseSheet(file.path)}
          >
            <span className="fellow-reader-role-dot" data-role={file.role} aria-hidden="true" />
            <span className="fellow-reader-tree-label">{file.label}</span>
            {file.meta ? <span className="fellow-reader-tree-meta">{file.meta}</span> : null}
          </button>
        ))}

        {folders.map((group) => {
          const collapsed = collapsedFolders.has(group.folder);
          return (
            <div key={group.folder} className="fellow-reader-folder-group">
              <button
                type="button"
                className="fellow-reader-folder-toggle"
                aria-expanded={!collapsed}
                onClick={() => handleToggleFolder(group.folder)}
              >
                <Icon name={collapsed ? "chevron-right" : "chevron-down"} size={12} />
                <Icon name="folder" variant="duotone" size={13} />
                <span>{group.folder}/</span>
              </button>
              {!collapsed ? (
                <div className="fellow-reader-folder-children">
                  {group.items.map((file) => (
                    <button
                      key={file.path}
                      type="button"
                      className="fellow-reader-tree-item fellow-reader-tree-item-nested"
                      data-active={file.path === activePath ? "" : undefined}
                      onClick={() => handleSelectFileAndCloseSheet(file.path)}
                    >
                      <span
                        className="fellow-reader-role-dot"
                        data-role={file.role}
                        aria-hidden="true"
                      />
                      <span className="fellow-reader-tree-label">{file.label}</span>
                      {file.meta ? (
                        <span className="fellow-reader-tree-meta">{file.meta}</span>
                      ) : null}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </nav>
  );

  const renderInspectorBody = () => (
    <div className="fellow-reader-inspector-body">
      {inspectorMeta}

      {headings.length > 0 ? (
        <section className="fellow-reader-insp-section" aria-label="문서 목차">
          <div className="fellow-reader-rail-head">
            <span>이 문서의 목차</span>
          </div>
          <ul className="fellow-reader-toc">
            {headings.map((h) => (
              <li key={h.id} data-level={h.level}>
                <button
                  type="button"
                  className="fellow-reader-toc-link"
                  data-active={activeHeadingId === h.id ? "" : undefined}
                  onClick={() => handleScrollToHeading(h.id)}
                >
                  {h.text}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {relatedFiles.length > 0 ? (
        <section className="fellow-reader-insp-section" aria-label="연결된 문서">
          <div className="fellow-reader-rail-head">
            <span>연결된 지침 ({relatedFiles.length})</span>
          </div>
          <div className="fellow-reader-rel-list">
            {relatedFiles.map((rel) => (
              <button
                key={rel.path}
                type="button"
                className="fellow-reader-rel-item"
                onClick={() => handleSelectFileAndCloseSheet(rel.path)}
              >
                <span className="fellow-reader-rel-name fellow-mono">{rel.label}</span>
                {rel.hint ? <span className="fellow-reader-rel-hint">{rel.hint}</span> : null}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {ontologyRefs.length > 0 ? (
        <section className="fellow-reader-insp-section" aria-label="연결된 온톨로지">
          <div className="fellow-reader-rail-head">
            <span>연결된 온톨로지 ({ontologyRefs.length})</span>
          </div>
          <div className="fellow-reader-rel-list">
            {ontologyRefs.map((ref) => (
              <Link
                key={`${ref.targetEntityKey}-${ref.refField}`}
                to="/ontology/$entityKey"
                params={{ entityKey: ref.targetEntityKey }}
                className="fellow-reader-rel-item"
                onClick={() => setMobileSheetOpen(false)}
              >
                <span className="fellow-reader-rel-name fellow-mono">{ref.targetEntityKey}</span>
                <span className="fellow-reader-rel-hint">{ref.refField}</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {inspectorFooter ? <div className="fellow-reader-insp-footer">{inspectorFooter}</div> : null}
    </div>
  );

  return (
    <div
      className="fellow-reader-shell"
      data-focus={focusMode ? "" : undefined}
      data-left={showLeftRail ? "" : undefined}
      data-right={showRightRail ? "" : undefined}
    >
      {/* 상단 얇은 리더 컨트롤 바 */}
      <div className="fellow-reader-topbar">
        <div className="fellow-reader-crumb">
          <span className="fellow-reader-crumb-root">{collectionTitle}</span>
          <span className="fellow-reader-crumb-sep" aria-hidden="true">
            /
          </span>
          <span className="fellow-reader-crumb-path fellow-mono">{activePath}</span>
          {activeRoleLabel ? (
            <Badge variant="filled" color="neutral" size="xs">
              {activeRoleLabel}
            </Badge>
          ) : null}
        </div>

        <div className="fellow-reader-controls">
          {contentFormat === "markdown" ? (
            <SegmentedControl
              label="문서 보기 형식"
              size="xs"
              fit="content"
              value={viewMode}
              onValueChange={(next) => setViewMode(next as "rendered" | "raw")}
              options={[
                { value: "rendered", label: "읽기" },
                { value: "raw", label: "원문" },
              ]}
            />
          ) : null}

          {downloadUrl ? (
            <Button
              href={downloadUrl}
              linkProps={{ download: true }}
              variant="plain"
              size="xs"
              start={<Icon name="download" size={14} />}
            >
              다운로드
            </Button>
          ) : null}

          {extraToolbarActions}

          {hasFileTree || hasInspectorContent ? (
            <button
              type="button"
              className="fellow-reader-mobile-drawer-btn"
              onClick={() => setMobileSheetOpen(true)}
            >
              <Icon name="sidebar" size={14} />
              <span>
                {hasFileTree ? `파일 ${files.length}` : "목차"}
                {hasFileTree && headings.length > 0 ? " · 목차" : ""}
              </span>
            </button>
          ) : null}

          {hasInspectorContent ? (
            <Button
              type="button"
              variant={showInspector && !focusMode ? "filled" : "plain"}
              size="xs"
              className="fellow-reader-desktop-only"
              start={<Icon name="sidebar" size={14} />}
              onClick={() => {
                if (focusMode) {
                  setFocusMode(false);
                  setShowInspector(true);
                } else {
                  setShowInspector((prev) => !prev);
                }
              }}
            >
              인스펙터
            </Button>
          ) : null}

          <Button
            type="button"
            variant={focusMode ? "filled" : "plain"}
            color={focusMode ? "brand" : "neutral"}
            size="xs"
            className="fellow-reader-desktop-only"
            start={<Icon name={focusMode ? "close" : "maximize"} size={14} />}
            onClick={() => setFocusMode((prev) => !prev)}
          >
            {focusMode ? "탐색 열기" : "집중 읽기"}
          </Button>
        </div>
      </div>

      {/* 본문 3열(파일 트리 · 집중 읽기 캔버스 · 인스펙터) */}
      <div className="fellow-reader-body">
        {showLeftRail ? <aside className="fellow-reader-left">{renderFileTree()}</aside> : null}

        <article className="fellow-reader-canvas" ref={proseRef}>
          <div className="fellow-reader-prose">
            {loading ? (
              <div className="fellow-reader-loading">
                <Spinner size="s" label="문서를 불러오는 중" />
              </div>
            ) : contentFormat === "binary" && binaryMeta ? (
              binaryMeta.mimeType.startsWith("image/") &&
              binaryMeta.mimeType !== "image/svg+xml" ? (
                <div className="fellow-reader-binary-image">
                  <img src={binaryMeta.downloadUrl} alt={activePath} />
                </div>
              ) : (
                <Callout color="neutral" size="s">
                  <p>
                    바이너리 파일({binaryMeta.mimeType} ·{" "}
                    {binaryMeta.sizeBytes.toLocaleString()} bytes)입니다. 상단 다운로드 버튼으로
                    내려받으세요.
                  </p>
                </Callout>
              )
            ) : !content.trim() ? (
              <p className="fellow-muted">표시할 문서 본문이 없습니다.</p>
            ) : contentFormat === "html" ? (
              <div className="fellow-reader-rich">
                <Suspense
                  fallback={
                    <div className="fellow-reader-loading">
                      <Spinner size="s" label="문서 렌더링 중" />
                    </div>
                  }
                >
                  <FellowRichDocument value={content} editable={false} />
                </Suspense>
              </div>
            ) : contentFormat === "code" || viewMode === "raw" ? (
              <pre className="fellow-code fellow-reader-raw-code">{content}</pre>
            ) : (
              <>
                {Object.keys(parsedFrontmatter).length > 0 ? (
                  <div className="fellow-reader-fm-strip" aria-label="문서 메타 정보">
                    {parsedFrontmatter.tier ? (
                      <Badge variant="outlined" size="xs">
                        tier: {parsedFrontmatter.tier}
                      </Badge>
                    ) : null}
                    {parsedFrontmatter.audience ? (
                      <Badge variant="outlined" size="xs">
                        audience: {parsedFrontmatter.audience}
                      </Badge>
                    ) : null}
                    {parsedFrontmatter.autonomy ? (
                      <Badge variant="outlined" size="xs">
                        autonomy: {parsedFrontmatter.autonomy}
                      </Badge>
                    ) : null}
                  </div>
                ) : null}
                <div className="fellow-doc-markdown fellow-reader-markdown">
                  <ChatMarkdown
                    content={content}
                    headingIdPrefix={headingPrefix}
                    stripFrontmatter
                    onRelativeLinkClick={onSelectFile ? handleRelativeLink : undefined}
                  />
                </div>
              </>
            )}
          </div>
        </article>

        {showRightRail ? <aside className="fellow-reader-right">{renderInspectorBody()}</aside> : null}
      </div>

      {/* 모바일 탐색 바텀 시트 (파일 트리 + 목차 + 연결 정보) */}
      <BottomSheet
        id={`reader-sheet-${headingPrefix}`}
        ref={mobileSheetRef}
        label="문서 탐색 및 목차"
        onClose={() => setMobileSheetOpen(false)}
      >
        <div className="fellow-reader-mobile-sheet">
          <div className="fellow-reader-mobile-sheet-head">
            <strong>문서 탐색 · 목차</strong>
            <Button
              type="button"
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => setMobileSheetOpen(false)}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>
          {hasFileTree ? renderFileTree() : null}
          {hasInspectorContent ? renderInspectorBody() : null}
        </div>
      </BottomSheet>
    </div>
  );
}
