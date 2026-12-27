import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Field,
  ModalDialog,
  Select,
  Spinner,
  Switch,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { FileDropzone } from "@/shared/ui/file-dropzone";
import { Icon } from "@/shared/ui/icon";
const CoworkRichDocument = lazy(() =>
  import("@/shared/ui/rich-editor/cowork-rich-document").then((m) => ({
    default: m.CoworkRichDocument,
  })),
);
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  FeedLinkPreview,
  FeedMediaAttachment,
  FeedVisibility,
  ProjectView,
} from "@/shared/api/types";

interface FeedComposerModalProps {
  open: boolean;
  isAdmin: boolean;
  projects: readonly ProjectView[];
  onClose: () => void;
}

const ALLOWED_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const ENTITY_KEY_REGEX = /^(?:infra|secret|product|policy|role|glossary|hr)\.[a-z0-9.-]+$/;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("이미지 파일을 읽지 못했습니다."));
    reader.readAsDataURL(file);
  });
}

export function FeedComposerModal({ open, isAdmin, projects, onClose }: FeedComposerModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const toast = useToast();

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [postKind, setPostKind] = useState<"post" | "announcement">("post");
  const [visibility, setVisibility] = useState<FeedVisibility>("org");
  const [projectId, setProjectId] = useState("");
  const [pinned, setPinned] = useState(false);

  const [media, setMedia] = useState<FeedMediaAttachment[]>([]);
  const [linkPreviews, setLinkPreviews] = useState<FeedLinkPreview[]>([]);
  const [linkUrlInput, setLinkUrlInput] = useState("");
  const [entityRefInput, setEntityRefInput] = useState("");
  const [entityRefs, setEntityRefs] = useState<string[]>([]);
  const [tagsInput, setTagsInput] = useState("");

  const ontologyOptionsQuery = useQuery({
    queryKey: coworkQueryKeys.ontologyList({ size: 25 }),
    queryFn: () => coworkApi.ontology.list({ size: 25 }),
    enabled: open,
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const resetForm = () => {
    setTitle("");
    setBody("");
    setPostKind("post");
    setVisibility("org");
    setProjectId("");
    setPinned(false);
    setMedia([]);
    setLinkPreviews([]);
    setLinkUrlInput("");
    setEntityRefInput("");
    setEntityRefs([]);
    setTagsInput("");
  };

  const handleClose = () => {
    onClose();
  };

  const uploadMutation = useMutation({
    mutationFn: (payload: {
      mimeType: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
      dataBase64: string;
      alt: string;
    }) =>
      coworkApi.feed
        .uploadMedia({ mimeType: payload.mimeType, dataBase64: payload.dataBase64 })
        .then((res) => ({ ...res, alt: payload.alt })),
    onSuccess: (uploaded) => {
      setMedia((prev) =>
        [
          ...prev,
          { url: uploaded.url, alt: uploaded.alt, mimeType: uploaded.mimeType },
        ].slice(0, 4),
      );
      toast.show({ title: "이미지를 첨부했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: "이미지 업로드 실패",
        description:
          err instanceof ProblemDetailsError ? err.message : "이미지 업로드 중 오류가 발생했습니다.",
        color: "danger",
      });
    },
  });

  const linkPreviewMutation = useMutation({
    mutationFn: (url: string) => coworkApi.feed.linkPreview(url),
    onSuccess: (preview) => {
      setLinkPreviews((prev) => {
        if (prev.some((item) => item.url === preview.url)) return prev;
        return [...prev, preview].slice(0, 3);
      });
      setLinkUrlInput("");
    },
    onError: (err) => {
      toast.show({
        title: "링크 정보를 불러오지 못했습니다",
        description:
          err instanceof ProblemDetailsError
            ? err.message
            : "입력한 주소의 미리보기 정보를 가져올 수 없습니다.",
        color: "danger",
      });
    },
  });

  const createMutation = useMutation({
    mutationFn: () => {
      const parsedTags = tagsInput
        .split(",")
        .map((t) => t.trim().replace(/^#/, "").toLowerCase())
        .filter((t) => t.length > 0 && t.length <= 32);

      return coworkApi.feed.create({
        title: title.trim() || undefined,
        body: body.trim(),
        postKind,
        visibility,
        projectId: visibility === "project" ? projectId || null : null,
        media,
        linkPreviews,
        entityRefs,
        tags: parsedTags,
        pinned: isAdmin ? pinned : false,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: coworkQueryKeys.feedRoot });
      toast.show({ title: "피드에 게시물을 등록했습니다.", color: "success" });
      resetForm();
      onClose();
    },
    onError: (err) => {
      toast.show({
        title: "게시물 등록 실패",
        description:
          err instanceof ProblemDetailsError ? err.message : "입력 값을 다시 확인해 주세요.",
        color: "danger",
      });
    },
  });

  const handleFilesSelected = async (files: FileList) => {
    const remaining = Math.max(0, 4 - media.length);
    if (remaining === 0) {
      toast.show({
        title: "이미지는 최대 4장까지 첨부할 수 있습니다.",
        color: "warning",
      });
      return;
    }

    const picked = Array.from(files).slice(0, remaining);
    for (const file of picked) {
      if (!ALLOWED_IMAGE_MIMES.has(file.type)) {
        toast.show({
          title: "지원하지 않는 형식",
          description: "PNG, JPEG, WebP, GIF 이미지만 첨부할 수 있습니다.",
          color: "warning",
        });
        continue;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        toast.show({
          title: "파일 크기 초과",
          description: "이미지는 파일당 4MB 이하만 업로드할 수 있습니다.",
          color: "warning",
        });
        continue;
      }

      try {
        const dataUrl = await readFileAsDataUrl(file);
        uploadMutation.mutate({
          mimeType: file.type as "image/png" | "image/jpeg" | "image/webp" | "image/gif",
          dataBase64: dataUrl,
          alt: file.name.replace(/\.[^.]+$/, ""),
        });
      } catch {
        toast.show({ title: "이미지 파일을 읽지 못했습니다.", color: "danger" });
      }
    }
  };

  const handleAddEntityRef = () => {
    const normalized = entityRefInput.trim().toLowerCase();
    if (!normalized) return;
    if (!ENTITY_KEY_REGEX.test(normalized)) {
      toast.show({
        title: "지식 ID 형식을 확인해 주세요",
        description: "예: product.sample-app, infra.domain.example, policy.no-secrets-in-git",
        color: "warning",
      });
      return;
    }
    if (!entityRefs.includes(normalized)) {
      setEntityRefs((prev) => [...prev, normalized].slice(0, 12));
    }
    setEntityRefInput("");
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!body.trim()) {
      toast.show({ title: "본문을 입력해 주세요.", color: "warning" });
      return;
    }
    if (visibility === "project" && !projectId) {
      toast.show({ title: "대상 프로젝트를 선택해 주세요.", color: "warning" });
      return;
    }
    createMutation.mutate();
  };

  return (
    <ModalDialog
      id="cowork-feed-composer"
      ref={dialogRef}
      size="l"
      label="새 피드 게시물 작성"
      onClose={handleClose}
    >
      <form className="cowork-dialog-content" onSubmit={handleSubmit}>
        <div className="cowork-row-between">
          <div className="cowork-row" style={{ gap: "var(--hkui-sys-space-xs)" }}>
            <Select
              variant="filled"
              size="s"
              aria-label="게시물 유형"
              value={postKind}
              onChange={(e) => setPostKind(e.target.value as "post" | "announcement")}
            >
              <option value="post">팀 소식</option>
              {isAdmin ? <option value="announcement">전사 공지</option> : null}
            </Select>

            <Select
              variant="filled"
              size="s"
              aria-label="공개 범위"
              value={visibility}
              onChange={(e) => {
                const next = e.target.value as FeedVisibility;
                setVisibility(next);
                if (next !== "project") setProjectId("");
              }}
            >
              <option value="org">전사 공개</option>
              <option value="project">프로젝트 한정</option>
              {isAdmin ? <option value="admin_only">운영자 전용</option> : null}
            </Select>

            {visibility === "project" ? (
              <Select
                variant="filled"
                size="s"
                aria-label="대상 프로젝트"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                required
              >
                <option value="">프로젝트 선택...</option>
                {projects.map((proj) => (
                  <option key={proj.id} value={proj.id}>
                    {proj.name}
                  </option>
                ))}
              </Select>
            ) : null}
          </div>
          <Button type="button" variant="plain" size="xs" aria-label="닫기" onClick={handleClose}>
            <Icon name="close" size={16} />
          </Button>
        </div>

        <div className="cowork-stack-xs">
          <TextField
            variant="plain"
            size="l"
            className="cowork-linear-title-field"
            aria-label="제목 (선택)"
            maxLength={160}
            placeholder="제목 (선택)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />

          {open ? (
            <Suspense
              fallback={
                <div className="py-6 flex justify-center">
                  <Spinner size="s" label="편집기 불러오는 중" />
                </div>
              }
            >
              <CoworkRichDocument
                editable
                value={body}
                onChangeMarkdown={setBody}
                minHeight={160}
                placeholder="팀과 공유할 소식, 의사결정, 점검 결과를 작성해 주세요... ('/'로 제목·체크리스트·표 삽입)"
              />
            </Suspense>
          ) : null}
        </div>

        {/* 이미지 첨부 (이중 베젤 드롭존 + 정사각 라운드 썸네일 스트립) */}
        <div className="cowork-stack-xs">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            style={{ display: "none" }}
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                void handleFilesSelected(e.target.files);
              }
              e.target.value = "";
            }}
          />

          {media.length === 0 ? (
            <FileDropzone
              compact
              title="이미지를 끌어다 놓거나 클릭해 첨부하세요"
              description="PNG · JPEG · WebP · GIF · 최대 4장 (장당 4MB)"
              accept="image/png,image/jpeg,image/webp,image/gif"
              busy={uploadMutation.isPending}
              onFilesSelected={(files) => void handleFilesSelected(files)}
            />
          ) : (
            <div className="cowork-att-thumb-strip">
              {media.map((item, idx) => (
                <div key={`${item.url}-${idx}`} className="cowork-att-thumb-tile">
                  <img
                    src={item.url}
                    alt={item.alt || "첨부 미리보기"}
                    className="cowork-att-thumb-img"
                  />
                  <button
                    type="button"
                    className="cowork-att-thumb-remove"
                    aria-label="이미지 제거"
                    onClick={() => setMedia((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <Icon name="close" size={11} />
                  </button>
                </div>
              ))}
              {media.length < 4 ? (
                <button
                  type="button"
                  className="cowork-att-thumb-add"
                  aria-label="이미지 더 추가"
                  disabled={uploadMutation.isPending}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploadMutation.isPending ? (
                    <Spinner size="s" label="업로드 중" />
                  ) : (
                    <Icon name="plus" size={18} />
                  )}
                </button>
              ) : null}
            </div>
          )}
        </div>

        {/* 링크 프리뷰 · 관련 지식 · 태그 (선택 고급 옵션) */}
        <details className="cowork-details-disclosure">
          <summary>
            링크 · 관련 지식 · 태그 추가 (선택
            {linkPreviews.length + entityRefs.length > 0
              ? ` · ${linkPreviews.length + entityRefs.length}건 연결됨`
              : ""}
            )
          </summary>

          <div className="cowork-stack-m">
            <div className="cowork-stack-xs">
              <div className="cowork-row">
                <div style={{ flex: 1, minWidth: "200px" }}>
                  <TextField
                    variant="filled"
                    size="s"
                    aria-label="링크 URL"
                    placeholder="https://... 공유할 링크 주소 추가 (최대 3개)"
                    start={<Icon name="link" size={15} />}
                    value={linkUrlInput}
                    onChange={(e) => setLinkUrlInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (linkUrlInput.trim() && linkPreviews.length < 3) {
                          linkPreviewMutation.mutate(linkUrlInput.trim());
                        }
                      }
                    }}
                  />
                </div>
                <Button
                  type="button"
                  variant="filled"
                  size="s"
                  disabled={
                    !linkUrlInput.trim() || linkPreviews.length >= 3 || linkPreviewMutation.isPending
                  }
                  onClick={() => linkPreviewMutation.mutate(linkUrlInput.trim())}
                >
                  {linkPreviewMutation.isPending ? "불러오는 중..." : "링크 추가"}
                </Button>
              </div>

              {linkPreviews.length > 0 ? (
                <div className="cowork-stack-xs">
                  {linkPreviews.map((preview) => (
                    <div key={preview.url} className="cowork-row-between">
                      <span className="cowork-muted" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                        <strong>{preview.title}</strong> ({preview.hostname})
                      </span>
                      <Button
                        type="button"
                        variant="plain"
                        size="xs"
                        aria-label="링크 제거"
                        onClick={() =>
                          setLinkPreviews((prev) => prev.filter((item) => item.url !== preview.url))
                        }
                      >
                        <Icon name="close" size={14} />
                      </Button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="cowork-composer-grid">
              <div className="cowork-stack-xs">
                <Field label="관련 지식 연결">
                  <div className="cowork-row">
                    <div style={{ flex: 1, minWidth: "150px" }}>
                      <TextField
                        variant="filled"
                        size="s"
                        list="cowork-ontology-entity-keys"
                        placeholder="예: product.sample-app"
                        value={entityRefInput}
                        onChange={(e) => setEntityRefInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleAddEntityRef();
                          }
                        }}
                      />
                      <datalist id="cowork-ontology-entity-keys">
                        {(ontologyOptionsQuery.data?.items ?? []).map((item) => (
                          <option key={item.entityKey} value={item.entityKey}>
                            {item.title}
                          </option>
                        ))}
                      </datalist>
                    </div>
                    <Button type="button" variant="filled" size="s" onClick={handleAddEntityRef}>
                      추가
                    </Button>
                  </div>
                </Field>
                {entityRefs.length > 0 ? (
                  <div className="cowork-feed-chips">
                    {entityRefs.map((ref) => (
                      <Badge key={ref} color="brand" variant="outlined" size="xs">
                        <span className="cowork-mono">{ref}</span>
                        <button
                          type="button"
                          aria-label={`${ref} 제거`}
                          className="hover:opacity-70 active:opacity-50 transition-opacity cursor-pointer"
                          style={{
                            border: 0,
                            background: "transparent",
                            color: "inherit",
                            cursor: "pointer",
                            padding: "0 0 0 4px",
                          }}
                          onClick={() => setEntityRefs((prev) => prev.filter((item) => item !== ref))}
                        >
                          ×
                        </button>
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>

              <Field label="태그 (쉼표로 구분)">
                <TextField
                  variant="filled"
                  size="s"
                  placeholder="release, governance, daily"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                />
              </Field>
            </div>
          </div>
        </details>

        <div className="cowork-linear-footer">
          <div className="cowork-row">
            <Button
              type="button"
              variant="filled"
              size="xs"
              disabled={media.length >= 4 || uploadMutation.isPending}
              start={
                uploadMutation.isPending ? (
                  <Spinner size="s" label="업로드 중" />
                ) : (
                  <Icon name="image" size={14} />
                )
              }
              onClick={() => fileInputRef.current?.click()}
            >
              이미지 {media.length > 0 ? `(${media.length}/4)` : ""}
            </Button>
            {isAdmin ? (
              <label className="cowork-switch-label">
                <Switch
                  size="s"
                  checked={pinned}
                  onChange={(e) => setPinned(e.target.checked)}
                />
                <span>상단 고정</span>
              </label>
            ) : null}
          </div>

          <div className="cowork-row">
            <Button type="button" variant="plain" size="s" onClick={handleClose}>
              취소
            </Button>
            <Button
              type="submit"
              color="brand"
              variant="accent"
              size="s"
              disabled={createMutation.isPending}
              start={<Icon name="check" size={15} />}
            >
              {createMutation.isPending ? "등록 중..." : "게시하기"}
            </Button>
          </div>
        </div>
      </form>
    </ModalDialog>
  );
}
