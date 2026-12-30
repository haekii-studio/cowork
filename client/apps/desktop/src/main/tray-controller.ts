import { Menu, Tray, nativeImage } from "electron";
import type { NotificationWindowLike } from "./notification-controller.js";

export interface TrayMenuItem {
  label?: string;
  type?: "separator";
  click?: () => void;
}

export interface TrayLike {
  setToolTip(toolTip: string): void;
  setContextMenu(menu: unknown): void;
  on(event: "click" | "double-click", listener: () => void): unknown;
  destroy(): void;
}

export interface DesktopTrayControllerOptions {
  iconPath: string | undefined;
  getMainWindow: () => NotificationWindowLike | null;
  createMainWindow: () => NotificationWindowLike;
  onRequestQuit: () => void;
  platform?: NodeJS.Platform;
  createTray?: (iconPath: string) => TrayLike;
  buildContextMenu?: (items: TrayMenuItem[]) => unknown;
}

/**
 * 창을 닫아도 Cowork가 시스템 트레이에 상주해 실시간 알림을 계속 수신하도록 관리합니다.
 * 헤드리스 환경 등 트레이 생성이 불가능하면 예외를 삼키고 안전하게 비활성 상태로 폴백합니다.
 */
export class DesktopTrayController {
  private readonly iconPath: string | undefined;
  private readonly getMainWindow: () => NotificationWindowLike | null;
  private readonly createMainWindow: () => NotificationWindowLike;
  private readonly onRequestQuit: () => void;
  private readonly platform: NodeJS.Platform;
  private readonly createTrayFn: (iconPath: string) => TrayLike;
  private readonly buildContextMenuFn: (items: TrayMenuItem[]) => unknown;

  private tray: TrayLike | null = null;

  constructor(options: DesktopTrayControllerOptions) {
    this.iconPath = options.iconPath;
    this.getMainWindow = options.getMainWindow;
    this.createMainWindow = options.createMainWindow;
    this.onRequestQuit = options.onRequestQuit;
    this.platform = options.platform ?? process.platform;
    this.createTrayFn =
      options.createTray ??
      ((iconPath) => {
        const size = this.platform === "darwin" ? 18 : 16;
        const img = nativeImage.createFromPath(iconPath).resize({ width: size, height: size });
        return new Tray(img);
      });
    this.buildContextMenuFn =
      options.buildContextMenu ?? ((items) => Menu.buildFromTemplate(items));
  }

  start(): boolean {
    if (this.tray) return true;
    if (!this.iconPath) return false;

    try {
      const tray = this.createTrayFn(this.iconPath);
      tray.setToolTip("Cowork");
      tray.setContextMenu(
        this.buildContextMenuFn([
          {
            label: "Cowork 열기",
            click: () => {
              this.showOrCreateMainWindow();
            },
          },
          { type: "separator" },
          {
            label: "Cowork 종료",
            click: () => {
              this.onRequestQuit();
            },
          },
        ]),
      );
      if (this.platform !== "darwin") {
        tray.on("click", () => {
          this.showOrCreateMainWindow();
        });
        tray.on("double-click", () => {
          this.showOrCreateMainWindow();
        });
      }
      this.tray = tray;
      return true;
    } catch {
      this.tray = null;
      return false;
    }
  }

  isActive(): boolean {
    return this.tray !== null;
  }

  setUnreadCount(count: number): void {
    if (!this.tray) return;
    const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    try {
      this.tray.setToolTip(safeCount > 0 ? `Cowork (미확인 ${safeCount}건)` : "Cowork");
    } catch {
      // 트레이 툴팁 미지원 환경은 무시합니다.
    }
  }

  showOrCreateMainWindow(): void {
    const win = this.getMainWindow();
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) {
        win.restore();
      }
      win.show();
      win.focus();
      return;
    }
    const created = this.createMainWindow();
    if (created && !created.isDestroyed()) {
      created.show();
      created.focus();
    }
  }

  dispose(): void {
    if (!this.tray) return;
    try {
      this.tray.destroy();
    } catch {
      // 이미 해제된 트레이 정리 예외는 무시합니다.
    }
    this.tray = null;
  }
}
