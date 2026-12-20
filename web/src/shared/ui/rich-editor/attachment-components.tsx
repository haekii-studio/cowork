import { useEffect } from "react";
import { Button, Spinner } from "@haekii-studio/ui-react";
import type { ChatAttachmentView } from "@/shared/api/types";
import { Icon } from "@/shared/ui/icon";
import { SmoothImage } from "@/shared/ui/smooth-image";
import { formatFileSize } from "./editor-utils";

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
}

export function AttachmentUploadQueue({ items, onRemove }: AttachmentUploadQueueProps) {
  if (items.length === 0) return null;

  return (
    <div className="den-attach-queue" aria-label="첨부 대기 파일">
      {items.map((item) => (
        <div key={item.localId} className="den-attach-chip" data-status={item.status}>
          {item.previewUrl ? (
            <img src={item.previewUrl} alt={item.fileName} className="den-attach-chip-thumb" />
          ) : (
            <span className="den-attach-chip-icon" aria-hidden="true">
              <Icon name="file-text" size={16} />
            </span>
          )}
          <div className="den-attach-chip-meta">
            <span className="den-attach-chip-name" title={item.fileName}>
              {item.fileName}
            </span>
            <span className="den-attach-chip-sub">
              {item.status === "uploading"
                ? "업로드 중..."
                : item.status === "error"
                  ? item.error ?? "업로드 실패"
                  : formatFileSize(item.sizeBytes)}
            </span>
          </div>
          {item.status === "uploading" ? <Spinner size="s" label="업로드 중" /> : null}
          <button
            type="button"
            className="den-attach-chip-remove"
            aria-label={`${item.fileName} 첨부 취소`}
            onClick={() => onRemove(item.localId)}
          >
            <Icon name="close" size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}

interface AttachmentCardListProps {
  attachments: ReadonlyArray<ChatAttachmentView>;
  onPreviewImage?: (attachment: ChatAttachmentView) => void;
}

export function AttachmentCardList({ attachments, onPreviewImage }: AttachmentCardListProps) {
  if (attachments.length === 0) return null;

  const images = attachments.filter((a) => a.isImage);
  const files = attachments.filter((a) => !a.isImage);

  return (
    <div className="den-attach-list">
      {images.length > 0 ? (
        <div className="den-attach-img-grid" data-count={Math.min(images.length, 3)}>
          {images.map((img) => {
            const thumbSrc = img.thumbnailUrl ?? img.url;
            return (
              <button
                key={img.id}
                type="button"
                className="den-attach-img-btn"
                onClick={() => onPreviewImage?.(img)}
                aria-label={`${img.fileName} 크게 보기`}
              >
                <SmoothImage
                  src={thumbSrc}
                  fallbackSrc={img.thumbnailUrl ? img.url : undefined}
                  alt={img.fileName}
                  width={img.width}
                  height={img.height}
                  dominantColor={img.dominantColor}
                  className="den-attach-img-frame"
                />
              </button>
            );
          })}
        </div>
      ) : null}

      {files.length > 0 ? (
        <div className="den-attach-file-list">
          {files.map((file) => (
            <a
              key={file.id}
              href={file.url}
              download={file.fileName}
              className="den-attach-file-card"
            >
              <span className="den-attach-file-icon" aria-hidden="true">
                <Icon name="file-text" variant="duotone" size={18} />
              </span>
              <span className="den-attach-file-meta">
                <span className="den-attach-file-name">{file.fileName}</span>
                <span className="den-attach-file-size">{formatFileSize(file.sizeBytes)}</span>
              </span>
              <span className="den-attach-file-dl" aria-hidden="true">
                <Icon name="download" size={15} />
              </span>
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}

interface ImageLightboxProps {
  attachment: ChatAttachmentView | null;
  onClose: () => void;
}

export function ImageLightbox({ attachment, onClose }: ImageLightboxProps) {
  useEffect(() => {
    if (!attachment) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [attachment, onClose]);

  if (!attachment) return null;

  return (
    <div
      className="den-lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={attachment.fileName}
      onClick={onClose}
    >
      <div className="den-lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <div className="den-lightbox-meta">
          <strong>{attachment.fileName}</strong>
          <span>{formatFileSize(attachment.sizeBytes)}</span>
        </div>
        <div className="den-row" style={{ gap: "6px" }}>
          <Button
            variant="outlined"
            size="s"
            start={<Icon name="download" size={14} />}
            render={<a href={attachment.url} download={attachment.fileName} />}
          >
            다운로드
          </Button>
          <Button variant="plain" size="s" aria-label="닫기" onClick={onClose}>
            <Icon name="close" size={18} />
          </Button>
        </div>
      </div>
      <div className="den-lightbox-stage" onClick={(e) => e.stopPropagation()}>
        <SmoothImage
          src={attachment.displayUrl ?? attachment.url}
          fallbackSrc={attachment.displayUrl ? attachment.url : undefined}
          alt={attachment.fileName}
          width={attachment.width}
          height={attachment.height}
          dominantColor={attachment.dominantColor}
          fit="contain"
          loading="eager"
          className="den-lightbox-img-frame"
          imgClassName="den-lightbox-img"
        />
      </div>
    </div>
  );
}
