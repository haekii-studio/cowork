import { useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { Icon } from "@/shared/ui/icon";

interface FileDropzoneProps {
  readonly title?: string;
  readonly description?: string;
  readonly accept?: string;
  readonly multiple?: boolean;
  readonly disabled?: boolean;
  readonly busy?: boolean;
  readonly compact?: boolean;
  readonly onFilesSelected: (files: FileList) => void;
}

/**
 * 이중 베젤(Double-Bezel) + 점선 드롭 캔버스 규격의 공용 파일 첨부 영역.
 * Haekii UI 시맨틱 토큰(--hkui-sys-*)만으로 구성해 라이트·다크·테마에 자동 대응합니다.
 */
export function FileDropzone({
  title = "파일을 여기로 끌어다 놓거나 클릭해 선택하세요",
  description = "문서 · 이미지 · 오디오 지원 · 최대 24MB",
  accept,
  multiple = true,
  disabled = false,
  busy = false,
  compact = false,
  onFilesSelected,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const openPicker = () => {
    if (disabled || busy) return;
    inputRef.current?.click();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openPicker();
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!disabled && !busy) setDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (disabled || busy) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onFilesSelected(e.dataTransfer.files);
    }
  };

  return (
    <div
      className="fellow-dropzone-bezel"
      data-dragging={dragging ? "" : undefined}
      data-compact={compact ? "" : undefined}
      data-disabled={disabled || busy ? "" : undefined}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        hidden
        disabled={disabled || busy}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onFilesSelected(e.target.files);
          }
          e.target.value = "";
        }}
      />
      <div
        role="button"
        tabIndex={disabled || busy ? -1 : 0}
        aria-disabled={disabled || busy}
        className="fellow-dropzone-inner"
        onClick={openPicker}
        onKeyDown={handleKeyDown}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <span className="fellow-dropzone-icon" aria-hidden="true">
          <Icon name="upload" variant="duotone" size={compact ? 18 : 22} />
        </span>
        <div className="fellow-dropzone-copy">
          <strong className="fellow-dropzone-title">
            {busy ? "파일을 처리하는 중..." : title}
          </strong>
          <span className="fellow-dropzone-desc">{description}</span>
        </div>
      </div>
    </div>
  );
}
