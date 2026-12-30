import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  SegmentedControl,
  Select,
  Spinner,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import type {
  CatalogItemType,
  CatalogSkillFileSummary,
  PluginSkillSummary,
} from "@/shared/api/types";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import {
  resolveRelativeDocPath,
  stripYamlFrontmatter,
} from "@/shared/ui/document-reader/skill-graph";
import { Icon } from "@/shared/ui/icon";
import { ChatMarkdown } from "@/shared/ui/markdown/chat-markdown";
import { PluginSkillReaderDialog } from "./plugin-skill-reader-dialog";

const SKILL_ENTRY_PATH = "SKILL.md";

export interface PluginSkillsExplorerProps {
  readonly pluginSlug: string;
  readonly pluginTitle: string;
  readonly itemType: CatalogItemType;
  readonly skills: readonly PluginSkillSummary[];
  readonly fallbackContentBody?: string | null;
  readonly fallbackFiles?: readonly CatalogSkillFileSummary[];
  readonly onCopyInstallPrompt?: () => void;
}

function formatTokenShort(tokens: number): string {
  if (tokens >= 1000) {
    const k = tokens / 1000;
    return `~${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `~${Math.max(0, Math.round(tokens))}`;
}

function groupFilesByFolder<T extends { relPath: string }>(items: readonly T[]) {
  const root: T[] = [];
  const folderMap = new Map<string, T[]>();
  for (const item of items) {
    if (!item.relPath.includes("/")) {
      root.push(item);
    } else {
      const folder = item.relPath.split("/").slice(0, -1).join("/");
      const bucket = folderMap.get(folder) ?? [];
      bucket.push(item);
      folderMap.set(folder, bucket);
    }
  }
  return {
    root,
    folders: [...folderMap.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([folder, files]) => ({ folder, files })),
  };
}

/**
 * 단일 패키지 플러그인(ADR-0017)의 소속 스킬 폴더(0..N개)와 하위 파일을
 * 다른 `/plugins/$slug` 페이지로 이탈하지 않고 같은 탭 안에서 열람하는 탐색기입니다.
 */
export function PluginSkillsExplorer({
  pluginSlug,
  pluginTitle,
  itemType,
  skills,
  fallbackContentBody,
  fallbackFiles = [],
  onCopyInstallPrompt,
}: PluginSkillsExplorerProps) {
  const isMobile = useIsMobile();
  const toast = useToast();

  const [skillSearch, setSkillSearch] = useState("");
  const [selectedSkillSlug, setSelectedSkillSlug] = useState<string>(skills[0]?.slug ?? "");
  const [activeFilePath, setActiveFilePath] = useState<string>(SKILL_ENTRY_PATH);
  const [viewMode, setViewMode] = useState<"rendered" | "raw">("rendered");
  const [readerOpen, setReaderOpen] = useState(false);

  const hasPackageSkills = skills.length > 0;
  const isMultiSkill = skills.length > 1;

  const filteredSkills = useMemo(() => {
    const q = skillSearch.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter((s) =>
      `${s.slug} ${s.title} ${s.description}`.toLowerCase().includes(q),
    );
  }, [skillSearch, skills]);

  const activeSkillSummary = useMemo(() => {
    if (!hasPackageSkills) return null;
    return (
      skills.find((s) => s.slug === selectedSkillSlug) ??
      filteredSkills[0] ??
      skills[0] ??
      null
    );
  }, [filteredSkills, hasPackageSkills, selectedSkillSlug, skills]);

  const resolvedSkillSlug = activeSkillSummary?.slug ?? "";

  const skillDetailQuery = useQuery({
    queryKey: coworkQueryKeys.pluginSkillDetail(pluginSlug, resolvedSkillSlug, itemType),
    queryFn: () => coworkApi.plugins.getPluginSkillDetail(pluginSlug, resolvedSkillSlug, itemType),
    enabled: Boolean(hasPackageSkills && resolvedSkillSlug),
  });

  const entryContent = hasPackageSkills
    ? (skillDetailQuery.data?.contentBody ?? "")
    : (fallbackContentBody ?? "");
  const files: readonly CatalogSkillFileSummary[] = useMemo(
    () => (hasPackageSkills ? (skillDetailQuery.data?.files ?? []) : fallbackFiles),
    [fallbackFiles, hasPackageSkills, skillDetailQuery.data?.files],
  );
  const entryPath = !hasPackageSkills && itemType === "guide" ? `${pluginSlug}.md` : SKILL_ENTRY_PATH;
  const resolvedFilePath =
    activeFilePath === entryPath || files.some((f) => f.relPath === activeFilePath)
      ? activeFilePath
      : entryPath;
  const isSubFile = resolvedFilePath !== entryPath;

  const subFileQuery = useQuery({
    queryKey: hasPackageSkills
      ? coworkQueryKeys.pluginSkillEntryFile(
          pluginSlug,
          resolvedSkillSlug,
          resolvedFilePath,
          itemType,
        )
      : coworkQueryKeys.pluginSkillFile(pluginSlug, resolvedFilePath, itemType),
    queryFn: () =>
      hasPackageSkills
        ? coworkApi.plugins.getPluginSkillFile(
            pluginSlug,
            resolvedSkillSlug,
            resolvedFilePath,
            itemType,
          )
        : coworkApi.plugins.getSkillFile(pluginSlug, resolvedFilePath, itemType),
    enabled: Boolean(isSubFile && (!hasPackageSkills || resolvedSkillSlug)),
  });

  const groupedFiles = useMemo(() => groupFilesByFolder(files), [files]);
  const fileLookup = useMemo(() => {
    const map = new Map<string, string>();
    map.set(entryPath.toLowerCase(), entryPath);
    for (const f of files) {
      map.set(f.relPath.toLowerCase(), f.relPath);
    }
    return map;
  }, [entryPath, files]);

  const currentContent = isSubFile ? (subFileQuery.data?.content ?? "") : entryContent;
  const isBinary = Boolean(isSubFile && subFileQuery.data?.isBinary);
  const contentFormat: "markdown" | "code" | "binary" = isBinary
    ? "binary"
    : !isSubFile || /\.(md|mdx)$/i.test(resolvedFilePath)
      ? "markdown"
      : "code";
  const frontmatter = useMemo(
    () => (contentFormat === "markdown" ? stripYamlFrontmatter(currentContent).frontmatter : {}),
    [contentFormat, currentContent],
  );

  const rawDownloadUrl = isSubFile
    ? subFileQuery.data?.downloadUrl ||
      (hasPackageSkills
        ? coworkApi.plugins.getPluginSkillFileRawUrl(
            pluginSlug,
            resolvedSkillSlug,
            resolvedFilePath,
            itemType,
          )
        : coworkApi.plugins.getSkillFileRawUrl(pluginSlug, resolvedFilePath, itemType))
    : null;

  const selectSkill = (nextSlug: string) => {
    setSelectedSkillSlug(nextSlug);
    setActiveFilePath(SKILL_ENTRY_PATH);
    setViewMode("rendered");
  };

  const handleCopy = async () => {
    if (!currentContent.trim()) return;
    try {
      await navigator.clipboard.writeText(currentContent);
      toast.show({ title: `${resolvedFilePath} 내용을 복사했어요.`, color: "success" });
    } catch {
      toast.show({ title: "복사에 실패했어요.", color: "warning" });
    }
  };

  const handleRelativeLink = (href: string) => {
    const target = resolveRelativeDocPath(resolvedFilePath, href);
    if (!target) return;
    const matched = fileLookup.get(target.toLowerCase());
    if (matched) {
      setActiveFilePath(matched);
    }
  };

  if (!hasPackageSkills && !fallbackContentBody?.trim() && fallbackFiles.length === 0) {
    return (
      <CoworkEmptyState
        kind="empty"
        title="등록된 스킬 문서가 아직 없어요"
        description="빌더에서 SKILL.md 또는 참조 문서를 추가하면 이곳에 표시돼요."
      />
    );
  }

  const renderViewerBody = () => {
    if (hasPackageSkills && skillDetailQuery.isLoading) {
      return (
        <div className="py-12 flex justify-center">
          <Spinner size="s" label="스킬 문서 불러오는 중" />
        </div>
      );
    }
    if (hasPackageSkills && skillDetailQuery.isError) {
      return (
        <Callout color="danger" size="s">
          <div className="flex items-center justify-between gap-3">
            <span>스킬 문서를 불러오지 못했어요.</span>
            <Button variant="outlined" size="xs" onClick={() => void skillDetailQuery.refetch()}>
              다시 시도
            </Button>
          </div>
        </Callout>
      );
    }
    if (isSubFile && subFileQuery.isLoading) {
      return (
        <div className="py-12 flex justify-center">
          <Spinner size="s" label="하위 파일 불러오는 중" />
        </div>
      );
    }
    if (isSubFile && subFileQuery.isError) {
      return (
        <Callout color="danger" size="s">
          <div className="flex items-center justify-between gap-3">
            <span>파일 내용을 불러오지 못했어요.</span>
            <Button variant="outlined" size="xs" onClick={() => void subFileQuery.refetch()}>
              다시 시도
            </Button>
          </div>
        </Callout>
      );
    }
    if (contentFormat === "binary" && subFileQuery.data) {
      const mime = subFileQuery.data.mimeType;
      if (mime.startsWith("image/") && mime !== "image/svg+xml" && rawDownloadUrl) {
        return (
          <div className="py-4 flex justify-center">
            <img
              src={rawDownloadUrl}
              alt={resolvedFilePath}
              className="max-w-full rounded-[10px] border border-surface"
            />
          </div>
        );
      }
      return (
        <Callout color="neutral" size="s">
          <p className="m-0 text-[12.5px]">
            바이너리 파일({mime} · {subFileQuery.data.sizeBytes.toLocaleString("en-US")} bytes)이에요.
            다운로드해서 확인해 주세요.
          </p>
        </Callout>
      );
    }
    if (!currentContent.trim()) {
      return <p className="text-[13px] text-quiet py-6 m-0">작성된 본문이 아직 없어요.</p>;
    }
    if (contentFormat === "code" || viewMode === "raw") {
      return <pre className="cowork-code overflow-x-auto text-[12px] leading-[1.6]">{currentContent}</pre>;
    }
    return (
      <div className="flex flex-col gap-3 min-w-0">
        {Object.keys(frontmatter).length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {frontmatter.name ? (
              <Badge color="neutral" variant="filled" size="xs">
                {frontmatter.name}
              </Badge>
            ) : null}
            {frontmatter.tier ? (
              <Badge color="neutral" variant="outlined" size="xs">
                tier: {frontmatter.tier}
              </Badge>
            ) : null}
            {frontmatter.audience ? (
              <Badge color="neutral" variant="outlined" size="xs">
                audience: {frontmatter.audience}
              </Badge>
            ) : null}
          </div>
        ) : null}
        <div className="cowork-doc-markdown min-w-0">
          <ChatMarkdown
            content={currentContent}
            stripFrontmatter
            onRelativeLinkClick={handleRelativeLink}
          />
        </div>
      </div>
    );
  };

  const skillMeta = activeSkillSummary;
  const activeDialogTitle = skillMeta ? `${pluginTitle} · ${skillMeta.title}` : pluginTitle;

  return (
    <div className="flex flex-col gap-4 min-w-0">
      {/* 모바일 멀티 스킬 선택 바 */}
      {isMultiSkill && isMobile ? (
        <div className="flex flex-col gap-2">
          <Select
            variant="filled"
            size="s"
            aria-label="스킬 폴더 선택"
            value={resolvedSkillSlug}
            onChange={(e) => selectSkill(e.target.value)}
          >
            {skills.map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.title} ({s.slug})
              </option>
            ))}
          </Select>
        </div>
      ) : null}

      <div
        className={
          isMultiSkill && !isMobile
            ? "grid grid-cols-[248px_minmax(0,1fr)] gap-5 items-start"
            : "flex flex-col gap-4 min-w-0"
        }
      >
        {/* 데스크톱 멀티 스킬 목록 패널 */}
        {isMultiSkill && !isMobile ? (
          <aside
            aria-label="소속 스킬 목록"
            className="flex flex-col gap-2.5 border-r border-surface pr-4 min-w-0"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-quiet tabular-nums">
                스킬 폴더 ({skills.length})
              </span>
            </div>

            {skills.length >= 4 ? (
              <TextField
                type="search"
                variant="filled"
                size="s"
                value={skillSearch}
                onChange={(e) => setSkillSearch(e.target.value)}
                placeholder="스킬 검색..."
                aria-label="스킬 검색"
                start={<Icon name="search" size={14} className="text-quiet" />}
                end={
                  skillSearch ? (
                    <Button
                      variant="plain"
                      size="xs"
                      aria-label="검색어 지우기"
                      className="!w-5 !h-5 !p-0"
                      onClick={() => setSkillSearch("")}
                    >
                      <Icon name="close" size={11} />
                    </Button>
                  ) : undefined
                }
              />
            ) : null}

            <div className="flex flex-col gap-1 max-h-[540px] overflow-y-auto min-w-0">
              {filteredSkills.length === 0 ? (
                <p className="text-[12px] text-quiet py-4 px-2 m-0">
                  검색 조건에 맞는 스킬이 없어요.
                </p>
              ) : (
                filteredSkills.map((skill) => {
                  const selected = skill.slug === resolvedSkillSlug;
                  return (
                    <Button
                      key={skill.slug}
                      variant="plain"
                      size="s"
                      className={`!h-auto !py-2 !px-2.5 w-full justify-start text-left rounded-field ${
                        selected
                          ? "bg-surface-selected text-normal"
                          : "text-quiet hover:bg-surface-hover hover:text-normal"
                      }`}
                      onClick={() => selectSkill(skill.slug)}
                    >
                      <div className="flex flex-col gap-0.5 min-w-0 flex-1 w-full">
                        <div className="flex items-center justify-between gap-1.5 min-w-0">
                          <span
                            className={`text-[13px] truncate ${
                              selected ? "font-semibold text-normal" : "font-medium text-normal"
                            }`}
                          >
                            {skill.title}
                          </span>
                          <span className="font-mono text-[10.5px] text-quiet tabular-nums shrink-0">
                            {formatTokenShort(skill.descriptionTokenEstimate)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                          <span className="font-mono text-[11px] text-quiet truncate">
                            {skill.slug}
                          </span>
                          {skill.deliveryHint === "agents_routed" ? (
                            <Badge color="info" variant="filled" size="xs" shape="rounded">
                              AGENTS.md
                            </Badge>
                          ) : null}
                          {skill.fileCount > 0 ? (
                            <span className="text-[10.5px] text-quiet tabular-nums shrink-0">
                              파일 {skill.fileCount}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </Button>
                  );
                })
              )}
            </div>
          </aside>
        ) : null}

        {/* 우측(또는 단일) 선택 스킬 상세 + 하위 파일 인라인 탐색기 */}
        <div className="flex flex-col gap-4 min-w-0">
          {/* 선택 스킬 헤더 */}
          <div className="flex flex-col gap-2 pb-3 border-b border-surface">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <h2 className="text-[15px] font-semibold text-normal m-0 truncate">
                    {skillMeta?.title ?? pluginTitle}
                  </h2>
                  {skillMeta ? (
                    <span className="font-mono text-[12px] text-quiet">{skillMeta.slug}</span>
                  ) : null}
                  {skillMeta?.deliveryHint === "agents_routed" ? (
                    <Badge color="info" variant="filled" size="xs" shape="rounded">
                      AGENTS.md 상시 라우팅
                    </Badge>
                  ) : null}
                </div>
                {skillMeta?.description ? (
                  <p className="text-[12.5px] text-quiet m-0 mt-1 break-keep">
                    {skillMeta.description}
                  </p>
                ) : null}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  variant="outlined"
                  size="xs"
                  start={<Icon name="maximize" size={13} />}
                  onClick={() => setReaderOpen(true)}
                >
                  전체 화면
                </Button>
              </div>
            </div>

            {skillMeta ? (
              <div className="flex items-center gap-2 flex-wrap text-[11.5px] text-quiet tabular-nums">
                <Badge color="neutral" variant="filled" size="xs" shape="rounded">
                  선로드 {formatTokenShort(skillMeta.descriptionTokenEstimate)} 토큰
                </Badge>
                <Badge color="neutral" variant="outlined" size="xs" shape="rounded">
                  본문(온디맨드) {formatTokenShort(skillMeta.bodyTokenEstimate)} 토큰
                </Badge>
                {files.length > 0 ? (
                  <span className="tabular-nums">하위 파일 {files.length}개</span>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* 하위 파일 전환 레일 */}
          {files.length > 0 ? (
            <div className="flex flex-col gap-2" aria-label="스킬 포함 파일">
              <div className="flex items-center gap-1.5 flex-wrap">
                <Button
                  variant={resolvedFilePath === entryPath ? "filled" : "plain"}
                  color={resolvedFilePath === entryPath ? "brand" : "neutral"}
                  size="xs"
                  className={`rounded-full font-mono ${
                    resolvedFilePath === entryPath
                      ? ""
                      : "bg-surface-lowered text-quiet hover:text-normal"
                  }`}
                  onClick={() => setActiveFilePath(entryPath)}
                >
                  {entryPath}
                </Button>
                {groupedFiles.root.map((file) => {
                  const active = resolvedFilePath === file.relPath;
                  return (
                    <Button
                      key={file.relPath}
                      variant={active ? "filled" : "plain"}
                      color={active ? "brand" : "neutral"}
                      size="xs"
                      className={`rounded-full font-mono ${
                        active ? "" : "bg-surface-lowered text-quiet hover:text-normal"
                      }`}
                      onClick={() => setActiveFilePath(file.relPath)}
                    >
                      {file.relPath}
                    </Button>
                  );
                })}
                {groupedFiles.folders.flatMap((group) =>
                  group.files.map((file) => {
                    const active = resolvedFilePath === file.relPath;
                    return (
                      <Button
                        key={file.relPath}
                        variant={active ? "filled" : "plain"}
                        color={active ? "brand" : "neutral"}
                        size="xs"
                        className={`rounded-full font-mono ${
                          active ? "" : "bg-surface-lowered text-quiet hover:text-normal"
                        }`}
                        onClick={() => setActiveFilePath(file.relPath)}
                      >
                        {file.relPath}
                      </Button>
                    );
                  }),
                )}
              </div>
            </div>
          ) : null}

          {/* 파일 툴바 & 본문 뷰어 */}
          <div className="rounded-[12px] border border-surface bg-surface overflow-hidden min-w-0">
            <div className="px-4 py-2.5 border-b border-surface bg-surface-lowered/50 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                <Icon
                  name={isSubFile && resolvedFilePath.startsWith("scripts/") ? "code" : "document"}
                  size={14}
                  className="text-quiet shrink-0"
                />
                <span className="font-mono text-[12px] font-medium text-normal truncate">
                  {resolvedFilePath}
                </span>
                {isSubFile ? (
                  <Button
                    variant="plain"
                    size="xs"
                    className="!px-1.5 text-quiet hover:text-normal shrink-0"
                    onClick={() => setActiveFilePath(entryPath)}
                  >
                    진입점으로
                  </Button>
                ) : null}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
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
                {!isBinary && currentContent.trim() ? (
                  <Button
                    variant="plain"
                    size="xs"
                    start={<Icon name="copy" size={13} />}
                    onClick={() => void handleCopy()}
                  >
                    복사
                  </Button>
                ) : null}
                {rawDownloadUrl ? (
                  <Button
                    variant="plain"
                    size="xs"
                    render={<a href={rawDownloadUrl} download />}
                    start={<Icon name="download" size={13} />}
                  >
                    다운로드
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="px-5 py-4 min-w-0 overflow-x-auto">{renderViewerBody()}</div>
          </div>
        </div>
      </div>

      <PluginSkillReaderDialog
        open={readerOpen}
        onClose={() => setReaderOpen(false)}
        pluginSlug={pluginSlug}
        pluginTitle={activeDialogTitle}
        itemType={itemType}
        skillSlug={hasPackageSkills ? resolvedSkillSlug : undefined}
        entryPath={entryPath}
        entryContent={entryContent}
        files={files}
        activePath={resolvedFilePath}
        onSelectPath={(nextPath) => setActiveFilePath(nextPath)}
        onCopyInstallPrompt={onCopyInstallPrompt}
      />
    </div>
  );
}
