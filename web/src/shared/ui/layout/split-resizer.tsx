import { useRef, type PointerEvent as ReactPointerEvent } from "react";

interface SplitResizerProps {
  label: string;
  active?: boolean;
  edge?: "between" | "start";
  onResizeStart: (event: ReactPointerEvent<HTMLDivElement>) => void;
}

/**
 * 패널 경계선(1px) 정중앙에 정확히 포개지는 드래그 리사이저.
 * 호버·드래그 시 포인터 Y 위치를 따라 중앙이 살짝 두껍고 위아래로 부드럽게 옅어지는 빛나는 선을 그린다.
 */
export function SplitResizer({
  label,
  active = false,
  edge = "between",
  onResizeStart,
}: SplitResizerProps) {
  const ref = useRef<HTMLDivElement>(null);

  const updatePointerY = (clientY: number) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
    el.style.setProperty("--den-resize-y", `${Math.round(y)}px`);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    updatePointerY(event.clientY);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    updatePointerY(event.clientY);
    const onGlobalMove = (moveEvent: PointerEvent) => {
      updatePointerY(moveEvent.clientY);
    };
    const onGlobalUp = () => {
      window.removeEventListener("pointermove", onGlobalMove);
      window.removeEventListener("pointerup", onGlobalUp);
    };
    window.addEventListener("pointermove", onGlobalMove);
    window.addEventListener("pointerup", onGlobalUp);
    onResizeStart(event);
  };

  return (
    <div
      ref={ref}
      className="den-split-resizer"
      data-edge={edge}
      data-active={active ? "" : undefined}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      onPointerEnter={handlePointerMove}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
    />
  );
}
