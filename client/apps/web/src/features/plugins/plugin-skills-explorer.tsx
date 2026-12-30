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
import {
  DEFAULT_WEB_AGENT_CAPS,
  evaluateSkillEligibility,
  isFreeSkill,
  LOCAL_CODING_AGENT_CAPS,
  normalizeSkillRequires,
  summarizeSkillsRequires,
} from "./skill-eligibility";
import { SkillRequiresBadges } from "./skill-requires-badges";

const SKILL_ENTRY_PATH = "SKILL.md";

type SkillRequiresFilter = "all" | "none" | "tools";

export interface PluginSkillsExplorerProps {
  readonly pluginSlug: string;
  readonly pluginTitle: string;
  readonly itemType: CatalogItemType;
  readonly skills: readonly PluginSkillSummary[];
  readonly fallbackContentBody?: string | null;
  readonly fallbackFiles?: readonly CatalogSkillFileSummary[];
  readonly sampleWebAgent?: {
    readonly handle: string | null;
    readonly capabilities?: readonly string[];
  } | null;
  readonly onCopyInstallPrompt?: () => void;
}

function formatTokenShort(tokens: number): string {
  if (tokens >= 1000) {
    const k = tokens / 1000;
    return `~${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `~${Math.max(0, Math.round(tokens))}`;
}

/**
 * 단일 패키지 플러그인(ADR-0018 · ADR-0020)의 소속 스킬 폴더(0..N개)와 하위 파일을
 * 좌측 플랫 트리 + 우측 오픈 마크다운 캔버스로 탐색하는 컴포넌트입니다.
 */
export function PluginSkillsExplorer({
  pluginSlug,
  pluginTitle,
  itemType,
  skills,
  fallbackContentBody,
  fallbackFiles = [],
  sampleWebAgent,
  onCopyInstallPrompt,
}: PluginSkillsExplorerProps) {
  const isMobile = useIsMobile();
  const toast = useToast();

  const [skillSearch, setSkillSearch] = useState("");
  const [requiresFilter, setRequiresFilter] = useState<SkillRequiresFilter>("all");
  const [selectedSkillSlug, setSelectedSkillSlug] = useState<string>(skills[0]?.slug ?? "");
  const [activeFilePath, setActiveFilePath] = useState<string>(SKILL_ENTRY_PATH);
  const [viewMode, setViewMode] = useState<"rendered" | "raw">("rendered");
  const [readerOpen, setReaderOpen] = useState(false);

  const hasPackageSkills = skills.length > 0;
  const requiresSummary = useMemo(() => summarizeSkillsRequires(skills), [skills]);

  const filteredSkills = useMemo(() => {
    const q = skillSearch.trim().toLowerCase();
    return skills.filter((s) => {
      const reqs = normalizeSkillRequires(s);
      const isFree = isFreeSkill(reqs);
      if (requiresFilter === "none" && !isFree) return false;
      if (requiresFilter === "tools" && isFree) return false;
      if (!q) return true;
      return `${s.slug} ${s.title} ${s.description} ${reqs.join(" ")}`
        .toLowerCase()
        .includes(q);
    });
  }, [requiresFilter, skillSearch, skills]);

  const activeSkillSummary = useMemo(() => {
    if (!hasPackageSkills) return null;
    return (
      filteredSkills.find((s) => s.slug === selectedSkillSlug) ??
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
  const entryPath =
    !hasPackageSkills && itemType === "guide" ? `${pluginSlug}.md` : SKILL_ENTRY_PATH;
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

  const treeFiles = useMemo(
    () => [entryPath, ...files.map((f) => f.relPath).sort((a, b) => a.localeCompare(b))],
    [entryPath, files],
  );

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

  const activeRequires = useMemo(
    () =>
      normalizeSkillRequires({
        requires: skillDetailQuery.data?.requires ?? activeSkillSummary?.requires,
        runtime: activeSkillSummary?.runtime,
      }),
    [activeSkillSummary?.requires, activeSkillSummary?.runtime, skillDetailQuery.data?.requires],
  );

  const localAvailability = useMemo(
    () => evaluateSkillEligibility(activeRequires, LOCAL_CODING_AGENT_CAPS),
    [activeRequires],
  );
  const webCaps =
    sampleWebAgent?.capabilities && sampleWebAgent.capabilities.length > 0
      ? sampleWebAgent.capabilities
      : DEFAULT_WEB_AGENT_CAPS;
  const webAvailability = useMemo(
    () => evaluateSkillEligibility(activeRequires, webCaps),
    [activeRequires, webCaps],
  );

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
              className="max-w-full rounded-field border border-surface"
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
      return (
        <pre className="cowork-code !m-0 rounded-field border border-surface bg-surface-lowered/40 overflow-x-auto text-[12px] leading-[1.6]">
          {currentContent}
        </pre>
      );
    }
    return (
      <div className="flex flex-col gap-3 min-w-0">
        {Object.keys(frontmatter).length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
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
  const showTreeSidebar = (hasPackageSkills && skills.length > 1) || files.length > 0;
  const webHandleLabel = sampleWebAgent?.handle
    ? sampleWebAgent.handle.startsWith("@")
      ? sampleWebAgent.handle
      : `@${sampleWebAgent.handle}`
    : null;

  return (
    <div className="flex flex-col gap-4 min-w-0">
      {/* 모바일 스킬 · 파일 선택기 */}
      {isMobile && showTreeSidebar ? (
        <div className="flex flex-col gap-2">
          {skills.length > 1 ? (
            <Select
              variant="filled"
              size="s"
              aria-label="스킬 폴더 선택"
              value={resolvedSkillSlug}
              onChange={(e) => selectSkill(e.target.value)}
            >
              {skills.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.slug} ({isFreeSkill(normalizeSkillRequires(s)) ? "none" : "도구 필요"})
                </option>
              ))}
            </Select>
          ) : null}
          {treeFiles.length > 1 ? (
            <Select
              variant="filled"
              size="s"
              aria-label="스킬 파일 선택"
              value={resolvedFilePath}
              onChange={(e) => setActiveFilePath(e.target.value)}
            >
              {treeFiles.map((filePath) => (
                <option key={filePath} value={filePath}>
                  {filePath}
                </option>
              ))}
            </Select>
          ) : null}
        </div>
      ) : null}

      <div
        className={
          !isMobile && showTreeSidebar
            ? "flex flex-row border-t border-surface min-w-0"
            : "flex flex-col gap-4 border-t border-surface pt-4 min-w-0"
        }
      >
        {/* 데스크톱 좌측 플랫 트리 (이중 스크롤 트랩 제거 · 하위 파일 들여쓰기 트리) */}
        {!isMobile && showTreeSidebar ? (
          <aside
            aria-label="스킬 및 파일 트리"
            className="w-72 shrink-0 border-r border-surface pr-4 py-4 flex flex-col gap-2.5 min-w-0"
          >
            {skills.length >= 2 ? (
              <>
                <TextField
                  type="search"
                  variant="filled"
                  size="s"
                  value={skillSearch}
                  onChange={(e) => setSkillSearch(e.target.value)}
                  placeholder="스킬 · requires 검색..."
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

                <SegmentedControl
                  label="requires 필터"
                  size="xs"
                  fit="content"
                  value={requiresFilter}
                  onValueChange={(next) => setRequiresFilter(next as SkillRequiresFilter)}
                  options={[
                    { value: "all", label: `전체 ${requiresSummary.total}` },
                    { value: "none", label: `none ${requiresSummary.noneCount}` },
                    { value: "tools", label: `도구 필요 ${requiresSummary.toolCount}` },
                  ]}
                />
              </>
            ) : null}

            <div className="flex flex-col gap-0.5 min-w-0">
              {hasPackageSkills ? (
                filteredSkills.length === 0 ? (
                  <p className="px-2 py-4 text-[12px] text-quiet m-0">
                    조건에 맞는 스킬이 없어요.
                  </p>
                ) : (
                  filteredSkills.map((skill) => {
                    const selected = skill.slug === resolvedSkillSlug;
                    const reqs = normalizeSkillRequires(skill);
                    const isFree = isFreeSkill(reqs);
                    const hasSubFiles = selected && treeFiles.length > 1;

                    return (
                      <div key={skill.slug} className="flex flex-col min-w-0">
                        <Button
                          variant="plain"
                          size="s"
                          className={`!h-8 !px-2 w-full justify-between rounded-field text-[12px] ${
                            selected
                              ? "bg-surface-selected text-normal font-semibold"
                              : "text-quiet hover:bg-surface-hover hover:text-normal font-normal"
                          }`}
                          onClick={() => selectSkill(skill.slug)}
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                            <Icon
                              name={hasSubFiles ? "chevron-down" : "chevron-right"}
                              size={13}
                              className="opacity-70 shrink-0"
                            />
                            <span className="font-mono truncate">{skill.slug}</span>
                          </span>
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              isFree ? "bg-success" : "bg-info"
                            }`}
                            title={
                              isFree ? "requires: none" : `requires: ${reqs.join(", ")}`
                            }
                            aria-hidden="true"
                          />
                        </Button>

                        {hasSubFiles ? (
                          <div className="ml-3 pl-3 border-l border-surface py-0.5 flex flex-col gap-0.5 min-w-0">
                            {treeFiles.map((filePath) => {
                              const fileActive = filePath === resolvedFilePath;
                              return (
                                <Button
                                  key={filePath}
                                  variant="plain"
                                  size="xs"
                                  start={<Icon name="document" size={12} className="opacity-70" />}
                                  className={`!h-7 !px-2 w-full justify-start rounded-field font-mono text-[11.5px] ${
                                    fileActive
                                      ? "bg-surface-lowered text-normal font-semibold"
                                      : "text-quiet hover:bg-surface-hover hover:text-normal font-normal"
                                  }`}
                                  onClick={() => setActiveFilePath(filePath)}
                                >
                                  <span className="truncate">{filePath}</span>
                                </Button>
                              );
                            })}
                          </div>
                        ) : null}
                      </div>
                    );
                  })
                )
              ) : (
                <div className="flex flex-col gap-0.5 min-w-0">
                  {treeFiles.map((filePath) => {
                    const fileActive = filePath === resolvedFilePath;
                    return (
                      <Button
                        key={filePath}
                        variant="plain"
                        size="xs"
                        start={<Icon name="document" size={13} className="opacity-70" />}
                        className={`!h-8 !px-2 w-full justify-start rounded-field font-mono text-[12px] ${
                          fileActive
                            ? "bg-surface-selected text-normal font-semibold"
                            : "text-quiet hover:bg-surface-hover hover:text-normal font-normal"
                        }`}
                        onClick={() => setActiveFilePath(filePath)}
                      >
                        <span className="truncate">{filePath}</span>
                      </Button>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        ) : null}

        {/* 우측 테두리 없는 오픈 마크다운 캔버스 */}
        <article
          className={`flex-1 min-w-0 flex flex-col gap-5 ${
            !isMobile && showTreeSidebar ? "pl-7 py-4" : ""
          }`}
        >
          {/* 상단 파일 경로 · 보기 전환 · 복사 · 전체 화면 */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-surface">
            <div className="flex items-center gap-1.5 min-w-0 font-mono text-[12px]">
              <span className="text-quiet truncate">
                {skillMeta?.slug ?? pluginSlug}
              </span>
              <span className="text-quiet">/</span>
              <span className="font-semibold text-normal truncate">{resolvedFilePath}</span>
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
              <Button
                variant="plain"
                size="xs"
                aria-label="전체 화면 리더 열기"
                start={<Icon name="maximize" size={13} />}
                onClick={() => setReaderOpen(true)}
              >
                전체 화면
              </Button>
            </div>
          </div>

          {/* 스킬 제목 · requires 배지 · 환경별 실행 가능 스트립 */}
          <div className="flex flex-col gap-2.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <h2 className="text-[16px] leading-6 font-semibold text-normal m-0 truncate">
                {skillMeta?.title ?? pluginTitle}
              </h2>
              <SkillRequiresBadges requires={activeRequires} />
              {skillMeta?.deliveryHint === "agents_routed" ? (
                <Badge color="neutral" variant="outlined" size="xs" shape="rounded">
                  AGENTS.md
                </Badge>
              ) : null}
              {skillMeta ? (
                <span className="font-mono text-[11.5px] text-quiet tabular-nums">
                  선로드 {formatTokenShort(skillMeta.descriptionTokenEstimate)} · 본문{" "}
                  {formatTokenShort(skillMeta.bodyTokenEstimate)}
                </span>
              ) : null}
            </div>

            {skillMeta?.description ? (
              <p className="text-[13px] leading-[19px] text-quiet m-0 break-keep">
                {skillMeta.description}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 py-2.5 border-t border-b border-surface text-[12px]">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    localAvailability.eligible ? "bg-success" : "bg-warning"
                  }`}
                  aria-hidden="true"
                />
                <span className="text-quiet">로컬 코딩 에이전트:</span>
                <strong className="font-medium text-normal">
                  {localAvailability.eligible
                    ? "사용 가능"
                    : `${localAvailability.missing.join(", ")} 필요`}
                </strong>
              </span>

              <span className="inline-flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    webAvailability.eligible ? "bg-success" : "bg-warning"
                  }`}
                  aria-hidden="true"
                />
                <span className="text-quiet">
                  {webHandleLabel ? `웹 에이전트(${webHandleLabel}):` : "웹 에이전트:"}
                </span>
                <strong className="font-medium text-normal">
                  {webAvailability.eligible
                    ? "사용 가능"
                    : `사용 불가 — ${webAvailability.missing.join(", ")} 필요`}
                </strong>
              </span>
            </div>
          </div>

          {/* 오픈 마크다운 본문 */}
          <div className="min-w-0 overflow-x-auto">{renderViewerBody()}</div>
        </article>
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
