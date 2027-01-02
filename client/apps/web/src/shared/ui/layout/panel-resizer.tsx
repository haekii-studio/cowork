import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";

export type ResizableEdge = "start" | "end";

export interface UseResizablePanelOptions {
  storageKey: string;
  legacyStorageKey?: string;
  legacyStorageKeys?: readonly string[];
  defaultWidth: number;
  minWidth: number;
  maxWidth: number;
  edge: ResizableEdge;
  getMaxWidth?: (panelEl: HTMLElement | null) => number;
  maxViewportRatio?: number;
  overlay?: boolean;
  onResizingChange?: (active: boolean) => void;
  onCollapse?: () => void;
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
  onCollapse?: () => void;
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
const DRAG_THRESHOLD_PX = 4;
const MIN_MAIN_WIDTH = 300;
const OVERLAY_VIEWPORT_MARGIN = 72;

function clampWidth(raw: number, min: number, max: number, fallback: number): number {
  const safe = Number.isFinite(raw) ? raw : fallback;
  return Math.round(Math.min(max, Math.max(min, safe)));
}

function readStoredWidth(
  storageKey: string,
  legacyStorageKey: string | undefined,
  legacyStorageKeys: readonly string[] | undefined,
  defaultWidth: number,
  minWidth: number,
  maxWidth: number,
): number {
  if (typeof window === "undefined") return defaultWidth;
  try {
    const candidates: string[] = [storageKey];
    if (legacyStorageKeys) {
      candidates.push(...legacyStorageKeys);
    }
    if (legacyStorageKey) {
      candidates.push(legacyStorageKey);
    }
    if (storageKey.startsWith("fellow:")) {
      const rest = storageKey.slice("fellow:".length);
      candidates.push(`cowork:${rest}`, `coop:${rest}`, `den:${rest}`);
    }
    let raw: string | null = null;
    for (const key of candidates) {
      raw = window.localStorage.getItem(key);
      if (raw !== null) break;
    }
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
  legacyStorageKeys,
  defaultWidth,
  minWidth,
  maxWidth,
  edge,
  getMaxWidth,
  maxViewportRatio = 0.45,
  overlay = false,
  onResizingChange,
  onCollapse,
}: UseResizablePanelOptions): UseResizablePanelResult {
  const [panelEl, setPanelElState] = useState<HTMLElement | null>(null);
  const [preferredWidth, setPreferredWidth] = useState<number>(() =>
    readStoredWidth(storageKey, legacyStorageKey, legacyStorageKeys, defaultWidth, minWidth, maxWidth),
  );
  const [dynamicMax, setDynamicMax] = useState<number>(() =>
    computeAllowedMaxWidth(null, minWidth, maxWidth, overlay, maxViewportRatio, getMaxWidth),
  );
  const [isResizing, setIsResizing] = useState(false);

  const getMaxWidthRef = useRef(getMaxWidth);
  const onResizingChangeRef = useRef(onResizingChange);
  const onCollapseRef = useRef(onCollapse);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startWidth: number;
    maxAtDragStart: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    getMaxWidthRef.current = getMaxWidth;
  }, [getMaxWidth]);

  useEffect(() => {
    onResizingChangeRef.current = onResizingChange;
  }, [onResizingChange]);

  useEffect(() => {
    onCollapseRef.current = onCollapse;
  }, [onCollapse]);

  const width = clampWidth(preferredWidth, minWidth, dynamicMax, defaultWidth);
  const widthRef = useRef(width);

  useEffect(() => {
    widthRef.current = width;
  }, [width]);

  const setPanelNode = useCallback((el: HTMLElement | null) => {
    setPanelElState(el);
    if (!el && dragRef.current !== null) {
      const wasMoved = dragRef.current.moved;
      dragRef.current = null;
      if (wasMoved) {
        setIsResizing(false);
        onResizingChangeRef.current?.(false);
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      if (dragRef.current !== null) {
        const wasMoved = dragRef.current.moved;
        dragRef.current = null;
        if (wasMoved) {
          onResizingChangeRef.current?.(false);
        }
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
        moved: false,
      };
      setDynamicMax(maxAtDragStart);
    },
    [panelEl, minWidth, maxWidth, overlay, maxViewportRatio],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      if (!drag.moved) {
        if (Math.abs(event.clientX - drag.startX) < DRAG_THRESHOLD_PX) return;
        drag.moved = true;
        setIsResizing(true);
        onResizingChangeRef.current?.(true);
      }
      const delta = edge === "end" ? event.clientX - drag.startX : drag.startX - event.clientX;
      const next = clampWidth(drag.startWidth + delta, minWidth, drag.maxAtDragStart, defaultWidth);
      widthRef.current = next;
      setPreferredWidth(next);
    },
    [edge, minWidth, defaultWidth],
  );

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      dragRef.current = null;
      if (drag.moved) {
        setIsResizing(false);
        onResizingChangeRef.current?.(false);
        persistWidth(storageKey, widthRef.current);
      } else if (onCollapseRef.current) {
        onCollapseRef.current();
      }
    },
    [storageKey],
  );

  const cancelResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      dragRef.current = null;
      if (drag.moved) {
        setIsResizing(false);
        onResizingChangeRef.current?.(false);
        persistWidth(storageKey, widthRef.current);
      }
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
    if (onCollapseRef.current) return;
    applyAndPersist(defaultWidth);
  }, [applyAndPersist, defaultWidth]);

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (onCollapseRef.current && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        onCollapseRef.current();
        return;
      }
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
      onPointerUp: handlePointerUp,
      onPointerCancel: cancelResize,
      onLostPointerCapture: cancelResize,
      onDoubleClick: handleDoubleClick,
      onKeyDown: handleKeyDown,
      onCollapse,
    }),
    [
      edge,
      isResizing,
      width,
      minWidth,
      dynamicMax,
      handlePointerDown,
      handlePointerMove,
      handlePointerUp,
      cancelResize,
      handleDoubleClick,
      handleKeyDown,
      onCollapse,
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
  collapseShortcut?: string;
}

/**
 * 좌측 사이드바 및 우측 패널 경계선에 부착하는 공용 수직 리사이즈 핸들 (Linear 스타일).
 * - 호버·드래그 시 긴 세로 강조 선을 그리지 않고 조용한 경계선을 유지합니다.
 * - 호버 시 포인터 높이 옆에 플로팅 툴팁을 띄워 드래그 조절 · 클릭 접기(또는 더블클릭 복원)를 안내합니다.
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
  onCollapse,
  collapseShortcut,
}: WorkspacePanelResizerProps) {
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);

  const updateTooltipFromEvent = useCallback(
    (target: HTMLElement, clientY: number) => {
      const rect = target.getBoundingClientRect();
      const clampedY = Math.min(rect.bottom - 28, Math.max(rect.top + 28, clientY));
      const x = edge === "start" ? rect.left - 8 : rect.right + 8;
      setTooltipPos({ x, y: clampedY });
    },
    [edge],
  );

  const handleEnter = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType === "touch") return;
      updateTooltipFromEvent(event.currentTarget, event.clientY);
    },
    [updateTooltipFromEvent],
  );

  const handleMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType !== "touch" && !active) {
        updateTooltipFromEvent(event.currentTarget, event.clientY);
      }
      onPointerMove(event);
    },
    [active, onPointerMove, updateTooltipFromEvent],
  );

  const handleLeave = useCallback(() => {
    setTooltipPos(null);
  }, []);

  const handleFocus = useCallback(
    (event: React.FocusEvent<HTMLDivElement>) => {
      const rect = event.currentTarget.getBoundingClientRect();
      updateTooltipFromEvent(event.currentTarget, rect.top + rect.height / 2);
    },
    [updateTooltipFromEvent],
  );

  const handleBlur = useCallback(() => {
    setTooltipPos(null);
  }, []);

  const showTooltip = !active && tooltipPos !== null && typeof document !== "undefined";

  return (
    <>
      <div
        className="fellow-ws-resizer"
        data-edge={edge === "start" ? "start" : undefined}
        role="separator"
        aria-orientation="vertical"
        aria-label={label}
        aria-valuemin={valueMin}
        aria-valuemax={valueMax}
        aria-valuenow={valueNow}
        tabIndex={0}
        data-active={active ? "" : undefined}
        onPointerEnter={handleEnter}
        onPointerDown={(event) => {
          setTooltipPos(null);
          onPointerDown(event);
        }}
        onPointerMove={handleMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={handleLeave}
        onLostPointerCapture={onLostPointerCapture}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onDoubleClick={onDoubleClick}
        onKeyDown={onKeyDown}
      />
      {showTooltip
        ? createPortal(
            <div
              className="fellow-ws-resizer-tooltip"
              data-side={edge === "start" ? "left" : "right"}
              style={{ left: `${tooltipPos.x}px`, top: `${tooltipPos.y}px` }}
              role="tooltip"
            >
              <div>
                <strong>드래그</strong>
                <span>하여 너비 조절</span>
              </div>
              {onCollapse ? (
                <div>
                  <strong>클릭</strong>
                  <span>하여 접기</span>
                  {collapseShortcut ? (
                    <kbd className="fellow-ws-resizer-kbd">{collapseShortcut}</kbd>
                  ) : null}
                </div>
              ) : (
                <div>
                  <strong>더블클릭</strong>
                  <span>으로 기본 너비</span>
                </div>
              )}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
