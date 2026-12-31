import { useEffect, useRef, type ReactNode } from "react";
import { ModalDialog } from "@haekii-studio/ui-react";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { useOverlayBackClose } from "@/shared/platform/overlay-back-stack";

export interface ResponsiveFormDialogProps {
  id: string;
  open: boolean;
  label: string;
  size?: "s" | "m" | "l";
  placement?: "center" | "top";
  className?: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * 복합 생성·편집 폼용 반응형 컨테이너 (ADR-0011).
 * - 데스크톱: @haekii-studio/ui-react ModalDialog (기본 512px)
 * - 모바일: 바텀 시트 대신 풀페이지 <dialog>로 열어 키보드 가림·스크롤 중첩을 방지합니다.
 */
export function ResponsiveFormDialog({
  id,
  open,
  label,
  size = "m",
  placement,
  className,
  onClose,
  children,
}: ResponsiveFormDialogProps) {
  const isMobile = useIsMobile();
  const modalRef = useRef<HTMLDialogElement>(null);
  const fullPageRef = useRef<HTMLDialogElement>(null);

  useOverlayBackClose(open, onClose);

  useEffect(() => {
    const dialog = isMobile ? fullPageRef.current : modalRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, isMobile]);

  if (isMobile) {
    return (
      <dialog
        id={`${id}-fullpage`}
        ref={fullPageRef}
        aria-label={label}
        className="cowork-mobile-fullpage-dialog"
        onCancel={(e) => {
          e.preventDefault();
          onClose();
        }}
        onClose={onClose}
      >
        {children}
      </dialog>
    );
  }

  return (
    <ModalDialog
      id={id}
      ref={modalRef}
      size={size}
      placement={placement}
      className={["grid-cols-[minmax(0,1fr)] overflow-x-clip", className]
        .filter(Boolean)
        .join(" ")}
      label={label}
      onClose={onClose}
    >
      {children}
    </ModalDialog>
  );
}
