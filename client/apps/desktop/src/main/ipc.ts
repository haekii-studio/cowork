import { app, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import {
  ConnectionCatalogDocumentSchema,
  DESKTOP_IPC_CHANNELS,
  DesktopPlatformInfoSchema,
  LocalProviderSummaryListSchema,
  OpenExternalRequestSchema,
  WindowStateSchema,
  type WindowState,
} from "@coop/desktop-contract";
import type { SecureCatalogStore } from "./secure-catalog.js";

function isTrustedSender(event: IpcMainInvokeEvent, mainWindow: BrowserWindow): boolean {
  if (mainWindow.isDestroyed()) return false;
  return (
    event.sender.id === mainWindow.webContents.id &&
    event.senderFrame === mainWindow.webContents.mainFrame
  );
}

function assertTrusted(event: IpcMainInvokeEvent, mainWindow: BrowserWindow): void {
  if (!isTrustedSender(event, mainWindow)) {
    throw new Error("신뢰할 수 없는 IPC 송신자입니다.");
  }
}

export function readWindowState(mainWindow: BrowserWindow): WindowState {
  return WindowStateSchema.parse({
    isMaximized: mainWindow.isMaximized(),
    isFullScreen: mainWindow.isFullScreen(),
    zoomFactor: mainWindow.webContents.getZoomFactor() || 1,
  });
}

function resolvePlatform(): "win32" | "darwin" | "linux" {
  if (process.platform === "win32" || process.platform === "darwin") {
    return process.platform;
  }
  return "linux";
}

export function registerIpcHandlers(options: {
  getMainWindow: () => BrowserWindow | null;
  catalogStore: SecureCatalogStore;
}): void {
  const requireWindow = (event: IpcMainInvokeEvent): BrowserWindow => {
    const win = options.getMainWindow();
    if (!win) {
      throw new Error("메인 윈도우가 준비되지 않았습니다.");
    }
    assertTrusted(event, win);
    return win;
  };

  ipcMain.handle(DESKTOP_IPC_CHANNELS.appGetInfo, (event) => {
    requireWindow(event);
    return DesktopPlatformInfoSchema.parse({
      platform: resolvePlatform(),
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron,
      isPackaged: app.isPackaged,
      capabilities: {
        multiHost: true,
        localProviders: true,
        customWindowChrome: true,
        secureStorage: options.catalogStore.isEncryptionAvailable,
      },
    });
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.appOpenExternal, async (event, rawInput: unknown) => {
    requireWindow(event);
    const { url } = OpenExternalRequestSchema.parse(rawInput);
    await shell.openExternal(url);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.windowMinimize, (event) => {
    const win = requireWindow(event);
    win.minimize();
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.windowToggleMaximize, (event) => {
    const win = requireWindow(event);
    if (win.isMaximized()) {
      win.unmaximize();
    } else {
      win.maximize();
    }
    return readWindowState(win);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.windowClose, (event) => {
    const win = requireWindow(event);
    win.close();
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.windowGetState, (event) => {
    const win = requireWindow(event);
    return readWindowState(win);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.hostsGetCatalog, async (event) => {
    requireWindow(event);
    return options.catalogStore.load();
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.hostsSetCatalog, async (event, rawCatalog: unknown) => {
    requireWindow(event);
    const parsed = ConnectionCatalogDocumentSchema.parse(rawCatalog);
    return options.catalogStore.save(parsed);
  });

  // Phase 3에서 Claude · Codex · Antigravity 드라이버 레지스트리로 연결합니다.
  ipcMain.handle(DESKTOP_IPC_CHANNELS.providersList, (event) => {
    requireWindow(event);
    return LocalProviderSummaryListSchema.parse([]);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.providersRefresh, (event) => {
    requireWindow(event);
    return LocalProviderSummaryListSchema.parse([]);
  });
}
