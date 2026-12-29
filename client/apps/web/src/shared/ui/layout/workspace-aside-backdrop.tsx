import { useEffect } from "react";

export interface WorkspaceAsideBackdropProps {
  open: boolean;
  label: string;
  onClose: () => void;
}

/**
 * 태블릿(768px~1279px) 오버레이 우측 패널 뒤에 까는 블러 백드롭.
 * Esc로 닫되 열린 모달 <dialog>가 있으면 모달 닫기를 우선한다.
 */
export function WorkspaceAsideBackdrop({
  open,
  label,
  onClose,
}: WorkspaceAsideBackdropProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (document.querySelector("dialog[open]")) return;
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <button
      type="button"
      className="cowork-ws-aside-backdrop"
      aria-label={label}
      onClick={onClose}
    />
  );
}
