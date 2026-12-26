import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { DESKTOP_IPC_CHANNELS } from "@coop/desktop-contract/channels";
import type {
  ConnectionCatalogDocument,
  DesktopBridge,
  DesktopPlatformInfo,
  HostBackgroundStateMap,
  HostNotificationActivated,
  HostProbeResult,
  HostVerifyResult,
  LocalProviderSummary,
  WindowState,
} from "@coop/desktop-contract";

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
  },
};

contextBridge.exposeInMainWorld("coopDesktop", bridge);
