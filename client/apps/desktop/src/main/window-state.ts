import fs from "node:fs";
import path from "node:path";
import { screen, type BrowserWindow, type Rectangle } from "electron";

interface StoredWindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  isMaximized?: boolean;
}

const DEFAULT_WIDTH = 1360;
const DEFAULT_HEIGHT = 860;
const MIN_WINDOW_WIDTH = 520;
const MIN_WINDOW_HEIGHT = 600;
const MIN_VISIBLE_PX = 80;

function intersectsAnyDisplay(bounds: Rectangle): boolean {
  const displays = screen.getAllDisplays();
  return displays.some(({ workArea }) => {
    const overlapW =
      Math.min(bounds.x + bounds.width, workArea.x + workArea.width) -
      Math.max(bounds.x, workArea.x);
    const overlapH =
      Math.min(bounds.y + bounds.height, workArea.y + workArea.height) -
      Math.max(bounds.y, workArea.y);
    return overlapW >= MIN_VISIBLE_PX && overlapH >= MIN_VISIBLE_PX;
  });
}

export function loadWindowBounds(filePath: string): StoredWindowBounds {
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<StoredWindowBounds>;
    const width =
      typeof raw.width === "number" && raw.width >= 200
        ? Math.max(MIN_WINDOW_WIDTH, Math.round(raw.width))
        : DEFAULT_WIDTH;
    const height =
      typeof raw.height === "number" && raw.height >= 200
        ? Math.max(MIN_WINDOW_HEIGHT, Math.round(raw.height))
        : DEFAULT_HEIGHT;

    if (
      typeof raw.x === "number" &&
      typeof raw.y === "number" &&
      raw.x > -10000 &&
      raw.y > -10000 &&
      intersectsAnyDisplay({ x: raw.x, y: raw.y, width, height })
    ) {
      return {
        x: Math.round(raw.x),
        y: Math.round(raw.y),
        width,
        height,
        isMaximized: Boolean(raw.isMaximized),
      };
    }

    return { width, height, isMaximized: Boolean(raw.isMaximized) };
  } catch {
    return { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT, isMaximized: false };
  }
}

export function attachWindowStatePersistence(win: BrowserWindow, filePath: string): void {
  let timer: NodeJS.Timeout | null = null;

  const persistNow = () => {
    if (win.isDestroyed() || win.isMinimized()) return;
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    // Windows 최소화 좌표(-32000 등) 유입 방어
    if (bounds.x <= -10000 || bounds.y <= -10000) return;

    const payload: StoredWindowBounds = {
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.round(bounds.width),
      height: Math.round(bounds.height),
      isMaximized,
    };

    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(payload), "utf8");
    } catch {
      // 창 상태 저장 실패는 앱 동작을 막지 않습니다.
    }
  };

  const schedulePersist = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(persistNow, 500);
  };

  win.on("resize", schedulePersist);
  win.on("move", schedulePersist);
  win.on("maximize", schedulePersist);
  win.on("unmaximize", schedulePersist);
  win.on("close", () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    persistNow();
  });
}
