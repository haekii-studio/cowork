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
  providersCreate: "providers:create",
  providersUpdate: "providers:update",
  providersRemove: "providers:remove",
  providersLogin: "providers:login",
  providersSubmitLoginInput: "providers:submitLoginInput",
  providersCancelLogin: "providers:cancelLogin",
  providersLoginStateChanged: "providers:loginStateChanged",
  providersRunTurn: "providers:runTurn",
  providersCancelTurn: "providers:cancelTurn",
  providersRespondApproval: "providers:respondApproval",
  providersTurnEvent: "providers:turnEvent",
  mcpDiscoverLocal: "mcp:discoverLocal",
  mcpListSaved: "mcp:listSaved",
  mcpSaveServer: "mcp:saveServer",
  mcpRemoveServer: "mcp:removeServer",
} as const;

export type DesktopIpcChannel =
  (typeof DESKTOP_IPC_CHANNELS)[keyof typeof DESKTOP_IPC_CHANNELS];
