import { useEffect, useRef, type ReactNode } from "react";
import { AlertDialog, Button } from "@haekii-studio/ui-react";

export interface ConfirmAlertDialogProps {
  id: string;
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmColor?: "danger" | "brand" | "warning";
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * 파괴적 동작(삭제·폐기·초기화)을 확인하는 공용 AlertDialog.
 * 취소 버튼을 앞에 두어 키보드 초점이 안전하게 취소로 먼저 이동합니다.
 */
export function ConfirmAlertDialog({
  id,
  open,
  title,
  description,
  confirmLabel = "삭제",
  cancelLabel = "취소",
  confirmColor = "danger",
  loading = false,
  onCancel,
  onConfirm,
}: ConfirmAlertDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const descId = `${id}-desc`;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <AlertDialog
      id={id}
      ref={dialogRef}
      label={title}
      describedBy={descId}
      onClose={onCancel}
    >
      <div className="cowork-dialog-content">
        <h2 className="cowork-dialog-title">{title}</h2>
        <div id={descId} className="cowork-muted">
          {description}
        </div>
        <div className="cowork-row-end">
          <Button type="button" variant="outlined" size="m" disabled={loading} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            color={confirmColor}
            variant="accent"
            size="m"
            loading={loading}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </AlertDialog>
  );
}
