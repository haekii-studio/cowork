import assert from "node:assert/strict";
import test from "node:test";
import type { NotificationWindowLike } from "../src/main/notification-controller.js";
import { DesktopTrayController, type TrayLike, type TrayMenuItem } from "../src/main/tray-controller.js";

function createFakeWindow(): NotificationWindowLike & {
  calls: string[];
  minimized: boolean;
  destroyed: boolean;
} {
  const win = {
    calls: [] as string[],
    minimized: false,
    destroyed: false,
    isDestroyed() {
      return this.destroyed;
    },
    isMinimized() {
      return this.minimized;
    },
    restore() {
      this.minimized = false;
      this.calls.push("restore");
    },
    show() {
      this.calls.push("show");
    },
    focus() {
      this.calls.push("focus");
    },
    isFocused() {
      return false;
    },
    flashFrame() {
      // unused
    },
    webContents: {
      send() {
        // unused
      },
    },
  };
  return win;
}

function createFakeTray(): TrayLike & {
  toolTips: string[];
  destroyed: boolean;
  listeners: Record<string, () => void>;
} {
  const tray = {
    toolTips: [] as string[],
    destroyed: false,
    listeners: {} as Record<string, () => void>,
    setToolTip(tip: string) {
      this.toolTips.push(tip);
    },
    setContextMenu() {
      // unused
    },
    on(event: "click" | "double-click", listener: () => void) {
      this.listeners[event] = listener;
    },
    destroy() {
      this.destroyed = true;
    },
  };
  return tray;
}

test("iconPath가 없거나 트레이 생성이 실패하면 안전하게 비활성 폴백한다", () => {
  const win = createFakeWindow();
  const missingIcon = new DesktopTrayController({
    iconPath: undefined,
    getMainWindow: () => win,
    createMainWindow: () => win,
    onRequestQuit: () => undefined,
  });
  assert.equal(missingIcon.start(), false);
  assert.equal(missingIcon.isActive(), false);

  const failedTray = new DesktopTrayController({
    iconPath: "/icons/fellow.png",
    getMainWindow: () => win,
    createMainWindow: () => win,
    onRequestQuit: () => undefined,
    createTray: () => {
      throw new Error("tray unsupported");
    },
    buildContextMenu: () => ({}),
  });
  assert.equal(failedTray.start(), false);
  assert.equal(failedTray.isActive(), false);
});

test("트레이 클릭·툴팁 갱신·종료 메뉴·해제를 정상 처리한다", () => {
  let win: (NotificationWindowLike & { calls: string[]; minimized: boolean; destroyed: boolean }) | null =
    createFakeWindow();
  win.minimized = true;
  let quitCount = 0;
  let createdCount = 0;
  let capturedMenu: TrayMenuItem[] = [];
  const tray = createFakeTray();

  const controller = new DesktopTrayController({
    iconPath: "/icons/fellow.png",
    platform: "win32",
    getMainWindow: () => win,
    createMainWindow: () => {
      createdCount += 1;
      win = createFakeWindow();
      return win;
    },
    onRequestQuit: () => {
      quitCount += 1;
    },
    createTray: () => tray,
    buildContextMenu: (items) => {
      capturedMenu = items;
      return items;
    },
  });

  assert.equal(controller.start(), true);
  assert.equal(controller.isActive(), true);
  assert.deepEqual(tray.toolTips, ["Fellow"]);

  controller.setUnreadCount(3);
  controller.setUnreadCount(0);
  assert.deepEqual(tray.toolTips, ["Fellow", "Fellow (미확인 3건)", "Fellow"]);

  tray.listeners.click?.();
  assert.deepEqual(win.calls, ["restore", "show", "focus"]);

  // 창이 완전히 닫혀 있으면 새 창을 생성해 표시한다.
  win = null;
  capturedMenu.find((item) => item.label === "Fellow 열기")?.click?.();
  assert.equal(createdCount, 1);
  assert.deepEqual(win!.calls, ["show", "focus"]);

  capturedMenu.find((item) => item.label === "Fellow 종료")?.click?.();
  assert.equal(quitCount, 1);

  controller.dispose();
  assert.equal(tray.destroyed, true);
  assert.equal(controller.isActive(), false);
});
