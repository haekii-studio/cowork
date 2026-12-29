import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Badge,
  BottomSheet,
  Button,
  Callout,
  ModalDialog,
  SegmentedControl,
  Spinner,
} from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import type { CatalogItemType, CatalogSkillFileSummary } from "@/shared/api/types";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { Icon } from "@/shared/ui/icon";
import { ChatMarkdown } from "@/shared/ui/markdown/chat-markdown";
import { formatByteSize } from "./builder-plugin-helpers";

export interface BuilderSkillPreviewDialogProps {
  open: boolean;
  slug: string;
  itemType: CatalogItemType;
  entryFileName: string;
  entryContent: string;
  files: readonly CatalogSkillFileSummary[];
  initialPath?: string | null;
  onClose: () => void;
}

/**
 * 빌더 스킬 · 참고 파일 전체 화면 미리보기 다이얼로그.
 * - 데스크톱(>= 768px): ModalDialog (size="xl", 뷰포트 전체 백드롭)
 * - 모바일(<= 767px): BottomSheet (뷰포트 전체 백드롭, 블러 없음)
 */
export function BuilderSkillPreviewDialog({
  open,
  slug,
  itemType,
  entryFileName,
  entryContent,
  files,
  initialPath,
  onClose,
}: BuilderSkillPreviewDialogProps) {
  const isMobile = useIsMobile();
  const modalRef = useRef<HTMLDialogElement>(null);
  const sheetRef = useRef<HTMLDialogElement>(null);

  const [selectedPath, setSelectedPath] = useState<string>(initialPath || entryFileName);
  const [viewMode, setViewMode] = useState<"rendered" | "raw">("rendered");
  const [prevOpen, setPrevOpen] = useState(open);
  const [prevInitial, setPrevInitial] = useState(initialPath);

  if (prevOpen !== open || prevInitial !== initialPath) {
    setPrevOpen(open);
    setPrevInitial(initialPath);
    if (open) {
      setSelectedPath(initialPath || entryFileName);
      setViewMode("rendered");
    }
  }

  useEffect(() => {
    const dialog = isMobile ? sheetRef.current : modalRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, isMobile]);

  const refFiles = useMemo(
    () => files.filter((f) => f.relPath.toLowerCase() !== entryFileName.toLowerCase()),
    [files, entryFileName],
  );

  const isEntry = selectedPath.toLowerCase() === entryFileName.toLowerCase();
  const selectedMeta = useMemo(
    () => refFiles.find((f) => f.relPath === selectedPath) ?? null,
    [refFiles, selectedPath],
  );

  const fileDetailQuery = useQuery({
    queryKey: coworkQueryKeys.pluginSkillFile(slug, selectedPath, itemType),
    queryFn: () => coworkApi.plugins.getSkillFile(slug, selectedPath, itemType),
    enabled: Boolean(open && !isEntry && selectedPath),
  });

  const displayContent = isEntry ? entryContent : (fileDetailQuery.data?.content ?? "");
  const isBinary = !isEntry && Boolean(selectedMeta?.isBinary || fileDetailQuery.data?.isBinary);
  const isMarkdown =
    isEntry || /\.(md|mdx|markdown)$/i.test(selectedPath);

  const rawDownloadUrl = !isEntry
    ? coworkApi.plugins.getSkillFileRawUrl(slug, selectedPath, itemType)
    : null;

  const allPaths = [entryFileName, ...refFiles.map((f) => f.relPath)];

  const contentNode = (
    <div className="flex flex-col gap-4 max-h-[78dvh] md:max-h-[82dvh] min-h-0">
      {/* 상단 헤더 */}
      <div className="flex items-start justify-between gap-3 shrink-0">
        <div className="min-w-0 flex flex-col gap-1">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <h2 className="text-[17px] leading-[24px] font-semibold tracking-[-0.025em] text-normal m-0 truncate font-mono">
              {selectedPath}
            </h2>
            <Badge size="xs" color={isEntry ? "brand" : "neutral"} variant="filled">
              {isEntry ? "엔트리" : "참고 파일"}
            </Badge>
          </div>
          {!isEntry && selectedMeta ? (
            <p className="text-[12px] text-quiet m-0 tabular-nums">
              {formatByteSize(selectedMeta.sizeBytes)}
              {!selectedMeta.isBinary ? ` · ${selectedMeta.lineCount.toLocaleString()}줄` : ""}
              {selectedMeta.mimeType ? ` · ${selectedMeta.mimeType}` : ""}
            </p>
          ) : (
            <p className="text-[12px] text-quiet m-0">
              저장 전 편집 중인 초안을 실시간으로 미리 봅니다.
            </p>
          )}
        </div>

        <Button
          variant="plain"
          size="xs"
          aria-label="미리보기 닫기"
          onClick={onClose}
          className="w-8 h-8 !p-0 rounded-selector bg-surface-lowered text-quiet hover:text-normal shrink-0"
        >
          <Icon name="close" size={16} />
        </Button>
      </div>

      {/* 파일 전환 바 + 렌더/원문 토글 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0 pb-2 border-b border-[var(--hkui-sys-color-surface-border)]/70">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full min-w-0 pb-0.5">
          {allPaths.map((path) => {
            const active = path === selectedPath;
            const shortLabel = path.includes("/") ? path.split("/").pop() || path : path;
            return (
              <Button
                key={path}
                size="xs"
                variant={active ? "filled" : "plain"}
                color={active ? "brand" : "neutral"}
                onClick={() => setSelectedPath(path)}
                title={path}
                className="shrink-0 whitespace-nowrap font-mono"
              >
                {shortLabel}
              </Button>
            );
          })}
        </div>

        {isMarkdown && !isBinary ? (
          <div className="shrink-0 self-start sm:self-center">
            <SegmentedControl
              label="문서 보기 방식"
              size="xs"
              fit="content"
              value={viewMode}
              onValueChange={(value) => setViewMode(value as "rendered" | "raw")}
              options={[
                { value: "rendered", label: "미리보기" },
                { value: "raw", label: "원문" },
              ]}
            />
          </div>
        ) : null}
      </div>

      {/* 본문 스크롤 영역 */}
      <div className="flex-1 min-h-[220px] overflow-y-auto pr-1">
        {!isEntry && fileDetailQuery.isLoading ? (
          <div className="py-12 flex items-center justify-center">
            <Spinner size="s" label="참고 파일 불러오는 중" />
          </div>
        ) : !isEntry && fileDetailQuery.isError ? (
          <Callout color="danger" size="s">
            <p className="m-0 text-[12.5px]">파일 내용을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</p>
          </Callout>
        ) : isBinary ? (
          <div className="py-10 flex flex-col items-center gap-3 text-center">
            <span className="w-11 h-11 rounded-[12px] bg-surface-lowered flex items-center justify-center text-quiet">
              <Icon name="file-text" variant="duotone" size={22} />
            </span>
            <div>
              <p className="text-[13.5px] font-medium text-normal m-0">
                바이너리 파일은 브라우저에서 텍스트로 표시할 수 없어요.
              </p>
              <p className="text-[12px] text-quiet m-0 mt-1">
                {selectedMeta?.mimeType || "application/octet-stream"} ·{" "}
                {formatByteSize(selectedMeta?.sizeBytes ?? 0)}
              </p>
            </div>
            {rawDownloadUrl ? (
              <Button
                variant="outlined"
                size="m"
                start={<Icon name="download" size={15} />}
                render={<a href={rawDownloadUrl} download />}
              >
                다운로드
              </Button>
            ) : null}
          </div>
        ) : !displayContent.trim() ? (
          <p className="text-[13px] text-quiet py-8 text-center m-0">작성된 내용이 아직 없어요.</p>
        ) : isMarkdown && viewMode === "rendered" ? (
          <div className="cowork-doc-markdown text-[14px] leading-[1.65] text-normal break-words">
            <ChatMarkdown
              content={displayContent}
              stripFrontmatter
              headingIdPrefix={`builder-preview-${selectedPath.replace(/[^a-zA-Z0-9_-]/g, "-")}`}
              onRelativeLinkClick={(href) => {
                const clean = href.replace(/^\.\//, "").toLowerCase();
                const match = refFiles.find(
                  (f) => f.relPath.toLowerCase() === clean || f.relPath.toLowerCase().endsWith(`/${clean}`),
                );
                if (match) setSelectedPath(match.relPath);
              }}
            />
          </div>
        ) : (
          <pre className="m-0 p-3.5 rounded-field bg-surface-lowered border border-[var(--hkui-sys-color-surface-border)]/70 font-mono text-[12.5px] leading-[1.6] text-normal overflow-x-auto whitespace-pre-wrap break-words">
            <code>{displayContent}</code>
          </pre>
        )}
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <BottomSheet
        id="builder-skill-preview-sheet"
        ref={sheetRef}
        material="solid"
        label={`${selectedPath} 미리보기`}
        onClose={onClose}
      >
        {contentNode}
      </BottomSheet>
    );
  }

  return (
    <ModalDialog
      id="builder-skill-preview-modal"
      ref={modalRef}
      size="xl"
      label={`${selectedPath} 미리보기`}
      onClose={onClose}
    >
      {contentNode}
    </ModalDialog>
  );
}
