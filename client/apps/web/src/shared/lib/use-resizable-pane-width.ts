import {
  useCallback,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";

export interface UseResizablePaneWidthOptions {
  /** localStorage 저장 키 */
  storageKey: string;
  /** 기본 너비(px) */
  defaultWidth: number;
  /** 최소 너비(px) */
  minWidth: number;
  /** 최대 너비(px) */
  maxWidth: number;
  /** 부모 컨테이너 ref (창이 좁을 때 상세 영역이 과도하게 줄지 않도록 상한 계산) */
  containerRef?: RefObject<HTMLElement | null>;
  /** 상세·본문 영역에 항상 남겨 둘 최소 잔여 너비(px) */
  minRemainingWidth?: number;
  /** 키보드 좌우 화살표 1회 이동 폭(px, 기본 16) */
  step?: number;
  /** 리사이즈 비활성화 여부 (예: 접힘 상태) */
  disabled?: boolean;
}

function clampWidth(value: number, min: number, max: number): number {
  const safeMax = Math.max(min, max);
  return Math.round(Math.min(safeMax, Math.max(min, value)));
}

function readStoredWidth(
  storageKey: string,
  defaultWidth: number,
  minWidth: number,
  maxWidth: number,
): number {
  if (typeof window === "undefined") return defaultWidth;
  try {
    const candidates = [storageKey];
    if (storageKey.startsWith("fellow:")) {
      const rest = storageKey.slice("fellow:".length);
      candidates.push(`cowork:${rest}`, `coop:${rest}`, `den:${rest}`);
    }
    let stored: string | null = null;
    for (const key of candidates) {
      stored = window.localStorage.getItem(key);
      if (stored !== null) break;
    }
    const raw = Number.parseInt(stored ?? "", 10);
    if (!Number.isFinite(raw)) return defaultWidth;
    return clampWidth(raw, minWidth, maxWidth);
  } catch {
    return defaultWidth;
  }
}

function writeStoredWidth(storageKey: string, width: number): void {
  try {
    window.localStorage.setItem(storageKey, String(width));
  } catch {
    // 스토리지 접근 불가 환경(프라이빗 모드 등)에서는 메모리 상태만 유지한다.
  }
}

/**
 * 사이드바·리스트-디테일 목록 패널의 너비를 포인터 드래그·더블클릭 초기화·키보드로 조절하고
 * localStorage에 영속 저장하는 공용 훅.
 */
export function useResizablePaneWidth({
  storageKey,
  defaultWidth,
  minWidth,
  maxWidth,
  containerRef,
  minRemainingWidth = 0,
  step = 16,
  disabled = false,
}: UseResizablePaneWidthOptions) {
  const [width, setWidth] = useState<number>(() =>
    readStoredWidth(storageKey, defaultWidth, minWidth, maxWidth),
  );
  const [dragging, setDragging] = useState(false);

  const getEffectiveMax = useCallback(() => {
    const containerWidth = containerRef?.current?.clientWidth ?? 0;
    if (containerWidth > 0 && minRemainingWidth > 0) {
      return Math.max(minWidth, Math.min(maxWidth, containerWidth - minRemainingWidth));
    }
    return maxWidth;
  }, [containerRef, maxWidth, minRemainingWidth, minWidth]);

  const handleResizeStart = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (disabled) return;
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = width;
      const effectiveMax = getEffectiveMax();
      setDragging(true);

      const finish = (clientX: number) => {
        const finalWidth = clampWidth(startWidth + (clientX - startX), minWidth, effectiveMax);
        setWidth(finalWidth);
        writeStoredWidth(storageKey, finalWidth);
        setDragging(false);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
      };

      const onMove = (moveEvent: PointerEvent) => {
        const next = clampWidth(startWidth + (moveEvent.clientX - startX), minWidth, effectiveMax);
        setWidth(next);
      };

      const onUp = (upEvent: PointerEvent) => {
        finish(upEvent.clientX);
      };

      const onCancel = (cancelEvent: PointerEvent) => {
        finish(cancelEvent.clientX);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
    },
    [disabled, getEffectiveMax, minWidth, storageKey, width],
  );

  const handleReset = useCallback(() => {
    if (disabled) return;
    const next = clampWidth(defaultWidth, minWidth, getEffectiveMax());
    setWidth(next);
    writeStoredWidth(storageKey, next);
  }, [defaultWidth, disabled, getEffectiveMax, minWidth, storageKey]);

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (disabled) return;
      const effectiveMax = getEffectiveMax();
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        const next = clampWidth(width - step, minWidth, effectiveMax);
        setWidth(next);
        writeStoredWidth(storageKey, next);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        const next = clampWidth(width + step, minWidth, effectiveMax);
        setWidth(next);
        writeStoredWidth(storageKey, next);
      } else if (event.key === "Home") {
        event.preventDefault();
        handleReset();
      }
    },
    [disabled, getEffectiveMax, handleReset, minWidth, step, storageKey, width],
  );

  return {
    width,
    dragging,
    minWidth,
    maxWidth,
    handleResizeStart,
    handleReset,
    handleKeyDown,
  };
}
