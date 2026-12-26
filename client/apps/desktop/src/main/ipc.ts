import { app, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import {
  ConnectionCatalogDocumentSchema,
  DESKTOP_IPC_CHANNELS,
  DesktopPlatformInfoSchema,
  HostProbeRequestSchema,
  HostProbeResultSchema,
  HostVerifyRequestSchema,
  HostVerifyResultSchema,
  LocalProviderSummaryListSchema,
  OpenExternalRequestSchema,
  WindowStateSchema,
  type WindowState,
} from "@coop/desktop-contract";
import type { BackgroundHostMonitor } from "./background-host-monitor.js";
import { probeCoopHost, type HostIdentityGuard } from "./host-client.js";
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
  hostGuard: HostIdentityGuard;
  backgroundMonitor: BackgroundHostMonitor;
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
    const saved = await options.catalogStore.save(parsed);
    options.hostGuard.syncWithProfiles(saved.profiles);
    options.backgroundMonitor.syncCatalog(saved);
    return saved;
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.hostsProbe, async (event, rawInput: unknown) => {
    requireWindow(event);
    const { serverUrl } = HostProbeRequestSchema.parse(rawInput);
    const probed = await probeCoopHost(serverUrl);
    return HostProbeResultSchema.parse(probed);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.hostsVerifyConnection, async (event, rawInput: unknown) => {
    requireWindow(event);
    const { connectionId } = HostVerifyRequestSchema.parse(rawInput);
    const catalog = await options.catalogStore.getCachedSnapshot();
    const profile = catalog.profiles[connectionId];
    if (!profile) {
      return HostVerifyResultSchema.parse({
        ok: false,
        connectionId,
        reason: "NOT_FOUND",
        expectedHostId: null,
        actualHostId: null,
        errorMessage: "등록되지 않은 Co-op 호스트입니다.",
      });
    }
    const verified = await options.hostGuard.verify(profile);
    return HostVerifyResultSchema.parse(verified);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.hostsGetBackgroundState, (event) => {
    requireWindow(event);
    return options.backgroundMonitor.getStateSnapshot();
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
