import { useEffect, useRef, useState, type ReactNode } from "react";
import { BottomSheet, ModalDialog } from "@haekii-studio/ui-react";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { Icon } from "@/shared/ui/icon";

export interface DestructiveConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  summary?: ReactNode;
  extraField?: ReactNode;
  confirmWord: "탈퇴" | "삭제" | "이전";
  confirmLabel: string;
  confirmDisabled?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/**
 * 되돌리기 어려운 파괴적 작업용 공용 확인 오버레이 (DESIGN.md §4).
 * 대상 이름 대신 범용 확인어("탈퇴" | "삭제") 텍스트 일치 시에만 위험 버튼(#DC2626)을 활성화합니다.
 */
export function DestructiveConfirmDialog({
  open,
  title,
  description,
  summary,
  extraField,
  confirmWord,
  confirmLabel,
  confirmDisabled = false,
  busy = false,
  onConfirm,
  onClose,
}: DestructiveConfirmDialogProps) {
  const isMobile = useIsMobile();
  const modalRef = useRef<HTMLDialogElement>(null);
  const sheetRef = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState("");
  const [prevOpen, setPrevOpen] = useState(open);

  if (prevOpen !== open) {
    setPrevOpen(open);
    if (!open && typed) {
      setTyped("");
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

  const handleClose = () => {
    setTyped("");
    onClose();
  };

  const matched = typed.trim() === confirmWord;
  const particle = confirmWord === "이전" ? "을" : "를";

  const body = (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal">
          {title}
        </h2>
        <button
          type="button"
          aria-label="닫기"
          onClick={handleClose}
          className="w-8 h-8 rounded-selector bg-surface-lowered text-quiet hover:text-normal inline-flex items-center justify-center shrink-0 transition-colors"
        >
          <Icon name="close" size={16} />
        </button>
      </div>

      {summary ? <div>{summary}</div> : null}

      <p className="text-[13.5px] leading-[1.6] text-quiet break-keep">{description}</p>

      {extraField ? <div>{extraField}</div> : null}

      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium text-normal">
          확인을 위해 <strong className="font-semibold text-danger">{confirmWord}</strong>{particle} 입력해 주세요
        </span>
        <input
          type="text"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={confirmWord}
          className="cowork-input"
          autoComplete="off"
          autoFocus={!isMobile}
        />
      </label>

      <div className="flex items-center justify-end gap-2">
        <button type="button" onClick={handleClose} className="cowork-btn-secondary h-10 px-4">
          취소
        </button>
        <button
          type="button"
          disabled={!matched || busy || confirmDisabled}
          onClick={onConfirm}
          className="inline-flex items-center justify-center h-10 px-4 rounded-field bg-danger text-danger-on-loud text-[13px] font-medium transition-opacity disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-90"
        >
          {busy ? "처리 중..." : confirmLabel}
        </button>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <BottomSheet
        id="cowork-destructive-sheet"
        ref={sheetRef}
        label={title}
        onClose={handleClose}
      >
        {body}
      </BottomSheet>
    );
  }

  return (
    <ModalDialog
      id="cowork-destructive-modal"
      ref={modalRef}
      label={title}
      onClose={handleClose}
    >
      {body}
    </ModalDialog>
  );
}
