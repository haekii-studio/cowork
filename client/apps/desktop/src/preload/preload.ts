import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { DESKTOP_IPC_CHANNELS } from "@fellow/desktop-contract/channels";
import type {
  ConnectionCatalogDocument,
  DesktopBridge,
  DesktopClearRoomNotificationsRequest,
  DesktopNotificationActivated,
  DesktopPlatformInfo,
  DesktopSetBadgeCountRequest,
  DesktopShowNotificationRequest,
  DesktopUpdaterSnapshot,
  DiscoveredLocalMcpServer,
  HostBackgroundStateMap,
  HostNotificationActivated,
  HostProbeResult,
  HostVerifyResult,
  LocalProviderApprovalResponse,
  LocalProviderCreateRequest,
  LocalProviderKind,
  LocalProviderLoginCancelRequest,
  LocalProviderLoginInputRequest,
  LocalProviderLoginRequest,
  LocalProviderLoginState,
  LocalProviderRunTurnRequest,
  LocalProviderSummary,
  LocalProviderTurnEvent,
  LocalProviderUpdateRequest,
  SaveLocalMcpServerRequest,
  SavedLocalMcpServer,
  UpdaterUpdateSettingsRequest,
  WindowState,
  WindowTitleBarOverlayRequest,
} from "@fellow/desktop-contract";

function isWindowState(value: unknown): value is WindowState {
  return (
    typeof value === "object" &&
    value !== null &&
    "isMaximized" in value &&
    "isFullScreen" in value &&
    "zoomFactor" in value
  );
}

const bridge: DesktopBridge = {
  capabilities: {
    multiHost: true,
    localProviders: true,
    customWindowChrome: true,
    secureStorage: true,
    autoUpdate: true,
  },
  getInfo: () => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.appGetInfo) as Promise<DesktopPlatformInfo>,
  openExternal: (url: string) =>
    ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.appOpenExternal, { url }) as Promise<void>,
  window: {
    minimize: () => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.windowMinimize) as Promise<void>,
    toggleMaximize: () =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.windowToggleMaximize) as Promise<WindowState>,
    close: () => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.windowClose) as Promise<void>,
    getState: () => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.windowGetState) as Promise<WindowState>,
    setTitleBarOverlay: (input: WindowTitleBarOverlayRequest) =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.windowSetTitleBarOverlay, input) as Promise<void>,
    onStateChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, payload: unknown) => {
        if (isWindowState(payload)) {
          listener(payload);
        }
      };
      ipcRenderer.on(DESKTOP_IPC_CHANNELS.windowStateChanged, handler);
      return () => {
        ipcRenderer.removeListener(DESKTOP_IPC_CHANNELS.windowStateChanged, handler);
      };
    },
  },
  hosts: {
    getCatalog: () =>
      ipcRenderer.invoke(
        DESKTOP_IPC_CHANNELS.hostsGetCatalog,
      ) as Promise<ConnectionCatalogDocument>,
    setCatalog: (catalog: ConnectionCatalogDocument) =>
      ipcRenderer.invoke(
        DESKTOP_IPC_CHANNELS.hostsSetCatalog,
        catalog,
      ) as Promise<ConnectionCatalogDocument>,
    probe: (serverUrl: string) =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.hostsProbe, {
        serverUrl,
      }) as Promise<HostProbeResult>,
    verifyConnection: (connectionId: string) =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.hostsVerifyConnection, {
        connectionId,
      }) as Promise<HostVerifyResult>,
    getBackgroundState: () =>
      ipcRenderer.invoke(
        DESKTOP_IPC_CHANNELS.hostsGetBackgroundState,
      ) as Promise<HostBackgroundStateMap>,
    onBackgroundChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, payload: unknown) => {
        if (typeof payload === "object" && payload !== null) {
          listener(payload as HostBackgroundStateMap);
        }
      };
      ipcRenderer.on(DESKTOP_IPC_CHANNELS.hostsBackgroundChanged, handler);
      return () => {
        ipcRenderer.removeListener(DESKTOP_IPC_CHANNELS.hostsBackgroundChanged, handler);
      };
    },
    onNotificationActivated: (listener) => {
      const handler = (_event: IpcRendererEvent, payload: unknown) => {
        if (
          typeof payload === "object" &&
          payload !== null &&
          "connectionId" in payload &&
          typeof (payload as { connectionId?: unknown }).connectionId === "string"
        ) {
          listener(payload as HostNotificationActivated);
        }
      };
      ipcRenderer.on(DESKTOP_IPC_CHANNELS.hostsNotificationActivated, handler);
      return () => {
        ipcRenderer.removeListener(DESKTOP_IPC_CHANNELS.hostsNotificationActivated, handler);
      };
    },
  },
  notifications: {
    show: (input: DesktopShowNotificationRequest) =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.notificationsShow, input) as Promise<void>,
    setBadgeCount: (input: DesktopSetBadgeCountRequest) =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.notificationsSetBadgeCount, input) as Promise<void>,
    clearRoom: (input: DesktopClearRoomNotificationsRequest) =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.notificationsClearRoom, input) as Promise<void>,
    onActivated: (listener) => {
      const handler = (_event: IpcRendererEvent, payload: unknown) => {
        if (typeof payload === "object" && payload !== null && "deepLinkPath" in payload) {
          const deepLinkPath = (payload as { deepLinkPath?: unknown }).deepLinkPath;
          if (typeof deepLinkPath === "string" || deepLinkPath === null) {
            listener({ deepLinkPath } satisfies DesktopNotificationActivated);
          }
        }
      };
      ipcRenderer.on(DESKTOP_IPC_CHANNELS.notificationsActivated, handler);
      return () => {
        ipcRenderer.removeListener(DESKTOP_IPC_CHANNELS.notificationsActivated, handler);
      };
    },
  },
  providers: {
    list: () =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.providersList) as Promise<LocalProviderSummary[]>,
    refresh: () =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.providersRefresh) as Promise<LocalProviderSummary[]>,
    onStatusChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, payload: unknown) => {
        if (Array.isArray(payload)) {
          listener(payload as LocalProviderSummary[]);
        }
      };
      ipcRenderer.on(DESKTOP_IPC_CHANNELS.providersStatusChanged, handler);
      return () => {
        ipcRenderer.removeListener(DESKTOP_IPC_CHANNELS.providersStatusChanged, handler);
      };
    },
    create: (input: LocalProviderCreateRequest) =>
      ipcRenderer.invoke(
        DESKTOP_IPC_CHANNELS.providersCreate,
        input,
      ) as Promise<LocalProviderSummary>,
    update: (input: LocalProviderUpdateRequest) =>
      ipcRenderer.invoke(
        DESKTOP_IPC_CHANNELS.providersUpdate,
        input,
      ) as Promise<LocalProviderSummary>,
    remove: (instanceId: string) =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.providersRemove, { instanceId }) as Promise<void>,
    login: (input: LocalProviderLoginRequest) =>
      ipcRenderer.invoke(
        DESKTOP_IPC_CHANNELS.providersLogin,
        input,
      ) as Promise<LocalProviderLoginState>,
    submitLoginInput: (input: LocalProviderLoginInputRequest) =>
      ipcRenderer.invoke(
        DESKTOP_IPC_CHANNELS.providersSubmitLoginInput,
        input,
      ) as Promise<LocalProviderLoginState>,
    cancelLogin: (input: LocalProviderLoginCancelRequest) =>
      ipcRenderer.invoke(
        DESKTOP_IPC_CHANNELS.providersCancelLogin,
        input,
      ) as Promise<LocalProviderLoginState>,
    onLoginStateChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, payload: unknown) => {
        if (typeof payload === "object" && payload !== null && "instanceId" in payload) {
          listener(payload as LocalProviderLoginState);
        }
      };
      ipcRenderer.on(DESKTOP_IPC_CHANNELS.providersLoginStateChanged, handler);
      return () => {
        ipcRenderer.removeListener(DESKTOP_IPC_CHANNELS.providersLoginStateChanged, handler);
      };
    },
    runTurn: (input: LocalProviderRunTurnRequest) =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.providersRunTurn, input) as Promise<{
        started: boolean;
      }>,
    cancelTurn: (runId: string) =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.providersCancelTurn, { runId }) as Promise<void>,
    respondApproval: (input: LocalProviderApprovalResponse) =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.providersRespondApproval, input) as Promise<void>,
    onTurnEvent: (listener) => {
      const handler = (_event: IpcRendererEvent, payload: unknown) => {
        if (typeof payload === "object" && payload !== null && "type" in payload) {
          listener(payload as LocalProviderTurnEvent);
        }
      };
      ipcRenderer.on(DESKTOP_IPC_CHANNELS.providersTurnEvent, handler);
      return () => {
        ipcRenderer.removeListener(DESKTOP_IPC_CHANNELS.providersTurnEvent, handler);
      };
    },
  },
  mcp: {
    discoverLocal: () =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.mcpDiscoverLocal) as Promise<
        DiscoveredLocalMcpServer[]
      >,
    listSaved: () =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.mcpListSaved) as Promise<SavedLocalMcpServer[]>,
    saveServer: (input: SaveLocalMcpServerRequest) =>
      ipcRenderer.invoke(
        DESKTOP_IPC_CHANNELS.mcpSaveServer,
        input,
      ) as Promise<SavedLocalMcpServer>,
    removeServer: (id: string) =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.mcpRemoveServer, { id }) as Promise<void>,
  },
  updater: {
    getState: () =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.updaterGetState) as Promise<DesktopUpdaterSnapshot>,
    updateSettings: (patch: UpdaterUpdateSettingsRequest) =>
      ipcRenderer.invoke(
        DESKTOP_IPC_CHANNELS.updaterUpdateSettings,
        patch,
      ) as Promise<DesktopUpdaterSnapshot>,
    checkApp: (options?: { force?: boolean }) =>
      ipcRenderer.invoke(
        DESKTOP_IPC_CHANNELS.updaterCheckApp,
        options,
      ) as Promise<DesktopUpdaterSnapshot>,
    downloadApp: () =>
      ipcRenderer.invoke(
        DESKTOP_IPC_CHANNELS.updaterDownloadApp,
      ) as Promise<DesktopUpdaterSnapshot>,
    installApp: () =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.updaterInstallApp) as Promise<void>,
    checkProviders: (options?: { force?: boolean }) =>
      ipcRenderer.invoke(
        DESKTOP_IPC_CHANNELS.updaterCheckProviders,
        options,
      ) as Promise<DesktopUpdaterSnapshot>,
    updateProvider: (kind: LocalProviderKind) =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.updaterUpdateProvider, {
        kind,
      }) as Promise<DesktopUpdaterSnapshot>,
    updateAll: () =>
      ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.updaterUpdateAll) as Promise<DesktopUpdaterSnapshot>,
    onStateChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, payload: unknown) => {
        if (typeof payload === "object" && payload !== null && "app" in payload && "providers" in payload) {
          listener(payload as DesktopUpdaterSnapshot);
        }
      };
      ipcRenderer.on(DESKTOP_IPC_CHANNELS.updaterStateChanged, handler);
      return () => {
        ipcRenderer.removeListener(DESKTOP_IPC_CHANNELS.updaterStateChanged, handler);
      };
    },
  },
};

contextBridge.exposeInMainWorld("fellowDesktop", bridge);
// 레거시 하위 호환 별칭 (ADR-0025)
contextBridge.exposeInMainWorld("coworkDesktop", bridge);
