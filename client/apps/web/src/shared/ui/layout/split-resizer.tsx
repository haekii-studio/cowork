import {
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

interface SplitResizerProps {
  label: string;
  active?: boolean;
  edge?: "between" | "start";
  className?: string;
  valueNow?: number;
  valueMin?: number;
  valueMax?: number;
  onResizeStart: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onReset?: () => void;
  onKeyDown?: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
}

/**
 * 패널 경계선(1px) 정중앙에 정확히 포개지는 드래그 리사이저.
 * 호버·드래그 시 포인터 Y 위치를 따라 중앙이 살짝 두껍고 위아래로 부드럽게 옅어지는 빛나는 선을 그린다.
 * 더블클릭하거나 키보드 Home 키를 누르면 기본 너비로 되돌린다.
 */
export function SplitResizer({
  label,
  active = false,
  edge = "between",
  className,
  valueNow,
  valueMin,
  valueMax,
  onResizeStart,
  onReset,
  onKeyDown,
}: SplitResizerProps) {
  const ref = useRef<HTMLDivElement>(null);

  const updatePointerY = (clientY: number) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
    el.style.setProperty("--cowork-resize-y", `${Math.round(y)}px`);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    updatePointerY(event.clientY);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    updatePointerY(event.clientY);
    const onGlobalMove = (moveEvent: PointerEvent) => {
      updatePointerY(moveEvent.clientY);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onGlobalMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
    };
    window.addEventListener("pointermove", onGlobalMove);
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
    onResizeStart(event);
  };

  return (
    <div
      ref={ref}
      className={className ? `cowork-split-resizer ${className}` : "cowork-split-resizer"}
      data-edge={edge}
      data-active={active ? "" : undefined}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={valueNow}
      aria-valuemin={valueMin}
      aria-valuemax={valueMax}
      title={onReset ? `${label} (더블클릭으로 기본 너비 복원)` : label}
      onPointerEnter={handlePointerMove}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    />
  );
}
