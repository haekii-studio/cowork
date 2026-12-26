/**
 * Electron Main ↔ Preload ↔ Renderer가 공유하는 IPC 채널 상수입니다.
 */
export const DESKTOP_IPC_CHANNELS = {
  appGetInfo: "app:getInfo",
  appOpenExternal: "app:openExternal",
  windowMinimize: "window:minimize",
  windowToggleMaximize: "window:toggleMaximize",
  windowClose: "window:close",
  windowGetState: "window:getState",
  windowStateChanged: "window:stateChanged",
  hostsGetCatalog: "hosts:getCatalog",
  hostsSetCatalog: "hosts:setCatalog",
  hostsProbe: "hosts:probe",
  hostsVerifyConnection: "hosts:verifyConnection",
  hostsGetBackgroundState: "hosts:getBackgroundState",
  hostsBackgroundChanged: "hosts:backgroundChanged",
  hostsNotificationActivated: "hosts:notificationActivated",
  providersList: "providers:list",
  providersRefresh: "providers:refresh",
  providersStatusChanged: "providers:statusChanged",
} as const;

export type DesktopIpcChannel =
  (typeof DESKTOP_IPC_CHANNELS)[keyof typeof DESKTOP_IPC_CHANNELS];
