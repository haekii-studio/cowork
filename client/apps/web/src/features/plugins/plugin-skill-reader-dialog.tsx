import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Badge,
  BottomSheet,
  Button,
  Callout,
  ModalDialog,
  SegmentedControl,
  Select,
  Spinner,
  useToast,
} from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import type { CatalogItemType, CatalogSkillFileSummary } from "@/shared/api/types";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import {
  extractMarkdownHeadings,
  resolveRelativeDocPath,
  stripYamlFrontmatter,
} from "@/shared/ui/document-reader/skill-graph";
import { Icon } from "@/shared/ui/icon";
import { ChatMarkdown } from "@/shared/ui/markdown/chat-markdown";

export interface PluginSkillReaderDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly pluginSlug: string;
  readonly pluginTitle: string;
  readonly itemType: CatalogItemType;
  readonly skillSlug?: string;
  readonly entryPath: string;
  readonly entryContent: string;
  readonly files: readonly CatalogSkillFileSummary[];
  readonly activePath: string;
  readonly onSelectPath: (path: string) => void;
  readonly onCopyInstallPrompt?: () => void;
}

interface FileTreeEntry {
  readonly path: string;
  readonly label: string;
  readonly folder: string;
  readonly meta: string;
  readonly role: "entry" | "reference" | "script" | "asset";
  readonly isBinary: boolean;
}

function classifySkillFileRole(
  relPath: string,
  isBinary: boolean,
  executable?: boolean,
): FileTreeEntry["role"] {
  const lower = relPath.toLowerCase();
  if (lower === "skill.md" || !relPath.includes("/")) {
    if (lower.endsWith("skill.md")) return "entry";
  }
  if (
    executable ||
    lower.startsWith("scripts/") ||
    /\.(sh|bash|zsh|ps1|mjs|cjs|js|ts|py)$/.test(lower)
  ) {
    return "script";
  }
  if (!isBinary && /\.(md|mdx|txt)$/.test(lower)) return "reference";
  return "asset";
}

function roleLabelForSkillFile(relPath: string, isGuide: boolean): string {
  if (isGuide) return "상시 규칙";
  const lower = relPath.toLowerCase();
  if (lower === "skill.md") return "진입점 문서";
  if (lower.startsWith("references/")) return "참조 지침";
  if (lower.startsWith("playbooks/")) return "플레이북";
  if (lower.startsWith("glossary/")) return "용어집";
  if (lower.startsWith("scripts/")) return "스크립트";
  if (lower.startsWith("templates/")) return "템플릿";
  if (lower.endsWith(".md")) return "문서";
  return "포함 파일";
}

/**
 * 플러그인 스킬 · 가이드 문서를 전체 뷰포트 네이티브 `<dialog>` 위에 띄워 읽는 컴포넌트입니다.
 * 데스크톱(≥ 768px)은 `ModalDialog size="xl"`, 모바일(≤ 767px)은 `BottomSheet`를 사용해
 * 백드롭이 뷰포트 전체를 덮도록 보장합니다.
 */
export function PluginSkillReaderDialog({
  open,
  onClose,
  pluginSlug,
  pluginTitle,
  itemType,
  skillSlug,
  entryPath,
  entryContent,
  files,
  activePath,
  onSelectPath,
  onCopyInstallPrompt,
}: PluginSkillReaderDialogProps) {
  const reactId = useId();
  const isMobile = useIsMobile();
  const toast = useToast();
  const modalRef = useRef<HTMLDialogElement>(null);
  const sheetRef = useRef<HTMLDialogElement>(null);
  const proseScrollRef = useRef<HTMLDivElement>(null);
  const [viewMode, setViewMode] = useState<"rendered" | "raw">("rendered");

  const isGuide = itemType === "guide";
  const resolvedPath =
    isGuide || activePath === entryPath || files.some((f) => f.relPath === activePath)
      ? activePath
      : entryPath;
  const isSubFile = !isGuide && resolvedPath !== entryPath;

  const fileQuery = useQuery({
    queryKey: skillSlug
      ? coworkQueryKeys.pluginSkillEntryFile(pluginSlug, skillSlug, resolvedPath, itemType)
      : coworkQueryKeys.pluginSkillFile(pluginSlug, resolvedPath, itemType),
    queryFn: () =>
      skillSlug
        ? coworkApi.plugins.getPluginSkillFile(pluginSlug, skillSlug, resolvedPath, itemType)
        : coworkApi.plugins.getSkillFile(pluginSlug, resolvedPath, itemType),
    enabled: Boolean(open && isSubFile),
  });

  useEffect(() => {
    const dialog = isMobile ? sheetRef.current : modalRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, isMobile]);

  useEffect(() => {
    if (open && proseScrollRef.current) {
      proseScrollRef.current.scrollTop = 0;
    }
  }, [open, resolvedPath]);

  const fileEntries = useMemo<FileTreeEntry[]>(() => {
    const entryLines = entryContent.trim() ? entryContent.split("\n").length : 0;
    const entries: FileTreeEntry[] = [
      {
        path: entryPath,
        label: entryPath,
        folder: "",
        meta: entryLines > 0 ? `${entryLines}줄` : "본문",
        role: "entry",
        isBinary: false,
      },
    ];
    for (const f of files) {
      const folder = f.relPath.includes("/") ? f.relPath.split("/").slice(0, -1).join("/") : "";
      const label = f.relPath.split("/").pop() ?? f.relPath;
      entries.push({
        path: f.relPath,
        label,
        folder,
        meta: f.isBinary ? `${Math.max(1, Math.round(f.sizeBytes / 1024))}KB` : `${f.lineCount}줄`,
        role: classifySkillFileRole(f.relPath, f.isBinary, f.executable),
        isBinary: f.isBinary,
      });
    }
    return entries;
  }, [entryContent, entryPath, files]);

  const groupedFolders = useMemo(() => {
    const rootItems: FileTreeEntry[] = [];
    const folderMap = new Map<string, FileTreeEntry[]>();
    for (const entry of fileEntries) {
      if (!entry.folder) {
        rootItems.push(entry);
      } else {
        const list = folderMap.get(entry.folder) ?? [];
        list.push(entry);
        folderMap.set(entry.folder, list);
      }
    }
    return {
      rootItems,
      folders: [...folderMap.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([folder, items]) => ({ folder, items })),
    };
  }, [fileEntries]);

  const fileLookup = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of fileEntries) {
      map.set(entry.path.toLowerCase(), entry.path);
    }
    return map;
  }, [fileEntries]);

  const content = isSubFile ? (fileQuery.data?.content ?? "") : entryContent;
  const isBinary = Boolean(isSubFile && fileQuery.data?.isBinary);
  const contentFormat: "markdown" | "code" | "binary" = isBinary
    ? "binary"
    : !isSubFile || /\.(md|mdx)$/i.test(resolvedPath)
      ? "markdown"
      : "code";

  const headingPrefix = useMemo(
    () => `skill-dlg-${resolvedPath.replace(/[^a-zA-Z0-9_-]/g, "-")}`,
    [resolvedPath],
  );

  const frontmatter = useMemo(
    () => (contentFormat === "markdown" ? stripYamlFrontmatter(content).frontmatter : {}),
    [content, contentFormat],
  );

  const headings = useMemo(
    () =>
      contentFormat === "markdown" && viewMode === "rendered"
        ? extractMarkdownHeadings(content, headingPrefix)
        : [],
    [content, contentFormat, headingPrefix, viewMode],
  );

  const rawDownloadUrl = isSubFile
    ? fileQuery.data?.downloadUrl ||
      (skillSlug
        ? coworkApi.plugins.getPluginSkillFileRawUrl(pluginSlug, skillSlug, resolvedPath, itemType)
        : coworkApi.plugins.getSkillFileRawUrl(pluginSlug, resolvedPath, itemType))
    : null;

  const handleCopyContent = async () => {
    if (!content.trim()) return;
    try {
      await navigator.clipboard.writeText(content);
      toast.show({ title: `${resolvedPath} 내용을 복사했어요.`, color: "success" });
    } catch {
      toast.show({ title: "복사에 실패했어요.", color: "warning" });
    }
  };

  const handleRelativeLink = (href: string) => {
    const resolved = resolveRelativeDocPath(resolvedPath, href);
    if (!resolved) return;
    const matched = fileLookup.get(resolved.toLowerCase());
    if (matched) {
      onSelectPath(matched);
    }
  };

  const scrollToHeading = (id: string) => {
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const renderMarkdownBody = () => {
    if (isSubFile && fileQuery.isLoading) {
      return (
        <div className="py-16 flex items-center justify-center">
          <Spinner size="s" label="파일을 불러오는 중" />
        </div>
      );
    }
    if (isSubFile && fileQuery.isError) {
      return (
        <Callout color="danger" size="s">
          <div className="flex items-center justify-between gap-3">
            <span>파일 내용을 불러오지 못했어요.</span>
            <Button variant="outlined" size="xs" onClick={() => void fileQuery.refetch()}>
              다시 시도
            </Button>
          </div>
        </Callout>
      );
    }
    if (contentFormat === "binary" && fileQuery.data) {
      const mime = fileQuery.data.mimeType;
      const previewUrl =
        fileQuery.data.downloadUrl ||
        (skillSlug
          ? coworkApi.plugins.getPluginSkillFileRawUrl(
              pluginSlug,
              skillSlug,
              resolvedPath,
              itemType,
            )
          : coworkApi.plugins.getSkillFileRawUrl(pluginSlug, resolvedPath, itemType));
      if (mime.startsWith("image/") && mime !== "image/svg+xml") {
        return (
          <div className="flex flex-col items-center gap-3 py-4">
            <img
              src={previewUrl}
              alt={resolvedPath}
              className="max-w-full rounded-[12px] border border-surface"
            />
          </div>
        );
      }
      return (
        <Callout color="neutral" size="s">
          <p className="m-0">
            바이너리 파일({mime} · {fileQuery.data.sizeBytes.toLocaleString()} bytes)이에요.
            다운로드해서 확인해 주세요.
          </p>
        </Callout>
      );
    }
    if (!content.trim()) {
      return (
        <p className="text-[13.5px] text-quiet m-0 py-8">표시할 문서 본문이 아직 없어요.</p>
      );
    }
    if (contentFormat === "code" || viewMode === "raw") {
      return <pre className="cowork-code cowork-reader-raw-code">{content}</pre>;
    }
    return (
      <div className="flex flex-col gap-4">
        {Object.keys(frontmatter).length > 0 ? (
          <div className="flex flex-wrap gap-1.5" aria-label="문서 메타 정보">
            {frontmatter.name ? (
              <Badge variant="filled" color="neutral" size="xs">
                {frontmatter.name}
              </Badge>
            ) : null}
            {frontmatter.tier ? (
              <Badge variant="outlined" color="neutral" size="xs">
                tier: {frontmatter.tier}
              </Badge>
            ) : null}
            {frontmatter.audience ? (
              <Badge variant="outlined" color="neutral" size="xs">
                audience: {frontmatter.audience}
              </Badge>
            ) : null}
            {frontmatter.autonomy ? (
              <Badge variant="outlined" color="neutral" size="xs">
                autonomy: {frontmatter.autonomy}
              </Badge>
            ) : null}
          </div>
        ) : null}
        <div className="cowork-doc-markdown cowork-reader-markdown">
          <ChatMarkdown
            content={content}
            headingIdPrefix={headingPrefix}
            stripFrontmatter
            onRelativeLinkClick={handleRelativeLink}
          />
        </div>
      </div>
    );
  };

  const renderDesktopFileButton = (entry: FileTreeEntry, nested = false) => {
    const active = entry.path === resolvedPath;
    return (
      <button
        key={entry.path}
        type="button"
        onClick={() => onSelectPath(entry.path)}
        className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-field text-left text-[12.5px] transition-colors cursor-pointer ${
          nested ? "pl-5" : ""
        } ${
          active
            ? "bg-surface-selected text-normal font-medium"
            : "text-quiet hover:bg-surface-hover hover:text-normal"
        }`}
      >
        <Icon
          name={entry.role === "script" ? "code" : entry.role === "asset" ? "folder" : "document"}
          variant={active ? "duotone" : "linear"}
          size={14}
          className="shrink-0"
        />
        <span className="truncate flex-1 font-mono text-[12px]">{entry.label}</span>
        <span className="text-[11px] text-quiet tabular-nums shrink-0">{entry.meta}</span>
      </button>
    );
  };

  const dialogLabel = `${pluginTitle} — ${resolvedPath}`;

  if (isMobile) {
    return (
      <BottomSheet
        id={`plugin-skill-sheet-${reactId}`}
        ref={sheetRef}
        label={dialogLabel}
        onClose={onClose}
        style={{ height: "86dvh", maxHeight: "86dvh" }}
      >
        <div className="hkui-bottom-sheet-body !p-0 !gap-0 !overflow-hidden flex flex-col">
          {/* 모바일 상단 헤더 */}
          <div className="px-4 pt-1 pb-3 border-b border-surface flex items-start justify-between gap-3 shrink-0">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <h2 className="text-[15px] font-semibold text-normal truncate m-0">
                  {pluginTitle}
                </h2>
                <Badge color="neutral" variant="filled" size="xs">
                  {roleLabelForSkillFile(resolvedPath, isGuide)}
                </Badge>
              </div>
              <p className="text-[12px] font-mono text-quiet truncate m-0 mt-0.5">
                {resolvedPath}
              </p>
            </div>
            <Button
              variant="filled"
              size="xs"
              aria-label="닫기"
              className="!w-8 !h-8 !p-0 shrink-0"
              onClick={onClose}
            >
              <Icon name="close" size={15} />
            </Button>
          </div>

          {/* 모바일 파일 전환 + 보기 형식 바 */}
          <div className="px-4 py-2.5 border-b border-surface flex items-center gap-2 shrink-0 bg-surface-lowered/60">
            {fileEntries.length > 1 ? (
              <div className="flex-1 min-w-0">
                <Select
                  variant="outlined"
                  size="s"
                  aria-label="스킬 파일 선택"
                  value={resolvedPath}
                  onChange={(e) => onSelectPath(e.target.value)}
                >
                  {fileEntries.map((entry) => (
                    <option key={entry.path} value={entry.path}>
                      {entry.path} ({entry.meta})
                    </option>
                  ))}
                </Select>
              </div>
            ) : (
              <span className="flex-1 text-[12px] font-mono text-quiet truncate">
                {entryPath}
              </span>
            )}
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
          </div>

          {/* 본문 스크롤 */}
          <div
            ref={proseScrollRef}
            className="flex-1 min-h-0 overflow-y-auto px-4 py-4 overscroll-contain"
          >
            {renderMarkdownBody()}
          </div>

          {/* 모바일 하단 액션 */}
          <div className="px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] border-t border-surface flex items-center justify-end gap-2 shrink-0 bg-surface">
            {rawDownloadUrl ? (
              <Button
                variant="outlined"
                size="s"
                render={<a href={rawDownloadUrl} download />}
                start={<Icon name="download" size={14} />}
              >
                다운로드
              </Button>
            ) : null}
            {!isBinary && content.trim() ? (
              <Button
                variant="filled"
                size="s"
                start={<Icon name="copy" size={14} />}
                onClick={() => void handleCopyContent()}
              >
                복사
              </Button>
            ) : null}
          </div>
        </div>
      </BottomSheet>
    );
  }

  return (
    <ModalDialog
      id={`plugin-skill-modal-${reactId}`}
      ref={modalRef}
      size="xl"
      label={dialogLabel}
      onClose={onClose}
      className="!p-0 !overflow-hidden"
    >
      <div className="flex flex-col h-[min(86dvh,840px)] max-h-[calc(100dvh-2rem)] bg-surface text-normal">
        {/* 모달 헤더 */}
        <header className="h-14 px-5 border-b border-surface flex items-center justify-between gap-4 shrink-0 bg-surface">
          <div className="flex items-center gap-2 min-w-0">
            <Icon name="document" variant="duotone" size={18} className="text-normal shrink-0" />
            <span className="text-[14px] font-semibold text-normal truncate">
              {pluginTitle}
            </span>
            <span className="text-quiet text-[13px]" aria-hidden="true">
              /
            </span>
            <span className="text-[13px] font-mono text-normal truncate">{resolvedPath}</span>
            <Badge color="neutral" variant="filled" size="xs" className="shrink-0">
              {roleLabelForSkillFile(resolvedPath, isGuide)}
            </Badge>
          </div>

          <div className="flex items-center gap-2 shrink-0">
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
            {!isBinary && content.trim() ? (
              <Button
                variant="plain"
                size="xs"
                start={<Icon name="copy" size={14} />}
                onClick={() => void handleCopyContent()}
              >
                복사
              </Button>
            ) : null}
            {rawDownloadUrl ? (
              <Button
                variant="plain"
                size="xs"
                render={<a href={rawDownloadUrl} download />}
                start={<Icon name="download" size={14} />}
              >
                다운로드
              </Button>
            ) : null}
            <Button
              variant="filled"
              size="xs"
              aria-label="문서 창 닫기"
              className="!w-8 !h-8 !p-0"
              onClick={onClose}
            >
              <Icon name="close" size={15} />
            </Button>
          </div>
        </header>

        {/* 모달 본문: 좌측 파일 트리 + 중앙 문서 읽기 + 우측 목차 */}
        <div className="flex flex-1 min-h-0">
          {fileEntries.length > 1 ? (
            <aside
              aria-label="스킬 파일 목록"
              className="w-[236px] shrink-0 border-r border-surface bg-surface-lowered/50 overflow-y-auto p-3 flex flex-col gap-3"
            >
              <div className="flex flex-col gap-1">
                <span className="px-2.5 text-[11px] font-semibold text-quiet uppercase tracking-wider">
                  파일 ({fileEntries.length})
                </span>
                {groupedFolders.rootItems.map((entry) => renderDesktopFileButton(entry))}
              </div>

              {groupedFolders.folders.map((group) => (
                <div key={group.folder} className="flex flex-col gap-1">
                  <div className="px-2.5 flex items-center gap-1.5 text-[11.5px] font-medium text-quiet">
                    <Icon name="folder" variant="duotone" size={13} />
                    <span className="font-mono truncate">{group.folder}/</span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {group.items.map((entry) => renderDesktopFileButton(entry, true))}
                  </div>
                </div>
              ))}

              {onCopyInstallPrompt ? (
                <div className="mt-auto pt-3 border-t border-surface">
                  <Button
                    variant="outlined"
                    size="s"
                    className="w-full"
                    start={<Icon name="copy" size={14} />}
                    onClick={onCopyInstallPrompt}
                  >
                    설치 안내 복사
                  </Button>
                </div>
              ) : null}
            </aside>
          ) : null}

          <div
            ref={proseScrollRef}
            className="flex-1 min-w-0 overflow-y-auto px-8 py-6 bg-surface"
          >
            <div className="max-w-[74ch] mx-auto">{renderMarkdownBody()}</div>
          </div>

          {headings.length > 1 ? (
            <aside
              aria-label="문서 목차"
              className="hidden lg:flex flex-col gap-2 w-[200px] shrink-0 border-l border-surface p-4 overflow-y-auto bg-surface"
            >
              <span className="text-[11px] font-semibold text-quiet">목차</span>
              <ul className="list-none m-0 p-0 flex flex-col gap-1">
                {headings.map((h) => (
                  <li key={h.id} style={{ paddingLeft: `${Math.max(0, h.level - 1) * 10}px` }}>
                    <button
                      type="button"
                      onClick={() => scrollToHeading(h.id)}
                      className="w-full text-left text-[12px] leading-[17px] text-quiet hover:text-normal py-0.5 truncate cursor-pointer"
                    >
                      {h.text}
                    </button>
                  </li>
                ))}
              </ul>
            </aside>
          ) : null}
        </div>
      </div>
    </ModalDialog>
  );
}
