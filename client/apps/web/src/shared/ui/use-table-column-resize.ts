import { useEffect, useRef } from "react";

const DEFAULT_MIN_COLUMN_WIDTH = 56;
const KEYBOARD_STEP_PX = 16;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * 테이블 머리 칸 경계에 무소음 열 폭 조절 핸들(.hkui-table-resizer)을 붙입니다.
 * 추후 @haekii-studio/ui 0.14.6+ 배포 시 @haekii-studio/ui/core/table-resize로 교체합니다.
 */
function attachTableColumnResize(
  table: HTMLTableElement,
  minColumnWidth = DEFAULT_MIN_COLUMN_WIDTH,
): () => void {
  const headerRow = table.tHead?.rows[0];
  if (!headerRow) return () => {};

  const headers = Array.from(headerRow.cells).filter(
    (cell): cell is HTMLTableCellElement => cell.tagName === "TH",
  );
  if (headers.length < 2) return () => {};

  const initialWidths = headers.map((th) => th.style.width);
  const cleanups: Array<() => void> = [];
  const handles: HTMLSpanElement[] = [];

  const syncAriaValues = () => {
    const tableWidth = table.getBoundingClientRect().width;
    handles.forEach((handle, idx) => {
      const th = headers[idx];
      if (!th) return;
      const parsedPercent = Number.parseFloat(th.style.width);
      const now =
        th.style.width.endsWith("%") && Number.isFinite(parsedPercent)
          ? Math.round(clamp(parsedPercent, 0, 100))
          : tableWidth > 0
            ? Math.round(clamp((th.getBoundingClientRect().width / tableWidth) * 100, 0, 100))
            : Math.round(100 / headers.length);
      handle.setAttribute("aria-valuenow", String(now));
    });
  };

  const restoreInitialWidths = () => {
    headers.forEach((th, index) => {
      th.style.width = initialWidths[index] ?? "";
    });
    syncAriaValues();
  };

  const applyPairDelta = (
    index: number,
    baseWidths: number[],
    tableWidth: number,
    deltaPx: number,
  ) => {
    if (tableWidth <= 0) return;
    const leftBase = baseWidths[index] ?? 0;
    const rightBase = baseWidths[index + 1] ?? 0;
    const pairTotal = leftBase + rightBase;
    const effectiveMin = Math.min(minColumnWidth, pairTotal / 2);
    const nextLeft = clamp(leftBase + deltaPx, effectiveMin, pairTotal - effectiveMin);
    const nextRight = pairTotal - nextLeft;
    headers.forEach((th, colIndex) => {
      const px =
        colIndex === index
          ? nextLeft
          : colIndex === index + 1
            ? nextRight
            : (baseWidths[colIndex] ?? 0);
      th.style.width = `${((px / tableWidth) * 100).toFixed(4)}%`;
    });
    syncAriaValues();
  };

  for (let i = 0; i < headers.length - 1; i++) {
    const th = headers[i];
    if (!th) continue;
    const labelText = th.textContent?.trim() || `${i + 1}번째`;
    const handle = table.ownerDocument.createElement("span");
    handle.className = "hkui-table-resizer";
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-orientation", "vertical");
    handle.setAttribute("aria-valuemin", "0");
    handle.setAttribute("aria-valuemax", "100");
    handle.setAttribute("aria-label", `${labelText} 열 폭 조절`);
    handle.tabIndex = 0;
    th.append(handle);
    handles.push(handle);

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 && event.pointerType === "mouse") return;
      event.preventDefault();
      event.stopPropagation();

      const tableWidth = table.getBoundingClientRect().width;
      const startWidths = headers.map((cell) => cell.getBoundingClientRect().width);
      const startX = event.clientX;
      const pointerId = event.pointerId;

      table.dataset.resizing = "";
      handle.dataset.resizing = "true";
      try {
        handle.setPointerCapture(pointerId);
      } catch {
        // 합성 이벤트 등 pointer capture 미지원 환경을 허용합니다.
      }

      const onPointerMove = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== pointerId) return;
        applyPairDelta(i, startWidths, tableWidth, moveEvent.clientX - startX);
      };

      const finish = (endEvent: PointerEvent) => {
        if (endEvent.pointerId !== pointerId) return;
        delete table.dataset.resizing;
        delete handle.dataset.resizing;
        try {
          handle.releasePointerCapture(pointerId);
        } catch {
          // 이미 해제된 pointer capture는 무시합니다.
        }
        handle.removeEventListener("pointermove", onPointerMove);
        handle.removeEventListener("pointerup", finish);
        handle.removeEventListener("pointercancel", finish);
      };

      handle.addEventListener("pointermove", onPointerMove);
      handle.addEventListener("pointerup", finish);
      handle.addEventListener("pointercancel", finish);
    };

    const onClick = (event: MouseEvent) => {
      event.stopPropagation();
    };

    const onDoubleClick = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      restoreInitialWidths();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Home") {
        event.preventDefault();
        restoreInitialWidths();
        return;
      }
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const tableWidth = table.getBoundingClientRect().width;
      const baseWidths = headers.map((cell) => cell.getBoundingClientRect().width);
      applyPairDelta(
        i,
        baseWidths,
        tableWidth,
        event.key === "ArrowLeft" ? -KEYBOARD_STEP_PX : KEYBOARD_STEP_PX,
      );
    };

    handle.addEventListener("pointerdown", onPointerDown);
    handle.addEventListener("click", onClick);
    handle.addEventListener("dblclick", onDoubleClick);
    handle.addEventListener("keydown", onKeyDown);
    cleanups.push(() => {
      handle.removeEventListener("pointerdown", onPointerDown);
      handle.removeEventListener("click", onClick);
      handle.removeEventListener("dblclick", onDoubleClick);
      handle.removeEventListener("keydown", onKeyDown);
    });
  }

  syncAriaValues();

  return () => {
    delete table.dataset.resizing;
    cleanups.forEach((cleanup) => cleanup());
    handles.forEach((handle) => handle.remove());
  };
}

/**
 * .hkui-table-scroll 컨테이너 안의 table 요소에 무소음 열 폭 조절 핸들을 연결합니다.
 */
export function useTableColumnResize<T extends HTMLElement = HTMLDivElement>(
  enabled: boolean,
  depsKey: string | number = "",
) {
  const containerRef = useRef<T | null>(null);

  useEffect(() => {
    if (!enabled || !containerRef.current) return;
    const node = containerRef.current;
    const table =
      node.tagName === "TABLE"
        ? (node as unknown as HTMLTableElement)
        : node.querySelector<HTMLTableElement>("table");
    if (!table) return;
    return attachTableColumnResize(table);
  }, [enabled, depsKey]);

  return containerRef;
}
