import type {
  ConnectionCatalogDocument,
  DesktopCapabilities,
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
} from "./schemas.js";

/**
 * preload 스크립트가 `window.coworkDesktop`으로 노출하는 타입 안전 브릿지 계약입니다.
 * 앱 셸과 웹 번들이 따로 갱신될 수 있으므로 추후 확장 메서드는 optional로 추가합니다.
 */
export interface DesktopBridge {
  readonly capabilities: DesktopCapabilities;
  getInfo(): Promise<DesktopPlatformInfo>;
  openExternal(url: string): Promise<void>;
  readonly window: {
    minimize(): Promise<void>;
    toggleMaximize(): Promise<WindowState>;
    close(): Promise<void>;
    getState(): Promise<WindowState>;
    setTitleBarOverlay?(input: WindowTitleBarOverlayRequest): Promise<void>;
    onStateChanged(listener: (state: WindowState) => void): () => void;
  };
  readonly hosts: {
    getCatalog(): Promise<ConnectionCatalogDocument>;
    setCatalog(catalog: ConnectionCatalogDocument): Promise<ConnectionCatalogDocument>;
    probe?(serverUrl: string): Promise<HostProbeResult>;
    verifyConnection?(connectionId: string): Promise<HostVerifyResult>;
    getBackgroundState?(): Promise<HostBackgroundStateMap>;
    onBackgroundChanged?(listener: (state: HostBackgroundStateMap) => void): () => void;
    onNotificationActivated?(listener: (payload: HostNotificationActivated) => void): () => void;
  };
  readonly notifications?: {
    show(input: DesktopShowNotificationRequest): Promise<void>;
    setBadgeCount(input: DesktopSetBadgeCountRequest): Promise<void>;
    clearRoom?(input: DesktopClearRoomNotificationsRequest): Promise<void>;
    onActivated(listener: (payload: DesktopNotificationActivated) => void): () => void;
  };
  readonly providers: {
    list(): Promise<LocalProviderSummary[]>;
    refresh(): Promise<LocalProviderSummary[]>;
    onStatusChanged(listener: (providers: LocalProviderSummary[]) => void): () => void;
    create?(input: LocalProviderCreateRequest): Promise<LocalProviderSummary>;
    update?(input: LocalProviderUpdateRequest): Promise<LocalProviderSummary>;
    remove?(instanceId: string): Promise<void>;
    login?(input: LocalProviderLoginRequest): Promise<LocalProviderLoginState>;
    submitLoginInput?(input: LocalProviderLoginInputRequest): Promise<LocalProviderLoginState>;
    cancelLogin?(input: LocalProviderLoginCancelRequest): Promise<LocalProviderLoginState>;
    onLoginStateChanged?(listener: (state: LocalProviderLoginState) => void): () => void;
    runTurn?(input: LocalProviderRunTurnRequest): Promise<{ started: boolean }>;
    cancelTurn?(runId: string): Promise<void>;
    respondApproval?(input: LocalProviderApprovalResponse): Promise<void>;
    onTurnEvent?(listener: (event: LocalProviderTurnEvent) => void): () => void;
  };
  readonly mcp?: {
    discoverLocal(): Promise<DiscoveredLocalMcpServer[]>;
    listSaved(): Promise<SavedLocalMcpServer[]>;
    saveServer(input: SaveLocalMcpServerRequest): Promise<SavedLocalMcpServer>;
    removeServer(id: string): Promise<void>;
  };
  readonly updater?: {
    getState(): Promise<DesktopUpdaterSnapshot>;
    updateSettings(patch: UpdaterUpdateSettingsRequest): Promise<DesktopUpdaterSnapshot>;
    checkApp(options?: { force?: boolean }): Promise<DesktopUpdaterSnapshot>;
    downloadApp(): Promise<DesktopUpdaterSnapshot>;
    installApp(): Promise<void>;
    checkProviders(options?: { force?: boolean }): Promise<DesktopUpdaterSnapshot>;
    updateProvider(kind: LocalProviderKind): Promise<DesktopUpdaterSnapshot>;
    updateAll(): Promise<DesktopUpdaterSnapshot>;
    onStateChanged(listener: (snapshot: DesktopUpdaterSnapshot) => void): () => void;
  };
}
