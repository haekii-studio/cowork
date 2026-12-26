import { app, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import {
  ConnectionCatalogDocumentSchema,
  DESKTOP_IPC_CHANNELS,
  DesktopPlatformInfoSchema,
  HostProbeRequestSchema,
  HostProbeResultSchema,
  HostVerifyRequestSchema,
  HostVerifyResultSchema,
  LocalProviderApprovalResponseSchema,
  LocalProviderCancelTurnRequestSchema,
  LocalProviderCreateRequestSchema,
  LocalProviderLoginCancelRequestSchema,
  LocalProviderLoginInputRequestSchema,
  LocalProviderLoginRequestSchema,
  LocalProviderRemoveRequestSchema,
  LocalProviderRunTurnRequestSchema,
  LocalProviderSummaryListSchema,
  LocalProviderUpdateRequestSchema,
  OpenExternalRequestSchema,
  RemoveLocalMcpServerRequestSchema,
  SaveLocalMcpServerRequestSchema,
  WindowStateSchema,
  type WindowState,
} from "@coop/desktop-contract";
import type { BackgroundHostMonitor } from "./background-host-monitor.js";
import { probeCoopHost, type HostIdentityGuard } from "./host-client.js";
import type { ProviderRegistry } from "./providers/provider-registry.js";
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
  providerRegistry: ProviderRegistry;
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

  ipcMain.handle(DESKTOP_IPC_CHANNELS.providersList, async (event) => {
    requireWindow(event);
    const list = await options.providerRegistry.list();
    return LocalProviderSummaryListSchema.parse(list);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.providersRefresh, async (event) => {
    requireWindow(event);
    const list = await options.providerRegistry.refresh({ force: true });
    return LocalProviderSummaryListSchema.parse(list);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.providersCreate, async (event, rawInput: unknown) => {
    requireWindow(event);
    const input = LocalProviderCreateRequestSchema.parse(rawInput);
    return options.providerRegistry.create(input);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.providersUpdate, async (event, rawInput: unknown) => {
    requireWindow(event);
    const input = LocalProviderUpdateRequestSchema.parse(rawInput);
    return options.providerRegistry.update(input);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.providersRemove, async (event, rawInput: unknown) => {
    requireWindow(event);
    const { instanceId } = LocalProviderRemoveRequestSchema.parse(rawInput);
    await options.providerRegistry.remove(instanceId);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.providersLogin, async (event, rawInput: unknown) => {
    requireWindow(event);
    const input = LocalProviderLoginRequestSchema.parse(rawInput);
    return options.providerRegistry.startLogin(input);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.providersSubmitLoginInput, async (event, rawInput: unknown) => {
    requireWindow(event);
    const input = LocalProviderLoginInputRequestSchema.parse(rawInput);
    return options.providerRegistry.submitLoginInput(input);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.providersCancelLogin, async (event, rawInput: unknown) => {
    requireWindow(event);
    const input = LocalProviderLoginCancelRequestSchema.parse(rawInput);
    return options.providerRegistry.cancelLogin(input);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.providersRunTurn, async (event, rawInput: unknown) => {
    requireWindow(event);
    const input = LocalProviderRunTurnRequestSchema.parse(rawInput);
    return options.providerRegistry.runTurn(input);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.providersCancelTurn, (event, rawInput: unknown) => {
    requireWindow(event);
    const { runId } = LocalProviderCancelTurnRequestSchema.parse(rawInput);
    options.providerRegistry.cancelTurn(runId);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.providersRespondApproval, (event, rawInput: unknown) => {
    requireWindow(event);
    const input = LocalProviderApprovalResponseSchema.parse(rawInput);
    options.providerRegistry.respondApproval(input);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.mcpDiscoverLocal, async (event) => {
    requireWindow(event);
    return options.providerRegistry.discoverLocalMcp();
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.mcpListSaved, async (event) => {
    requireWindow(event);
    return options.providerRegistry.listSavedMcp();
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.mcpSaveServer, async (event, rawInput: unknown) => {
    requireWindow(event);
    const input = SaveLocalMcpServerRequestSchema.parse(rawInput);
    return options.providerRegistry.saveMcpServer(input);
  });

  ipcMain.handle(DESKTOP_IPC_CHANNELS.mcpRemoveServer, async (event, rawInput: unknown) => {
    requireWindow(event);
    const { id } = RemoveLocalMcpServerRequestSchema.parse(rawInput);
    await options.providerRegistry.removeMcpServer(id);
  });
}
