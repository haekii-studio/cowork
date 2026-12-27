import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

export type ResizableEdge = "start" | "end";

export interface UseResizablePanelOptions {
  storageKey: string;
  legacyStorageKey?: string;
  defaultWidth: number;
  minWidth: number;
  maxWidth: number;
  edge: ResizableEdge;
  getMaxWidth?: (panelEl: HTMLElement | null) => number;
  maxViewportRatio?: number;
  overlay?: boolean;
  onResizingChange?: (active: boolean) => void;
}

export interface PanelResizerProps {
  edge: ResizableEdge;
  active: boolean;
  valueNow: number;
  valueMin: number;
  valueMax: number;
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onLostPointerCapture: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onDoubleClick: () => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
}

export interface UseResizablePanelResult {
  setPanelNode: (el: HTMLElement | null) => void;
  width: number;
  minWidth: number;
  maxWidth: number;
  isResizing: boolean;
  resizerProps: PanelResizerProps;
}

const KEYBOARD_RESIZE_STEP = 16;
const MIN_MAIN_WIDTH = 300;
const OVERLAY_VIEWPORT_MARGIN = 72;

function clampWidth(raw: number, min: number, max: number, fallback: number): number {
  const safe = Number.isFinite(raw) ? raw : fallback;
  return Math.round(Math.min(max, Math.max(min, safe)));
}

function readStoredWidth(
  storageKey: string,
  legacyStorageKey: string | undefined,
  defaultWidth: number,
  minWidth: number,
  maxWidth: number,
): number {
  if (typeof window === "undefined") return defaultWidth;
  try {
    const raw =
      window.localStorage.getItem(storageKey) ??
      (legacyStorageKey ? window.localStorage.getItem(legacyStorageKey) : null);
    if (!raw) return defaultWidth;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) return defaultWidth;
    return clampWidth(parsed, minWidth, maxWidth, defaultWidth);
  } catch {
    return defaultWidth;
  }
}

function persistWidth(storageKey: string, width: number): void {
  try {
    window.localStorage.setItem(storageKey, String(width));
  } catch {
    // 저장소 접근 불가 환경에서는 현재 세션 상태만 유지합니다.
  }
}

function computeAllowedMaxWidth(
  el: HTMLElement | null,
  minWidth: number,
  maxWidth: number,
  overlay: boolean,
  maxViewportRatio: number,
  getMaxWidth?: (panelEl: HTMLElement | null) => number,
): number {
  if (typeof window === "undefined") return maxWidth;
  let raw: number;
  if (getMaxWidth) {
    raw = getMaxWidth(el);
  } else if (overlay) {
    raw = Math.min(
      Math.floor(window.innerWidth * maxViewportRatio),
      window.innerWidth - OVERLAY_VIEWPORT_MARGIN,
    );
  } else {
    const parentWidth = el?.parentElement?.clientWidth ?? 0;
    raw =
      parentWidth > 0
        ? parentWidth - MIN_MAIN_WIDTH
        : Math.floor(window.innerWidth * maxViewportRatio);
  }
  const safe = Number.isFinite(raw) ? raw : maxWidth;
  return Math.round(Math.min(maxWidth, Math.max(minWidth, safe)));
}

/**
 * 워크스페이스 좌·우 도킹 패널과 오버레이 패널의 공용 너비 조절 훅.
 * - 사용자 선호 너비(`preferredWidth`)와 뷰포트/부모 기반 동적 상한(`dynamicMax`)을 분리해
 *   창을 잠깐 줄였다 키워도 사용자가 지정한 너비를 덮어쓰지 않는다.
 * - 드래그·더블클릭·키보드 조작(WAI-ARIA Window Splitter) 완료 시점에만 `localStorage`에 저장한다.
 */
export function useResizablePanel({
  storageKey,
  legacyStorageKey,
  defaultWidth,
  minWidth,
  maxWidth,
  edge,
  getMaxWidth,
  maxViewportRatio = 0.45,
  overlay = false,
  onResizingChange,
}: UseResizablePanelOptions): UseResizablePanelResult {
  const [panelEl, setPanelElState] = useState<HTMLElement | null>(null);
  const [preferredWidth, setPreferredWidth] = useState<number>(() =>
    readStoredWidth(storageKey, legacyStorageKey, defaultWidth, minWidth, maxWidth),
  );
  const [dynamicMax, setDynamicMax] = useState<number>(() =>
    computeAllowedMaxWidth(null, minWidth, maxWidth, overlay, maxViewportRatio, getMaxWidth),
  );
  const [isResizing, setIsResizing] = useState(false);

  const getMaxWidthRef = useRef(getMaxWidth);
  const onResizingChangeRef = useRef(onResizingChange);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startWidth: number;
    maxAtDragStart: number;
  } | null>(null);

  useEffect(() => {
    getMaxWidthRef.current = getMaxWidth;
  }, [getMaxWidth]);

  useEffect(() => {
    onResizingChangeRef.current = onResizingChange;
  }, [onResizingChange]);

  const width = clampWidth(preferredWidth, minWidth, dynamicMax, defaultWidth);
  const widthRef = useRef(width);

  useEffect(() => {
    widthRef.current = width;
  }, [width]);

  const setPanelNode = useCallback((el: HTMLElement | null) => {
    setPanelElState(el);
    if (!el && dragRef.current !== null) {
      dragRef.current = null;
      setIsResizing(false);
      onResizingChangeRef.current?.(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (dragRef.current !== null) {
        dragRef.current = null;
        onResizingChangeRef.current?.(false);
      }
    };
  }, [panelEl]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const updateMax = () => {
      setDynamicMax(
        computeAllowedMaxWidth(
          panelEl,
          minWidth,
          maxWidth,
          overlay,
          maxViewportRatio,
          getMaxWidthRef.current,
        ),
      );
    };

    const target = overlay ? document.documentElement : panelEl?.parentElement ?? null;
    const observer =
      target && typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateMax) : null;
    if (observer && target) {
      observer.observe(target);
    }
    window.addEventListener("resize", updateMax);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateMax);
    };
  }, [panelEl, minWidth, maxWidth, overlay, maxViewportRatio]);

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const maxAtDragStart = computeAllowedMaxWidth(
        panelEl,
        minWidth,
        maxWidth,
        overlay,
        maxViewportRatio,
        getMaxWidthRef.current,
      );
      dragRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startWidth: widthRef.current,
        maxAtDragStart,
      };
      setDynamicMax(maxAtDragStart);
      setIsResizing(true);
      onResizingChangeRef.current?.(true);
    },
    [panelEl, minWidth, maxWidth, overlay, maxViewportRatio],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const delta = edge === "end" ? event.clientX - drag.startX : drag.startX - event.clientX;
      const next = clampWidth(drag.startWidth + delta, minWidth, drag.maxAtDragStart, defaultWidth);
      widthRef.current = next;
      setPreferredWidth(next);
    },
    [edge, minWidth, defaultWidth],
  );

  const finishResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      dragRef.current = null;
      setIsResizing(false);
      onResizingChangeRef.current?.(false);
      persistWidth(storageKey, widthRef.current);
    },
    [storageKey],
  );

  const applyAndPersist = useCallback(
    (rawNext: number) => {
      const allowedMax = computeAllowedMaxWidth(
        panelEl,
        minWidth,
        maxWidth,
        overlay,
        maxViewportRatio,
        getMaxWidthRef.current,
      );
      const next = clampWidth(rawNext, minWidth, allowedMax, defaultWidth);
      setDynamicMax(allowedMax);
      widthRef.current = next;
      setPreferredWidth(next);
      persistWidth(storageKey, next);
    },
    [panelEl, minWidth, maxWidth, overlay, maxViewportRatio, defaultWidth, storageKey],
  );

  const handleDoubleClick = useCallback(() => {
    applyAndPersist(defaultWidth);
  }, [applyAndPersist, defaultWidth]);

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const stepSign = edge === "end" ? 1 : -1;
      let next: number | null = null;
      if (event.key === "ArrowLeft") {
        next = widthRef.current - KEYBOARD_RESIZE_STEP * stepSign;
      } else if (event.key === "ArrowRight") {
        next = widthRef.current + KEYBOARD_RESIZE_STEP * stepSign;
      } else if (event.key === "Home") {
        next = defaultWidth;
      }
      if (next === null) return;
      event.preventDefault();
      applyAndPersist(next);
    },
    [edge, defaultWidth, applyAndPersist],
  );

  const resizerProps = useMemo<PanelResizerProps>(
    () => ({
      edge,
      active: isResizing,
      valueNow: width,
      valueMin: minWidth,
      valueMax: dynamicMax,
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: finishResize,
      onPointerCancel: finishResize,
      onLostPointerCapture: finishResize,
      onDoubleClick: handleDoubleClick,
      onKeyDown: handleKeyDown,
    }),
    [
      edge,
      isResizing,
      width,
      minWidth,
      dynamicMax,
      handlePointerDown,
      handlePointerMove,
      finishResize,
      handleDoubleClick,
      handleKeyDown,
    ],
  );

  return {
    setPanelNode,
    width,
    minWidth,
    maxWidth: dynamicMax,
    isResizing,
    resizerProps,
  };
}

interface WorkspacePanelResizerProps extends PanelResizerProps {
  label: string;
}

/**
 * 좌측 사이드바 및 우측 패널 경계선에 부착하는 공용 수직 리사이즈 핸들.
 */
export function WorkspacePanelResizer({
  label,
  edge,
  active,
  valueNow,
  valueMin,
  valueMax,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onLostPointerCapture,
  onDoubleClick,
  onKeyDown,
}: WorkspacePanelResizerProps) {
  return (
    <div
      className="cowork-ws-resizer"
      data-edge={edge === "start" ? "start" : undefined}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={valueMin}
      aria-valuemax={valueMax}
      aria-valuenow={valueNow}
      tabIndex={0}
      data-active={active ? "" : undefined}
      title="드래그하여 너비 조절 (더블클릭 시 기본값)"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onLostPointerCapture}
      onDoubleClick={onDoubleClick}
      onKeyDown={onKeyDown}
    />
  );
}
