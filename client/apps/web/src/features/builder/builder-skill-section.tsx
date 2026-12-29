import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertDialog,
  BottomSheet,
  Button,
  Callout,
  Field,
  ModalDialog,
  Spinner,
  Textarea,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { CatalogItemType, CatalogSkillFileSummary } from "@/shared/api/types";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { Icon } from "@/shared/ui/icon";
import {
  estimateMarkdownTokens,
  formatByteSize,
  isTextSkillFile,
  isValidSkillRefPath,
  normalizeSkillRelPath,
  readFileAsBase64,
} from "./builder-plugin-helpers";
import { BuilderSkillPreviewDialog } from "./builder-skill-preview-dialog";

export interface BuilderSkillSectionProps {
  slug: string;
  itemType: CatalogItemType;
  contentBody: string;
  canSave: boolean;
  loadingBody?: boolean;
  onContentBodyChange: (next: string) => void;
  onFilesMutated?: () => void;
}

interface RefEditorState {
  mode: "create" | "edit";
  relPath: string;
  content: string;
  mimeType: string;
}

/**
 * 빌더 구성 요소 탭의 '스킬 · 지식' 편집 섹션.
 * - SKILL.md(또는 가이드 .md) 본문 편집 + 실시간 토큰 추정치 + 전체 화면 미리보기
 * - references/* 참고 파일 목록, 추가, 텍스트 편집, 다중 업로드, 삭제
 */
export function BuilderSkillSection({
  slug,
  itemType,
  contentBody,
  canSave,
  loadingBody = false,
  onContentBodyChange,
  onFilesMutated,
}: BuilderSkillSectionProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const isMobile = useIsMobile();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const editorModalRef = useRef<HTMLDialogElement>(null);
  const editorSheetRef = useRef<HTMLDialogElement>(null);
  const deleteAlertRef = useRef<HTMLDialogElement>(null);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [editorState, setEditorState] = useState<RefEditorState | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [loadingEditPath, setLoadingEditPath] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CatalogSkillFileSummary | null>(null);
  const [uploading, setUploading] = useState(false);

  const entryFileName = itemType === "guide" ? `${slug}.md` : "SKILL.md";
  const estimatedTokens = estimateMarkdownTokens(contentBody);

  const filesQuery = useQuery({
    queryKey: coworkQueryKeys.pluginSkillFiles(slug, itemType),
    queryFn: () => coworkApi.plugins.listSkillFiles(slug, itemType),
  });

  const allFiles = useMemo(() => filesQuery.data?.files ?? [], [filesQuery.data?.files]);
  const referenceFiles = useMemo(
    () =>
      allFiles
        .filter((f) => f.relPath.toLowerCase() !== entryFileName.toLowerCase())
        .sort((a, b) => a.relPath.localeCompare(b.relPath)),
    [allFiles, entryFileName],
  );

  // 참고 파일 편집 다이얼로그 sync
  useEffect(() => {
    const dialog = isMobile ? editorSheetRef.current : editorModalRef.current;
    if (!dialog) return;
    if (editorState) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [editorState, isMobile]);

  // 삭제 확인 AlertDialog sync
  useEffect(() => {
    const dialog = deleteAlertRef.current;
    if (!dialog) return;
    if (deleteTarget) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [deleteTarget]);

  const invalidateSkillCaches = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginSkillFiles(slug, itemType) }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginDetail(slug, itemType) }),
      queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pluginsRoot }),
      queryClient.invalidateQueries({ queryKey: ["catalog"] }),
    ]);
    onFilesMutated?.();
  };

  const upsertMutation = useMutation({
    mutationFn: (payload: {
      relPath: string;
      content?: string;
      contentBase64?: string;
      mimeType?: string;
      isBinary?: boolean;
    }) =>
      coworkApi.plugins.upsertSkillFile(slug, {
        itemType,
        ...payload,
      }),
    onSuccess: async (saved) => {
      await invalidateSkillCaches();
      await queryClient.invalidateQueries({
        queryKey: coworkQueryKeys.pluginSkillFile(slug, saved.relPath, itemType),
      });
      setEditorState(null);
      setEditorError(null);
      toast.show({ title: `'${saved.relPath}' 파일을 저장했어요.`, color: "success" });
    },
    onError: (err) => {
      const msg = err instanceof ProblemDetailsError ? err.message : "파일을 저장하지 못했어요.";
      setEditorError(msg);
      toast.show({ title: msg, color: "danger" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (relPath: string) => coworkApi.plugins.deleteSkillFile(slug, relPath, itemType),
    onSuccess: async (_res, relPath) => {
      await invalidateSkillCaches();
      setDeleteTarget(null);
      toast.show({ title: `'${relPath}' 파일을 삭제했어요.`, color: "neutral" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "파일을 삭제하지 못했어요.",
        color: "danger",
      });
    },
  });

  const handleOpenPreview = (path: string) => {
    setPreviewPath(path);
    setPreviewOpen(true);
  };

  const handleOpenCreateRef = () => {
    setEditorError(null);
    setEditorState({
      mode: "create",
      relPath: "references/",
      content: "# 참고 문서\n\n세부 규칙이나 예시를 작성해 주세요.\n",
      mimeType: "text/markdown",
    });
  };

  const handleOpenEditRef = async (file: CatalogSkillFileSummary) => {
    setLoadingEditPath(file.relPath);
    setEditorError(null);
    try {
      const detail = await queryClient.fetchQuery({
        queryKey: coworkQueryKeys.pluginSkillFile(slug, file.relPath, itemType),
        queryFn: () => coworkApi.plugins.getSkillFile(slug, file.relPath, itemType),
      });
      setEditorState({
        mode: "edit",
        relPath: detail.relPath,
        content: detail.content ?? "",
        mimeType: detail.mimeType || "text/markdown",
      });
    } catch (err) {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "파일을 불러오지 못했어요.",
        color: "danger",
      });
    } finally {
      setLoadingEditPath(null);
    }
  };

  const handleEditorSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!editorState) return;
    const normalized = normalizeSkillRelPath(editorState.relPath);
    if (!isValidSkillRefPath(normalized)) {
      setEditorError("올바른 상대 경로를 입력해 주세요. (예: references/guide.md)");
      return;
    }
    const inferredMime = normalized.endsWith(".json")
      ? "application/json"
      : normalized.endsWith(".yaml") || normalized.endsWith(".yml")
        ? "application/x-yaml"
        : normalized.endsWith(".txt")
          ? "text/plain"
          : editorState.mimeType || "text/markdown";

    upsertMutation.mutate({
      relPath: normalized,
      content: editorState.content,
      mimeType: inferredMime,
      isBinary: false,
    });
  };

  const handleUploadFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (selected.length === 0) return;

    setUploading(true);
    let okCount = 0;
    try {
      for (const file of selected) {
        const cleanName = file.name.replace(/[\\/]+/g, "-").trim();
        if (!cleanName) continue;
        const relPath = `references/${cleanName}`;
        const mimeType = file.type || "application/octet-stream";
        const isText = isTextSkillFile(cleanName, mimeType);
        if (isText) {
          const text = await file.text();
          await coworkApi.plugins.upsertSkillFile(slug, {
            itemType,
            relPath,
            content: text,
            mimeType: mimeType === "application/octet-stream" ? "text/plain" : mimeType,
            isBinary: false,
          });
        } else {
          const base64 = await readFileAsBase64(file);
          await coworkApi.plugins.upsertSkillFile(slug, {
            itemType,
            relPath,
            contentBase64: base64,
            mimeType,
            isBinary: true,
          });
        }
        okCount += 1;
      }
      await invalidateSkillCaches();
      if (okCount > 0) {
        toast.show({
          title: `참고 파일 ${okCount}개를 업로드했어요.`,
          color: "success",
        });
      }
    } catch (err) {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "파일 업로드에 실패했어요.",
        color: "danger",
      });
    } finally {
      setUploading(false);
    }
  };

  const editorFormNode = editorState ? (
    <form onSubmit={handleEditorSubmit} className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[17px] leading-6 font-semibold tracking-[-0.025em] text-normal m-0">
            {editorState.mode === "create" ? "참고 파일 추가" : "참고 파일 편집"}
          </h2>
          <p className="text-[12px] text-quiet m-0 mt-0.5">
            저장 시 서버에 바로 반영되며 에이전트 스킬 조회에 즉시 노출됩니다.
          </p>
        </div>
        <Button
          variant="plain"
          size="xs"
          aria-label="편집 창 닫기"
          onClick={() => setEditorState(null)}
          className="w-8 h-8 !p-0 rounded-selector bg-surface-lowered text-quiet hover:text-normal shrink-0"
        >
          <Icon name="close" size={16} />
        </Button>
      </div>

      {editorError ? (
        <Callout color="danger" size="s" role="alert">
          <p className="m-0 text-[12.5px]">{editorError}</p>
        </Callout>
      ) : null}

      <Field label="상대 경로" required disabled={editorState.mode === "edit"}>
        <TextField
          type="text"
          variant="filled"
          size="m"
          value={editorState.relPath}
          onChange={(e) => setEditorState((prev) => (prev ? { ...prev, relPath: e.target.value } : prev))}
          placeholder="references/guide.md"
          className="font-mono text-[12.5px]"
        />
      </Field>

      <Field label="파일 내용" required>
        <Textarea
          variant="filled"
          size="m"
          resize="vertical"
          rows={12}
          value={editorState.content}
          onChange={(e) => setEditorState((prev) => (prev ? { ...prev, content: e.target.value } : prev))}
          className="font-mono text-[12.5px] leading-[1.6]"
        />
      </Field>

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button variant="outlined" size="m" onClick={() => setEditorState(null)}>
          취소
        </Button>
        <Button
          type="submit"
          color="brand"
          size="m"
          loading={upsertMutation.isPending}
        >
          저장
        </Button>
      </div>
    </form>
  ) : null;

  return (
    <div className="rounded-field bg-surface-lowered/70 p-3 sm:p-3.5 flex flex-col gap-4">
      {/* 엔트리 마크다운 본문 편집기 */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <Icon name="file-text" variant="duotone" size={14} className="text-normal shrink-0" />
            <span className="font-mono text-[12px] font-medium text-normal truncate">
              {entryFileName}
            </span>
            <span className="text-[11.5px] text-quiet tabular-nums shrink-0">
              예상 {estimatedTokens.toLocaleString()} 토큰
            </span>
          </div>
          <Button
            variant="outlined"
            size="xs"
            start={<Icon name="maximize" size={13} />}
            onClick={() => handleOpenPreview(entryFileName)}
          >
            미리보기
          </Button>
        </div>

        <Textarea
          variant="outlined"
          size="m"
          resize="vertical"
          rows={8}
          aria-label={`${entryFileName} 본문`}
          disabled={!canSave || loadingBody}
          value={contentBody}
          onChange={(e) => onContentBodyChange(e.target.value)}
          placeholder={"# 스킬 개요\n\n이 플러그인을 사용할 때 에이전트가 따를 절차와 규칙을 작성해 주세요."}
          className="font-mono text-[12.5px] leading-[1.6]"
        />
      </div>

      {/* 참고 파일(references/*) 관리 영역 */}
      <div className="flex flex-col gap-2.5 pt-3 border-t border-[var(--hkui-sys-color-surface-border)]/70">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold text-normal m-0">
              참고 파일{" "}
              <span className="font-mono font-normal text-quiet text-[11.5px]">
                (references/* · {referenceFiles.length})
              </span>
            </p>
            <p className="text-[11.5px] text-quiet m-0 mt-0.5">
              기본 수정은 로컬·Git 원본에서 진행한 뒤 MCP·CLI로 publish하세요. 웹 편집은 가벼운 확인·예외 수정용이에요.
            </p>
          </div>

          {canSave ? (
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                hidden
                onChange={(e) => void handleUploadFiles(e)}
              />
              <Button
                variant="outlined"
                size="xs"
                loading={uploading}
                start={<Icon name="upload" size={13} />}
                onClick={() => fileInputRef.current?.click()}
              >
                업로드
              </Button>
              <Button
                variant="filled"
                color="neutral"
                size="xs"
                start={<Icon name="plus" size={13} />}
                onClick={handleOpenCreateRef}
              >
                파일 추가
              </Button>
            </div>
          ) : null}
        </div>

        {filesQuery.isLoading ? (
          <div className="py-6 flex items-center justify-center">
            <Spinner size="s" label="참고 파일 목록 불러오는 중" />
          </div>
        ) : filesQuery.isError ? (
          <Callout color="warning" size="s">
            <p className="m-0 text-[12px]">참고 파일 목록을 불러오지 못했어요.</p>
          </Callout>
        ) : referenceFiles.length === 0 ? (
          <div className="rounded-field bg-surface/60 px-3 py-4 text-center">
            <p className="text-[12px] text-quiet m-0">
              등록된 참고 파일이 없어요.{" "}
              {canSave ? "파일 추가 또는 업로드로 세부 지침을 붙일 수 있어요." : ""}
            </p>
          </div>
        ) : (
          <div className="rounded-field bg-surface divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border border-[var(--hkui-sys-color-surface-border)]/70">
            {referenceFiles.map((file) => (
              <div
                key={file.relPath}
                className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Icon name="document" size={14} className="text-quiet shrink-0" />
                  <div className="min-w-0">
                    <p className="font-mono text-[12px] text-normal m-0 truncate" title={file.relPath}>
                      {file.relPath}
                    </p>
                    <p className="text-[11px] text-quiet m-0 tabular-nums">
                      {formatByteSize(file.sizeBytes)}
                      {!file.isBinary ? ` · ${file.lineCount.toLocaleString()}줄` : " · 바이너리"}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                  <Button
                    variant="plain"
                    size="xs"
                    onClick={() => handleOpenPreview(file.relPath)}
                  >
                    미리보기
                  </Button>
                  {canSave && !file.isBinary ? (
                    <Button
                      variant="plain"
                      size="xs"
                      loading={loadingEditPath === file.relPath}
                      onClick={() => void handleOpenEditRef(file)}
                    >
                      편집
                    </Button>
                  ) : null}
                  {canSave ? (
                    <Button
                      variant="plain"
                      size="xs"
                      color="danger"
                      onClick={() => setDeleteTarget(file)}
                    >
                      삭제
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 전체 화면 스킬 미리보기 (데스크톱 ModalDialog xl / 모바일 BottomSheet) */}
      <BuilderSkillPreviewDialog
        open={previewOpen}
        slug={slug}
        itemType={itemType}
        entryFileName={entryFileName}
        entryContent={contentBody}
        files={allFiles}
        initialPath={previewPath}
        onClose={() => setPreviewOpen(false)}
      />

      {/* 참고 파일 추가/편집 창 */}
      {isMobile ? (
        <BottomSheet
          id="builder-ref-editor-sheet"
          ref={editorSheetRef}
          material="solid"
          label="참고 파일 편집"
          onClose={() => setEditorState(null)}
        >
          <div className="max-h-[85dvh] overflow-y-auto">{editorFormNode}</div>
        </BottomSheet>
      ) : (
        <ModalDialog
          id="builder-ref-editor-modal"
          ref={editorModalRef}
          size="l"
          label="참고 파일 편집"
          onClose={() => setEditorState(null)}
        >
          {editorFormNode}
        </ModalDialog>
      )}

      {/* 참고 파일 삭제 확인 (AlertDialog) */}
      <AlertDialog
        id="builder-ref-delete-alert"
        ref={deleteAlertRef}
        label="참고 파일 삭제"
        describedBy="builder-ref-delete-desc"
        onClose={() => setDeleteTarget(null)}
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <h2 className="text-[16px] font-semibold text-normal m-0">
              참고 파일을 삭제할까요?
            </h2>
            <p id="builder-ref-delete-desc" className="text-[13px] text-quiet m-0 leading-[1.55]">
              {deleteTarget ? (
                <>
                  <span className="font-mono text-normal">{deleteTarget.relPath}</span> 파일이
                  플러그인에서 즉시 제거됩니다.
                </>
              ) : (
                "선택한 파일이 플러그인에서 즉시 제거됩니다."
              )}
            </p>
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button variant="outlined" size="m" onClick={() => setDeleteTarget(null)}>
              취소
            </Button>
            <Button
              color="danger"
              variant="filled"
              size="m"
              loading={deleteMutation.isPending}
              onClick={() => {
                if (deleteTarget) deleteMutation.mutate(deleteTarget.relPath);
              }}
            >
              삭제
            </Button>
          </div>
        </div>
      </AlertDialog>
    </div>
  );
}
