import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Spinner } from "@haekii-studio/ui-react";
import { resolveHostAssetUrl } from "@/shared/api/host-connection";
import type { ChatAttachmentView } from "@/shared/api/types";
import { fetchImageFiles, shareImageFiles, usesShareSheet } from "@/shared/lib/save-images";
import { useOverlayBackClose } from "@/shared/platform/overlay-back-stack";
import { isDesktopRuntime } from "@/shared/platform/runtime";
import { Icon, type IconName } from "@/shared/ui/icon";
import { SmoothImage } from "@/shared/ui/smooth-image";
import { formatFileSize } from "./file-utils";
import { useImageSave } from "./use-image-save";

export interface StagedUploadItem {
  localId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  previewUrl: string | null;
  status: "uploading" | "ready" | "error";
  error?: string;
  uploaded?: ChatAttachmentView;
}

interface AttachmentUploadQueueProps {
  items: ReadonlyArray<StagedUploadItem>;
  onRemove: (localId: string) => void;
  onAddMore?: () => void;
}

function fileIconForMime(mimeType: string, fileName: string): IconName {
  const lowerMime = mimeType.toLowerCase();
  const lowerName = fileName.toLowerCase();
  if (lowerMime.startsWith("image/")) return "image";
  if (lowerMime.startsWith("audio/")) return "play";
  if (lowerMime.includes("pdf") || lowerName.endsWith(".pdf")) return "paperclip";
  if (/\.(ts|tsx|js|jsx|json|yaml|yml|sql|sh|py|md)$/.test(lowerName)) return "code";
  return "file-text";
}

function formatAudioSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function buildDeterministicWave(seed: string, barCount = 26): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < barCount; i += 1) {
    h ^= i + 17;
    h = Math.imul(h, 16777619);
    const ratio = (h >>> 0) / 4294967295;
    bars.push(Math.round(24 + ratio * 72));
  }
  return bars;
}

function AudioAttachmentPillRow({ file }: { file: ChatAttachmentView }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const bars = useMemo(() => buildDeterministicWave(file.id || file.fileName), [file.id, file.fileName]);
  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play().catch(() => undefined);
    } else {
      audio.pause();
    }
  };

  const handleSeek = (ratio: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
    audio.currentTime = ratio * audio.duration;
    setCurrentTime(audio.currentTime);
  };

  return (
    <div className="cowork-att-pill-frame">
      <div className="cowork-att-row cowork-att-audio-row">
        <audio
          ref={audioRef}
          src={resolveHostAssetUrl(file.url)}
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setCurrentTime(0);
          }}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        />
        <span className="cowork-att-type-icon" aria-hidden="true">
          <Icon name="play" variant="duotone" size={14} />
        </span>
        <span className="cowork-att-time cowork-tabular">{formatAudioSeconds(currentTime)}</span>
        <div
          className="cowork-att-wave"
          role="slider"
          aria-label={`${file.fileName} 재생 위치`}
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width > 0) {
              handleSeek(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)));
            }
          }}
        >
          {bars.map((heightPct, idx) => {
            const played = idx / bars.length <= progress;
            return (
              <span
                key={idx}
                className="cowork-att-wave-bar"
                data-played={played ? "" : undefined}
                style={{ height: `${heightPct}%` }}
              />
            );
          })}
        </div>
        <span className="cowork-att-time cowork-tabular">
          {duration > 0 ? formatAudioSeconds(duration) : formatFileSize(file.sizeBytes)}
        </span>
        <button
          type="button"
          className="cowork-att-play-btn"
          aria-label={playing ? "일시정지" : "재생"}
          onClick={togglePlay}
        >
          <Icon name={playing ? "pause" : "play"} size={14} />
        </button>
        <span className="cowork-att-sep" aria-hidden="true" />
        <a
          href={resolveHostAssetUrl(file.url)}
          download={file.fileName}
          className="cowork-att-icon-btn"
          aria-label={`${file.fileName} 다운로드`}
        >
          <Icon name="download" size={14} />
        </a>
      </div>
    </div>
  );
}

/**
 * 메시지·문서 입력기 하단의 고품질 첨부 대기 목록.
 * - 일반 파일: 이중 베젤 알약 행(아이콘 · 파일명 · 크기 · 제거 버튼 분리)
 * - 이미지: 정사각 라운드 썸네일 스트립(용량 배지 + 코너 제거 × + 추가 타일)
 */
export function AttachmentUploadQueue({
  items,
  onRemove,
  onAddMore,
}: AttachmentUploadQueueProps) {
  if (items.length === 0) return null;

  const imageItems = items.filter((item) => Boolean(item.previewUrl));
  const fileItems = items.filter((item) => !item.previewUrl);

  return (
    <div className="cowork-att-queue" aria-label="첨부 대기 파일">
      {fileItems.length > 0 ? (
        <div className="cowork-att-rows">
          {fileItems.map((item) => (
            <div key={item.localId} className="cowork-att-pill-frame" data-status={item.status}>
              <div className="cowork-att-row">
                <span className="cowork-att-type-icon" aria-hidden="true">
                  <Icon name={fileIconForMime(item.mimeType, item.fileName)} size={15} />
                </span>
                <span className="cowork-att-name" title={item.fileName}>
                  {item.fileName}
                </span>
                <span className="cowork-att-size cowork-tabular">
                  {item.status === "uploading"
                    ? "업로드 중..."
                    : item.status === "error"
                      ? item.error ?? "업로드 실패"
                      : formatFileSize(item.sizeBytes)}
                </span>
                {item.status === "uploading" ? <Spinner size="s" label="업로드 중" /> : null}
                <span className="cowork-att-sep" aria-hidden="true" />
                <button
                  type="button"
                  className="cowork-att-icon-btn"
                  aria-label={`${item.fileName} 첨부 취소`}
                  onClick={() => onRemove(item.localId)}
                >
                  <Icon name="close" size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {imageItems.length > 0 ? (
        <div className="cowork-att-thumb-strip">
          {imageItems.map((item) => (
            <div key={item.localId} className="cowork-att-thumb-tile" data-status={item.status}>
              <img src={item.previewUrl!} alt={item.fileName} className="cowork-att-thumb-img" />
              <span className="cowork-att-thumb-badge cowork-tabular">
                {item.status === "uploading"
                  ? "업로드..."
                  : item.status === "error"
                    ? "실패"
                    : formatFileSize(item.sizeBytes)}
              </span>
              <button
                type="button"
                className="cowork-att-thumb-remove"
                aria-label={`${item.fileName} 첨부 취소`}
                onClick={() => onRemove(item.localId)}
              >
                <Icon name="close" size={11} />
              </button>
            </div>
          ))}
          {onAddMore ? (
            <button
              type="button"
              className="cowork-att-thumb-add"
              aria-label="이미지 더 추가"
              onClick={onAddMore}
            >
              <Icon name="plus" size={18} />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** 확대 보기에서 앞뒤로 넘겨 볼 이미지 묶음과 현재 위치 */
export interface ImageGallery {
  images: ReadonlyArray<ChatAttachmentView>;
  index: number;
  /** 같은 메시지의 이미지처럼 장수가 제한된 묶음에서만 전체 저장을 제공합니다. */
  canSaveAll?: boolean;
}

export type OnPreviewImage = (gallery: ImageGallery) => void;

/** 이미지 묶음 아래의 전체 저장 행 */
function ImageSaveAllRow({ images }: { images: ReadonlyArray<ChatAttachmentView> }) {
  const { state, save } = useImageSave(images);
  const running = state.status === "running";
  const totalBytes = images.reduce((sum, image) => sum + image.sizeBytes, 0);

  return (
    <div
      className="cowork-att-pill-frame cowork-att-save-all"
      data-status={state.status === "error" ? "error" : undefined}
    >
      <button
        type="button"
        className="cowork-att-row cowork-att-row-link"
        aria-disabled={running}
        onClick={save}
      >
        <span className="cowork-att-type-icon" aria-hidden="true">
          <Icon name="image" variant="duotone" size={15} />
        </span>
        <span className="cowork-att-name">
          {running
            ? "이미지를 받는 중"
            : state.status === "error"
              ? "저장하지 못했어요. 다시 시도"
              : state.status === "ready"
                ? "준비됐어요. 눌러서 저장"
                : `이미지 ${images.length}장 모두 저장`}
        </span>
        <span className="cowork-att-size cowork-tabular">
          {running ? `${state.done} / ${images.length}` : formatFileSize(totalBytes)}
        </span>
        <span className="cowork-att-sep" aria-hidden="true" />
        <span className="cowork-att-icon-btn" aria-hidden="true">
          {running ? <Spinner size="s" label="받는 중" /> : <Icon name="download" size={14} />}
        </span>
      </button>
    </div>
  );
}

interface AttachmentCardListProps {
  attachments: ReadonlyArray<ChatAttachmentView>;
  onPreviewImage?: OnPreviewImage;
}

export function AttachmentCardList({ attachments, onPreviewImage }: AttachmentCardListProps) {
  if (attachments.length === 0) return null;

  const images = attachments.filter((a) => a.isImage);
  const audios = attachments.filter((a) => !a.isImage && a.mimeType.toLowerCase().startsWith("audio/"));
  const files = attachments.filter((a) => !a.isImage && !a.mimeType.toLowerCase().startsWith("audio/"));

  return (
    <div className="cowork-attach-list">
      {images.length > 0 ? (
        <div className="cowork-attach-img-grid" data-count={Math.min(images.length, 3)}>
          {images.map((img, index) => {
            const thumbSrc = img.thumbnailUrl ?? img.url;
            return (
              <button
                key={img.id}
                type="button"
                className="cowork-attach-img-btn"
                onClick={() => onPreviewImage?.({ images, index, canSaveAll: true })}
                aria-label={`${img.fileName} 크게 보기`}
              >
                <SmoothImage
                  src={thumbSrc}
                  fallbackSrc={img.thumbnailUrl ? img.url : undefined}
                  alt={img.fileName}
                  width={img.width}
                  height={img.height}
                  dominantColor={img.dominantColor}
                  className="cowork-attach-img-frame"
                />
                <span className="cowork-att-thumb-badge cowork-tabular">
                  {formatFileSize(img.sizeBytes)}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
      {images.length > 1 ? <ImageSaveAllRow images={images} /> : null}

      {audios.length > 0 ? (
        <div className="cowork-att-rows">
          {audios.map((audio) => (
            <AudioAttachmentPillRow key={audio.id} file={audio} />
          ))}
        </div>
      ) : null}

      {files.length > 0 ? (
        <div className="cowork-att-rows">
          {files.map((file) => (
            <div key={file.id} className="cowork-att-pill-frame">
              <a
                href={resolveHostAssetUrl(file.url)}
                download={file.fileName}
                className="cowork-att-row cowork-att-row-link"
              >
                <span className="cowork-att-type-icon" aria-hidden="true">
                  <Icon name={fileIconForMime(file.mimeType, file.fileName)} variant="duotone" size={15} />
                </span>
                <span className="cowork-att-name" title={file.fileName}>
                  {file.fileName}
                </span>
                <span className="cowork-att-size cowork-tabular">{formatFileSize(file.sizeBytes)}</span>
                <span className="cowork-att-sep" aria-hidden="true" />
                <span className="cowork-att-icon-btn" aria-hidden="true">
                  <Icon name="download" size={14} />
                </span>
              </a>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** 확대 보기의 저장 캡슐. 데스크톱은 상단 닫기 버튼 옆, 모바일은 하단 가운데에 놓입니다. */
function LightboxSaveCapsule({ gallery }: { gallery: ImageGallery }) {
  const { images, index } = gallery;
  const single = useMemo(() => images.slice(index, index + 1), [images, index]);
  const one = useImageSave(single);
  const all = useImageSave(images);
  const [sharingOs, setSharingOs] = useState(false);
  const attachment = images[index];
  if (!attachment) return null;
  const canSaveAll = Boolean(gallery.canSaveAll) && images.length > 1;
  const showOsShareBtn =
    !isDesktopRuntime() &&
    !usesShareSheet() &&
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function";

  const handleOsShare = async () => {
    if (sharingOs) return;
    setSharingOs(true);
    try {
      const files = await fetchImageFiles(
        [
          {
            url: resolveHostAssetUrl(attachment.url),
            fileName: attachment.fileName,
            mimeType: attachment.mimeType,
          },
        ],
        () => {},
      );
      await shareImageFiles(files);
    } catch {
      // 공유 취소 또는 미지원 파일은 조용히 무시합니다.
    } finally {
      setSharingOs(false);
    }
  };

  return (
    <div className="cowork-liquid-glass-capsule cowork-lightbox-actions">
      <a
        href={resolveHostAssetUrl(attachment.url)}
        download={attachment.fileName}
        aria-label={`${attachment.fileName} 저장`}
        onClick={(e) => {
          if (!usesShareSheet()) return;
          e.preventDefault();
          one.save();
        }}
      >
        {one.state.status === "running" ? (
          <Spinner size="s" label="받는 중" />
        ) : (
          <Icon name="download" size={15} />
        )}
        <span>
          {one.state.status === "ready" ? "눌러서 저장" : canSaveAll ? "이 이미지" : "저장"}
        </span>
      </a>
      {showOsShareBtn ? (
        <>
          <span className="cowork-att-sep" aria-hidden="true" />
          <button
            type="button"
            className="cowork-lightbox-save-all"
            aria-label={`${attachment.fileName} 공유`}
            aria-disabled={sharingOs}
            onClick={() => void handleOsShare()}
          >
            {sharingOs ? <Spinner size="s" label="준비 중" /> : <Icon name="external-link" size={14} />}
            <span>공유</span>
          </button>
        </>
      ) : null}
      {canSaveAll ? (
        <>
          <span className="cowork-att-sep" aria-hidden="true" />
          <button
            type="button"
            className="cowork-lightbox-save-all cowork-tabular"
            aria-label={`이미지 ${images.length}장 모두 저장`}
            aria-disabled={all.state.status === "running"}
            onClick={all.save}
          >
            {all.state.status === "running" ? (
              <>
                <Spinner size="s" label="받는 중" />
                <span>
                  {all.state.done} / {images.length}
                </span>
              </>
            ) : (
              <span>{all.state.status === "ready" ? "눌러서 저장" : `${images.length}장 모두`}</span>
            )}
          </button>
        </>
      ) : null}
    </div>
  );
}

interface ImageLightboxProps {
  gallery: ImageGallery | null;
  onNavigate: OnPreviewImage;
  onClose: () => void;
}

/**
 * 이미지 확대 보기.
 * 묶음에 이미지가 2장 이상이면 좌우 방향키와 이전 · 다음 버튼으로 넘기며, 양 끝에서는 순환하지 않고 멈춥니다.
 */
export function ImageLightbox({ gallery, onNavigate, onClose }: ImageLightboxProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const isOpen = gallery !== null;

  useOverlayBackClose(isOpen, onClose);

  // 방향키 · Enter가 뒤쪽 화면의 썸네일이나 입력창에 전달되지 않도록 열릴 때 초점을 옮기고, 닫히면 되돌립니다.
  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement;
    dialogRef.current?.focus({ preventScroll: true });
    return () => {
      if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true });
    };
  }, [isOpen]);

  const goTo = useCallback(
    (index: number) => {
      if (!gallery || index < 0 || index >= gallery.images.length) return;
      onNavigate({ ...gallery, index });
    },
    [gallery, onNavigate],
  );

  useEffect(() => {
    if (!gallery) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      // Alt+← 같은 브라우저 · OS 단축키는 가로채지 않습니다.
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      goTo(gallery.index + (e.key === "ArrowLeft" ? -1 : 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [gallery, goTo, onClose]);

  const attachment = gallery?.images[gallery.index];
  if (!gallery || !attachment) return null;

  const { images, index } = gallery;
  const hasMultiple = images.length > 1;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="cowork-lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={attachment.fileName}
      onClick={onClose}
    >
      <div className="cowork-lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <div className="cowork-lightbox-meta">
          <strong>{attachment.fileName}</strong>
          <span className="cowork-tabular">
            {hasMultiple ? (
              <>
                <span aria-live="polite">
                  {index + 1} / {images.length}
                </span>
                {" · "}
              </>
            ) : null}
            {formatFileSize(attachment.sizeBytes)}
          </span>
        </div>
        <LightboxSaveCapsule gallery={gallery} />
        <button
          type="button"
          className="cowork-liquid-glass-btn shrink-0"
          aria-label="닫기"
          onClick={onClose}
        >
          <Icon name="close" size={17} />
        </button>
      </div>
      <div className="cowork-lightbox-stage" onClick={(e) => e.stopPropagation()}>
        <SmoothImage
          key={attachment.id}
          src={attachment.displayUrl ?? attachment.url}
          fallbackSrc={attachment.displayUrl ? attachment.url : undefined}
          alt={attachment.fileName}
          width={attachment.width}
          height={attachment.height}
          dominantColor={attachment.dominantColor}
          fit="contain"
          loading="eager"
          className="cowork-lightbox-img-frame"
          imgClassName="cowork-lightbox-img"
        />
        {hasMultiple ? (
          <>
            {/* 양 끝에서도 키보드 초점을 잃지 않도록 disabled 대신 aria-disabled를 씁니다. */}
            <button
              type="button"
              className="cowork-liquid-glass-btn cowork-lightbox-nav"
              data-side="prev"
              aria-label="이전 이미지"
              aria-disabled={index === 0}
              onClick={() => goTo(index - 1)}
            >
              <Icon name="chevron-left" size={17} />
            </button>
            <button
              type="button"
              className="cowork-liquid-glass-btn cowork-lightbox-nav"
              data-side="next"
              aria-label="다음 이미지"
              aria-disabled={index === images.length - 1}
              onClick={() => goTo(index + 1)}
            >
              <Icon name="chevron-right" size={17} />
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}
