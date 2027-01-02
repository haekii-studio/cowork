import { Notification, app } from "electron";
import {
  DESKTOP_IPC_CHANNELS,
  type DesktopShowNotificationRequest,
} from "@fellow/desktop-contract";

export interface NotificationWindowLike {
  isDestroyed(): boolean;
  isMinimized(): boolean;
  restore(): void;
  show(): void;
  focus(): void;
  isFocused(): boolean;
  flashFrame(flag: boolean): void;
  readonly webContents: {
    send(channel: string, payload: unknown): void;
  };
}

export interface NativeNotificationLike {
  on(event: "click", listener: () => void): unknown;
  show(): void;
  close?(): void;
}

export interface DesktopNotificationControllerOptions {
  getMainWindow: () => NotificationWindowLike | null;
  defaultIconPath?: string;
  onBadgeCountChanged?: (total: number) => void;
  setBadgeCount?: (count: number) => boolean | void;
  bounceDock?: (type: "critical" | "informational") => number | void;
  createNotification?: (options: {
    title: string;
    body: string;
    silent: boolean;
    icon?: string;
  }) => NativeNotificationLike;
  isNotificationSupported?: () => boolean;
  platform?: NodeJS.Platform;
}

function clampCount(count: number): number {
  if (!Number.isFinite(count)) return 0;
  return Math.max(0, Math.floor(count));
}

/**
 * 활성 호스트 및 비활성 백그라운드 호스트의 OS 알림, 앱 배지 합산,
 * 비포커스 상태에서의 Dock 바운스/작업 표시줄 강조를 관리합니다.
 */
export class DesktopNotificationController {
  private readonly getMainWindow: () => NotificationWindowLike | null;
  private readonly defaultIconPath?: string;
  private readonly onBadgeCountChanged?: (total: number) => void;
  private readonly setBadgeCountFn: (count: number) => boolean | void;
  private readonly bounceDockFn: (type: "critical" | "informational") => number | void;
  private readonly createNotificationFn: (options: {
    title: string;
    body: string;
    silent: boolean;
    icon?: string;
  }) => NativeNotificationLike;
  private readonly isNotificationSupportedFn: () => boolean;
  private readonly platform: NodeJS.Platform;

  private readonly activeNotificationsByTag = new Map<string, NativeNotificationLike>();
  private activeBadgeCount = 0;
  private inactiveBadgeCount = 0;

  constructor(options: DesktopNotificationControllerOptions) {
    this.getMainWindow = options.getMainWindow;
    this.defaultIconPath = options.defaultIconPath;
    this.onBadgeCountChanged = options.onBadgeCountChanged;
    this.setBadgeCountFn = options.setBadgeCount ?? ((count) => app.setBadgeCount(count));
    this.bounceDockFn = options.bounceDock ?? ((type) => app.dock?.bounce(type));
    this.createNotificationFn =
      options.createNotification ?? ((notifOptions) => new Notification(notifOptions));
    this.isNotificationSupportedFn =
      options.isNotificationSupported ??
      (() => typeof Notification?.isSupported === "function" && Notification.isSupported());
    this.platform = options.platform ?? process.platform;
  }

  getTotalBadgeCount(): number {
    return this.activeBadgeCount + this.inactiveBadgeCount;
  }

  setActiveBadgeCount(count: number): number {
    this.activeBadgeCount = clampCount(count);
    return this.syncBadgeCount();
  }

  setInactiveBadgeCount(count: number): number {
    this.inactiveBadgeCount = clampCount(count);
    return this.syncBadgeCount();
  }

  showActiveNotification(input: DesktopShowNotificationRequest): boolean {
    if (input.bounce !== false) {
      this.triggerAttentionIfUnfocused();
    }

    if (!this.isNotificationSupportedFn()) {
      return false;
    }

    if (input.tag) {
      const previous = this.activeNotificationsByTag.get(input.tag);
      if (previous) {
        try {
          previous.close?.();
        } catch {
          // 이미 닫힌 알림 정리 실패는 무시합니다.
        }
        this.activeNotificationsByTag.delete(input.tag);
      }
    }

    const osNotif = this.createNotificationFn({
      title: input.title,
      body: input.body ?? "",
      silent: Boolean(input.silent),
      ...(this.defaultIconPath ? { icon: this.defaultIconPath } : {}),
    });

    if (input.tag) {
      this.activeNotificationsByTag.set(input.tag, osNotif);
    }

    osNotif.on("click", () => {
      if (input.tag && this.activeNotificationsByTag.get(input.tag) === osNotif) {
        this.activeNotificationsByTag.delete(input.tag);
      }
      this.activateNotification(input.deepLinkPath ?? null);
    });
    osNotif.show();
    return true;
  }

  notifyWindowFocused(): void {
    if (this.platform === "darwin") return;
    const win = this.getLiveWindow();
    if (!win) return;
    this.safeFlashFrame(win, false);
  }

  /**
   * 사용자가 특정 대화방에 진입하거나 읽음 처리할 때 해당 방의 기존 OS 알림 카드만 닫습니다.
   */
  clearRoomNotifications(roomId: string): void {
    const trimmed = roomId.trim();
    if (!trimmed) return;
    const tags = [`fellow:room:${trimmed}`, `cowork:room:${trimmed}`];
    for (const tag of tags) {
      const existing = this.activeNotificationsByTag.get(tag);
      if (!existing) continue;
      try {
        existing.close?.();
      } catch {
        // 이미 닫힌 알림 정리 실패는 무시합니다.
      }
      this.activeNotificationsByTag.delete(tag);
    }
  }

  triggerAttentionIfUnfocused(): void {
    const win = this.getLiveWindow();
    if (win && win.isFocused()) return;

    if (this.platform === "darwin") {
      try {
        this.bounceDockFn("informational");
      } catch {
        // Dock API 미지원 환경은 무시합니다.
      }
      return;
    }

    if (!win) return;
    this.safeFlashFrame(win, true);
  }

  private activateNotification(deepLinkPath: string | null): void {
    const win = this.getLiveWindow();
    if (!win) return;
    if (win.isMinimized()) {
      win.restore();
    }
    win.show();
    win.focus();
    if (this.platform !== "darwin") {
      this.safeFlashFrame(win, false);
    }
    win.webContents.send(DESKTOP_IPC_CHANNELS.notificationsActivated, {
      deepLinkPath,
    });
  }

  private syncBadgeCount(): number {
    const total = this.getTotalBadgeCount();
    try {
      this.setBadgeCountFn(total);
    } catch {
      // 배지 카운트를 지원하지 않는 데스크톱 환경은 무시합니다.
    }
    this.onBadgeCountChanged?.(total);
    return total;
  }

  private getLiveWindow(): NotificationWindowLike | null {
    const win = this.getMainWindow();
    if (!win || win.isDestroyed()) return null;
    return win;
  }

  private safeFlashFrame(win: NotificationWindowLike, flag: boolean): void {
    try {
      if (typeof win.flashFrame === "function") {
        win.flashFrame(flag);
      }
    } catch {
      // flashFrame 미지원 환경은 무시합니다.
    }
  }
}
