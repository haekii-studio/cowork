import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  SegmentedControl,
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
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import {
  resolveRelativeDocPath,
  stripYamlFrontmatter,
} from "@/shared/ui/document-reader/skill-graph";
import { Icon, type IconName } from "@/shared/ui/icon";
import { ChatMarkdown } from "@/shared/ui/markdown/chat-markdown";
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

export interface PluginSkillDrillLocation {
  readonly skill?: string;
  readonly dir?: string;
  readonly path?: string;
}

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
  /** URL 검색 파라미터 기반 드릴다운 제어 (뒤로/앞으로가기 및 딥링크 지원) */
  readonly selectedSkillSlug?: string;
  readonly currentDir?: string;
  readonly activeFilePath?: string;
  readonly onNavigate?: (next: PluginSkillDrillLocation) => void;
}

interface DirFolderEntry {
  readonly name: string;
  readonly fullPath: string;
  readonly fileCount: number;
}

interface DirFileEntry {
  readonly name: string;
  readonly relPath: string;
  readonly isEntry: boolean;
  readonly summary?: CatalogSkillFileSummary;
}

function normalizeDir(raw: string | undefined): string {
  if (!raw) return "";
  return raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .filter((seg) => seg.length > 0 && seg !== "." && seg !== "..")
    .join("/");
}

function parentDirOf(relPath: string): string {
  const norm = normalizeDir(relPath);
  const idx = norm.lastIndexOf("/");
  return idx >= 0 ? norm.slice(0, idx) : "";
}

function basenameOf(relPath: string): string {
  const norm = normalizeDir(relPath);
  const idx = norm.lastIndexOf("/");
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

function formatTokenShort(tokens: number): string {
  if (tokens >= 1000) {
    const k = tokens / 1000;
    return `~${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `~${Math.max(0, Math.round(tokens))}`;
}

function formatFileMeta(entry: DirFileEntry): string | null {
  if (!entry.summary) return null;
  if (entry.summary.isBinary) {
    return `${Math.max(1, Math.round(entry.summary.sizeBytes / 1024))}KB`;
  }
  if (entry.summary.lineCount > 0) {
    return `${entry.summary.lineCount}줄`;
  }
  return null;
}

function pickFileIcon(relPath: string, summary?: CatalogSkillFileSummary): IconName {
  const lower = relPath.toLowerCase();
  if (
    summary?.executable ||
    lower.startsWith("scripts/") ||
    /\.(sh|bash|zsh|ps1|mjs|cjs|js|ts|tsx|py|sql)$/.test(lower)
  ) {
    return "code";
  }
  if (summary?.mimeType?.startsWith("image/") || /\.(png|jpe?g|webp|gif|svg)$/.test(lower)) {
    return "image";
  }
  return "document";
}

function buildDirListing(
  entryPath: string,
  files: readonly CatalogSkillFileSummary[],
  rawDir: string,
): { folders: DirFolderEntry[]; files: DirFileEntry[] } {
  const currentDir = normalizeDir(rawDir);
  const prefix = currentDir ? `${currentDir}/` : "";
  const folderCounts = new Map<string, number>();
  const directFiles: DirFileEntry[] = [];

  const allEntries: Array<{ relPath: string; isEntry: boolean; summary?: CatalogSkillFileSummary }> = [
    { relPath: entryPath, isEntry: true },
    ...files.map((summary) => ({ relPath: normalizeDir(summary.relPath), isEntry: false, summary })),
  ];

  for (const item of allEntries) {
    if (!item.relPath) continue;
    if (prefix && !item.relPath.startsWith(prefix)) continue;
    const rest = prefix ? item.relPath.slice(prefix.length) : item.relPath;
    if (!rest) continue;
    const slashIdx = rest.indexOf("/");
    if (slashIdx >= 0) {
      const folderName = rest.slice(0, slashIdx);
      folderCounts.set(folderName, (folderCounts.get(folderName) ?? 0) + 1);
    } else {
      directFiles.push({
        name: rest,
        relPath: item.relPath,
        isEntry: item.isEntry,
        summary: item.summary,
      });
    }
  }

  const folders: DirFolderEntry[] = [...folderCounts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, fileCount]) => ({
      name,
      fullPath: currentDir ? `${currentDir}/${name}` : name,
      fileCount,
    }));

  directFiles.sort((a, b) => {
    if (!currentDir) {
      if (a.isEntry && !b.isEntry) return -1;
      if (!a.isEntry && b.isEntry) return 1;
    }
    return a.name.localeCompare(b.name);
  });

  return { folders, files: directFiles };
}

/**
 * 단일 컬럼(780px) · 모달 없는 GitHub 모바일 스타일 3단계 스킬 드릴다운 탐색기입니다.
 * 1단계: 스킬 목록 (스킬 2개 이상) → 2단계: 폴더·파일 탐색 → 3단계: 집중 파일 리더.
 */
export function PluginSkillsExplorer({
  pluginSlug,
  pluginTitle,
  itemType,
  skills,
  fallbackContentBody,
  fallbackFiles = [],
  sampleWebAgent,
  selectedSkillSlug: controlledSkillSlug,
  currentDir: controlledDir,
  activeFilePath: controlledFilePath,
  onNavigate,
}: PluginSkillsExplorerProps) {
  const toast = useToast();

  // URL 제어가 주어지지 않은 경우를 위한 로컬 폴백 상태
  const [localLoc, setLocalLoc] = useState<PluginSkillDrillLocation>({});
  const [skillSearch, setSkillSearch] = useState("");
  const [requiresFilter, setRequiresFilter] = useState<SkillRequiresFilter>("all");
  const [viewMode, setViewMode] = useState<"rendered" | "raw">("rendered");
  const [direction, setDirection] = useState<"forward" | "back">("forward");

  const isControlled = Boolean(onNavigate);
  const locSkill = isControlled ? controlledSkillSlug : localLoc.skill;
  const locDir = normalizeDir(isControlled ? controlledDir : localLoc.dir);
  const locPath = normalizeDir(isControlled ? controlledFilePath : localLoc.path);

  const navigateDrill = (next: PluginSkillDrillLocation, dir: "forward" | "back") => {
    setDirection(dir);
    setViewMode("rendered");
    if (onNavigate) {
      onNavigate({
        skill: next.skill || undefined,
        dir: normalizeDir(next.dir) || undefined,
        path: normalizeDir(next.path) || undefined,
      });
      return;
    }
    setLocalLoc({
      skill: next.skill || undefined,
      dir: normalizeDir(next.dir) || undefined,
      path: normalizeDir(next.path) || undefined,
    });
  };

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

  // 단일 스킬이면 Step 1을 건너뛰고 바로 진입합니다.
  const activeSkillSummary = useMemo(() => {
    if (!hasPackageSkills) return null;
    if (skills.length === 1) return skills[0] ?? null;
    if (!locSkill) return null;
    return skills.find((s) => s.slug === locSkill) ?? null;
  }, [hasPackageSkills, locSkill, skills]);

  const resolvedSkillSlug = activeSkillSummary?.slug ?? "";

  const skillDetailQuery = useQuery({
    queryKey: coworkQueryKeys.pluginSkillDetail(pluginSlug, resolvedSkillSlug, itemType),
    queryFn: () => coworkApi.plugins.getPluginSkillDetail(pluginSlug, resolvedSkillSlug, itemType),
    enabled: Boolean(hasPackageSkills && resolvedSkillSlug),
  });

  const entryPath = SKILL_ENTRY_PATH;
  const entryContent = hasPackageSkills
    ? (skillDetailQuery.data?.contentBody ?? "")
    : (fallbackContentBody ?? "");
  const files: readonly CatalogSkillFileSummary[] = useMemo(
    () => (hasPackageSkills ? (skillDetailQuery.data?.files ?? []) : fallbackFiles),
    [fallbackFiles, hasPackageSkills, skillDetailQuery.data?.files],
  );

  const validFilePaths = useMemo(() => {
    const set = new Set<string>([entryPath.toLowerCase()]);
    for (const f of files) {
      set.add(normalizeDir(f.relPath).toLowerCase());
    }
    return set;
  }, [entryPath, files]);

  const fileLookup = useMemo(() => {
    const map = new Map<string, string>();
    map.set(entryPath.toLowerCase(), entryPath);
    for (const f of files) {
      const norm = normalizeDir(f.relPath);
      map.set(norm.toLowerCase(), norm);
    }
    return map;
  }, [entryPath, files]);

  // 단일 파일(SKILL.md만 있고 하위 파일 없음) 레거시 폴백이면 즉시 리더로 보여 줍니다.
  const isSingleFallbackFile = !hasPackageSkills && fallbackFiles.length === 0;
  const resolvedFilePath =
    locPath && (validFilePaths.has(locPath.toLowerCase()) || skillDetailQuery.isLoading)
      ? (fileLookup.get(locPath.toLowerCase()) ?? locPath)
      : isSingleFallbackFile
        ? entryPath
        : "";

  const step: 1 | 2 | 3 =
    hasPackageSkills && skills.length >= 2 && !activeSkillSummary
      ? 1
      : resolvedFilePath
        ? 3
        : 2;

  const isSubFile = Boolean(resolvedFilePath && resolvedFilePath !== entryPath);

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
    enabled: Boolean(step === 3 && isSubFile && (!hasPackageSkills || resolvedSkillSlug)),
  });

  const dirListing = useMemo(
    () => buildDirListing(entryPath, files, locDir),
    [entryPath, files, locDir],
  );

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

  const webHandleLabel = sampleWebAgent?.handle
    ? sampleWebAgent.handle.startsWith("@")
      ? sampleWebAgent.handle
      : `@${sampleWebAgent.handle}`
    : null;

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
    const matched = fileLookup.get(normalizeDir(target).toLowerCase());
    if (matched) {
      navigateDrill(
        {
          skill: resolvedSkillSlug || undefined,
          dir: parentDirOf(matched) || undefined,
          path: matched,
        },
        "forward",
      );
    }
  };

  if (!hasPackageSkills && !fallbackContentBody?.trim() && fallbackFiles.length === 0) {
    return (
      <CoworkEmptyState
        kind="empty"
        title="등록된 스킬 문서가 아직 없어요"
        description="연결된 Git 저장소에 SKILL.md 또는 참조 문서를 추가하고 동기화하면 이곳에 표시돼요."
      />
    );
  }

  const animClass = direction === "back" ? "cowork-drill-back" : "cowork-drill-forward";
  const dirSegments = locDir ? locDir.split("/").filter(Boolean) : [];
  const stepKey = `s${step}:${resolvedSkillSlug}:${locDir}:${resolvedFilePath}`;
  const canReturnToSkillList = hasPackageSkills && skills.length >= 2;

  const renderEligibilityStrip = () => (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-2.5 px-3 rounded-field bg-surface-lowered/60 text-[12px]">
      <span className="inline-flex items-center gap-1.5">
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
            localAvailability.eligible ? "bg-success" : "bg-warning"
          }`}
          aria-hidden="true"
        />
        <span className="text-quiet">로컬 에이전트:</span>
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
            : `${webAvailability.missing.join(", ")} 필요`}
        </strong>
      </span>
    </div>
  );

  // ── Step 1: 스킬 목록 ──────────────────────────────────────────────────
  if (step === 1) {
    return (
      <div key={stepKey} className={`${animClass} flex flex-col gap-3 min-w-0`}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="flex-1 min-w-0">
            <TextField
              type="search"
              variant="filled"
              size="m"
              value={skillSearch}
              onChange={(e) => setSkillSearch(e.target.value)}
              placeholder="스킬 · requires 검색..."
              aria-label="스킬 검색"
              className="!rounded-full"
              start={<Icon name="search" size={16} className="text-quiet" />}
              end={
                skillSearch ? (
                  <Button
                    variant="plain"
                    size="xs"
                    aria-label="검색어 지우기"
                    className="!w-6 !h-6 !rounded-full !p-0"
                    onClick={() => setSkillSearch("")}
                  >
                    <Icon name="close" size={12} />
                  </Button>
                ) : undefined
              }
            />
          </div>
          <SegmentedControl
            label="requires 필터"
            size="m"
            fit="content"
            value={requiresFilter}
            onValueChange={(next) => setRequiresFilter(next as SkillRequiresFilter)}
            className="shrink-0"
            options={[
              { value: "all", label: `전체 ${requiresSummary.total}` },
              { value: "none", label: `none ${requiresSummary.noneCount}` },
              { value: "tools", label: `도구 필요 ${requiresSummary.toolCount}` },
            ]}
          />
        </div>

        {filteredSkills.length === 0 ? (
          <CoworkEmptyState
            size="s"
            kind="search"
            title="조건에 맞는 스킬이 없어요"
            description="검색어나 필터를 바꿔 다시 찾아보세요."
          />
        ) : (
          <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
            {filteredSkills.map((skill) => {
              const reqs = normalizeSkillRequires(skill);
              const totalFiles = skill.fileCount + 1;
              const showSlug =
                skill.title.trim().toLowerCase() !== skill.slug.trim().toLowerCase();
              return (
                <button
                  key={skill.slug}
                  type="button"
                  className="w-full py-2.5 px-2 flex items-center gap-3 text-left hover:bg-surface-lowered/60 rounded-field transition-colors cursor-pointer min-w-0"
                  onClick={() =>
                    navigateDrill({ skill: skill.slug, dir: undefined, path: undefined }, "forward")
                  }
                >
                  <span className="w-8 h-8 rounded-[8px] bg-surface-lowered flex items-center justify-center text-normal shrink-0">
                    <Icon
                      name={skill.fileCount > 0 ? "folder" : "document"}
                      variant="duotone"
                      size={16}
                    />
                  </span>
                  <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[13.5px] font-semibold text-normal truncate">
                          {skill.title}
                        </span>
                        {showSlug ? (
                          <span className="text-[11.5px] font-mono text-quiet truncate shrink-0">
                            {skill.slug}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <SkillRequiresBadges requires={reqs} />
                        <Badge
                          color="neutral"
                          variant="outlined"
                          size="xs"
                          shape="rounded"
                          className="tabular-nums shrink-0"
                        >
                          파일 {totalFiles}
                        </Badge>
                      </div>
                    </div>
                    {skill.description ? (
                      <p className="text-[12px] text-quiet truncate m-0">{skill.description}</p>
                    ) : null}
                  </div>
                  <Icon name="chevron-right" size={16} className="text-quiet shrink-0" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ── Step 2: 폴더 · 파일 목록 ───────────────────────────────────────────
  if (step === 2) {
    const showBack = dirSegments.length > 0 || canReturnToSkillList;
    const handleBackFromDir = () => {
      if (dirSegments.length > 0) {
        const parent = dirSegments.slice(0, -1).join("/");
        navigateDrill(
          { skill: resolvedSkillSlug || undefined, dir: parent || undefined, path: undefined },
          "back",
        );
        return;
      }
      if (canReturnToSkillList) {
        navigateDrill({ skill: undefined, dir: undefined, path: undefined }, "back");
      }
    };

    return (
      <div key={stepKey} className={`${animClass} flex flex-col gap-3 min-w-0`}>
        {/* 상단 뒤로가기 + 브레드크럼 */}
        <div className="flex items-center gap-2 min-w-0 pb-2 border-b border-surface">
          {showBack ? (
            <Button
              variant="plain"
              size="xs"
              aria-label="상위로 이동"
              className="!w-7 !h-7 !p-0 shrink-0 text-quiet hover:text-normal"
              onClick={handleBackFromDir}
            >
              <Icon name="arrow-left" size={16} />
            </Button>
          ) : null}
          <nav
            aria-label="스킬 폴더 경로"
            className="flex items-center gap-1 text-[12.5px] min-w-0 overflow-x-auto no-scrollbar whitespace-nowrap"
          >
            {canReturnToSkillList ? (
              <>
                <button
                  type="button"
                  className="text-quiet hover:text-normal hover:underline cursor-pointer shrink-0"
                  onClick={() =>
                    navigateDrill({ skill: undefined, dir: undefined, path: undefined }, "back")
                  }
                >
                  스킬 목록
                </button>
                <span className="text-quiet/70 shrink-0">/</span>
              </>
            ) : null}
            <button
              type="button"
              className={`font-mono cursor-pointer shrink-0 ${
                dirSegments.length === 0
                  ? "text-normal font-semibold"
                  : "text-quiet hover:text-normal hover:underline"
              }`}
              onClick={() =>
                navigateDrill(
                  { skill: resolvedSkillSlug || undefined, dir: undefined, path: undefined },
                  "back",
                )
              }
            >
              {resolvedSkillSlug || pluginSlug}
            </button>
            {dirSegments.map((seg, idx) => {
              const targetDir = dirSegments.slice(0, idx + 1).join("/");
              const isLast = idx === dirSegments.length - 1;
              return (
                <span key={targetDir} className="inline-flex items-center gap-1 shrink-0">
                  <span className="text-quiet/70">/</span>
                  <button
                    type="button"
                    className={`font-mono cursor-pointer ${
                      isLast
                        ? "text-normal font-semibold"
                        : "text-quiet hover:text-normal hover:underline"
                    }`}
                    onClick={() =>
                      navigateDrill(
                        { skill: resolvedSkillSlug || undefined, dir: targetDir, path: undefined },
                        "back",
                      )
                    }
                  >
                    {seg}
                  </button>
                </span>
              );
            })}
          </nav>
        </div>

        {/* 스킬 요약 (루트 폴더에서만 표시) */}
        {dirSegments.length === 0 ? (
          <div className="flex flex-col gap-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <h2 className="text-[15px] font-semibold text-normal m-0 truncate">
                {activeSkillSummary?.title ?? pluginTitle}
              </h2>
              <SkillRequiresBadges requires={activeRequires} />
              {activeSkillSummary?.deliveryHint === "agents_routed" ? (
                <Badge color="neutral" variant="outlined" size="xs" shape="rounded">
                  AGENTS.md
                </Badge>
              ) : null}
              {activeSkillSummary ? (
                <span className="font-mono text-[11.5px] text-quiet tabular-nums">
                  선로드 {formatTokenShort(activeSkillSummary.descriptionTokenEstimate)} · 본문{" "}
                  {formatTokenShort(activeSkillSummary.bodyTokenEstimate)}
                </span>
              ) : null}
            </div>
            {activeSkillSummary?.description ? (
              <p className="text-[12.5px] text-quiet m-0 break-keep">
                {activeSkillSummary.description}
              </p>
            ) : null}
            {renderEligibilityStrip()}
          </div>
        ) : null}

        {hasPackageSkills && skillDetailQuery.isLoading ? (
          <div className="py-12 flex justify-center">
            <Spinner size="s" label="폴더 목록 불러오는 중" />
          </div>
        ) : hasPackageSkills && skillDetailQuery.isError ? (
          <Callout color="danger" size="s">
            <div className="flex items-center justify-between gap-3">
              <span>스킬 정보를 불러오지 못했어요.</span>
              <Button variant="outlined" size="xs" onClick={() => void skillDetailQuery.refetch()}>
                다시 시도
              </Button>
            </div>
          </Callout>
        ) : dirListing.folders.length === 0 && dirListing.files.length === 0 ? (
          <CoworkEmptyState
            size="s"
            kind="empty"
            title="이 폴더에는 표시할 파일이 없어요"
            description="상위 폴더로 이동해 다른 파일을 확인해 주세요."
          />
        ) : (
          <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
            {/* 폴더 먼저 */}
            {dirListing.folders.map((folder) => (
              <button
                key={folder.fullPath}
                type="button"
                className="w-full py-2.5 px-2 flex items-center gap-3 text-left hover:bg-surface-lowered/60 rounded-field transition-colors cursor-pointer min-w-0"
                onClick={() =>
                  navigateDrill(
                    { skill: resolvedSkillSlug || undefined, dir: folder.fullPath, path: undefined },
                    "forward",
                  )
                }
              >
                <Icon name="folder" variant="duotone" size={18} className="text-normal shrink-0" />
                <span className="flex-1 min-w-0 font-mono text-[13px] font-medium text-normal truncate">
                  {folder.name}
                </span>
                <span className="text-[11.5px] text-quiet tabular-nums shrink-0">
                  {folder.fileCount}
                </span>
                <Icon name="chevron-right" size={15} className="text-quiet shrink-0" />
              </button>
            ))}

            {/* 파일 목록 (루트에서는 SKILL.md 고정 최상단) */}
            {dirListing.files.map((file) => {
              const meta = formatFileMeta(file);
              return (
                <button
                  key={file.relPath}
                  type="button"
                  className="w-full py-2.5 px-2 flex items-center gap-3 text-left hover:bg-surface-lowered/60 rounded-field transition-colors cursor-pointer min-w-0"
                  onClick={() =>
                    navigateDrill(
                      {
                        skill: resolvedSkillSlug || undefined,
                        dir: locDir || undefined,
                        path: file.relPath,
                      },
                      "forward",
                    )
                  }
                >
                  <Icon
                    name={pickFileIcon(file.relPath, file.summary)}
                    variant={file.isEntry ? "duotone" : "linear"}
                    size={17}
                    className="text-quiet shrink-0"
                  />
                  <span
                    className={`flex-1 min-w-0 font-mono text-[13px] truncate ${
                      file.isEntry ? "font-semibold text-normal" : "text-normal"
                    }`}
                  >
                    {file.name}
                  </span>
                  {file.isEntry ? (
                    <Badge color="neutral" variant="filled" size="xs" className="shrink-0">
                      진입점
                    </Badge>
                  ) : null}
                  {meta ? (
                    <span className="text-[11.5px] text-quiet tabular-nums shrink-0">{meta}</span>
                  ) : null}
                  <Icon name="chevron-right" size={15} className="text-quiet shrink-0" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ── Step 3: 집중 파일 리더 (모달 없음) ─────────────────────────────────
  const fileParent = parentDirOf(resolvedFilePath);
  const fileName = basenameOf(resolvedFilePath);
  const canBackFromFile = !isSingleFallbackFile;

  const renderReaderBody = () => {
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
          <Spinner size="s" label="파일 불러오는 중" />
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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="m-0 text-[12.5px]">
              바이너리 파일({mime} · {subFileQuery.data.sizeBytes.toLocaleString("en-US")} bytes)이에요.
              다운로드해서 확인해 주세요.
            </p>
            {rawDownloadUrl ? (
              <Button
                variant="outlined"
                size="xs"
                render={<a href={rawDownloadUrl} download />}
                start={<Icon name="download" size={13} />}
              >
                다운로드
              </Button>
            ) : null}
          </div>
        </Callout>
      );
    }
    if (!currentContent.trim()) {
      return <p className="text-[13px] text-quiet py-8 m-0">표시할 본문이 아직 없어요.</p>;
    }
    if (contentFormat === "code" || viewMode === "raw") {
      return (
        <pre className="cowork-code !m-0 rounded-field border border-surface bg-surface-lowered/40 p-4 overflow-x-auto text-[12px] leading-[1.6]">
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
        <div className="cowork-doc-markdown min-w-0 overflow-x-auto">
          <ChatMarkdown
            content={currentContent}
            stripFrontmatter
            onRelativeLinkClick={handleRelativeLink}
          />
        </div>
      </div>
    );
  };

  return (
    <article key={stepKey} className={`${animClass} flex flex-col gap-4 min-w-0`}>
      {/* GitHub 모바일 스타일 상단 리더 바 */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-surface">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {canBackFromFile ? (
            <Button
              variant="plain"
              size="xs"
              aria-label="폴더 목록으로 돌아가기"
              className="!w-7 !h-7 !p-0 shrink-0 text-quiet hover:text-normal"
              onClick={() =>
                navigateDrill(
                  {
                    skill: resolvedSkillSlug || undefined,
                    dir: fileParent || undefined,
                    path: undefined,
                  },
                  "back",
                )
              }
            >
              <Icon name="arrow-left" size={16} />
            </Button>
          ) : null}
          <div className="min-w-0">
            <h2 className="text-[14px] font-mono font-semibold text-normal m-0 truncate">
              {fileName}
            </h2>
            {fileParent || resolvedSkillSlug ? (
              <p className="text-[11.5px] font-mono text-quiet m-0 truncate">
                {[resolvedSkillSlug, fileParent].filter(Boolean).join(" / ")}
              </p>
            ) : null}
          </div>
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
                { value: "rendered", label: "렌더" },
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

      {/* 본문 영역 */}
      <div className="min-w-0">{renderReaderBody()}</div>
    </article>
  );
}
