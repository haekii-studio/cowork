import fs from "node:fs";
import path from "node:path";
import { BrowserWindow, app, dialog, session, shell, systemPreferences } from "electron";
import { DESKTOP_IPC_CHANNELS } from "@fellow/desktop-contract";
import { BackgroundHostMonitor } from "./background-host-monitor.js";
import { HostIdentityGuard } from "./host-client.js";
import { readWindowState, registerIpcHandlers } from "./ipc.js";
import { installMediaPermissionHandler } from "./media-permissions.js";
import { installRemoteHeaderFilter } from "./network-headers.js";
import { DesktopNotificationController } from "./notification-controller.js";
import { ProcessTreeTracker } from "./process/windows-job.js";
import { ProviderRegistry } from "./providers/provider-registry.js";
import { ProviderStore } from "./providers/provider-store.js";
import {
  getAppOriginUrl,
  getAppScheme,
  isSameAppOrigin,
  registerAppProtocolHandler,
  registerPrivilegedSchemes,
} from "./protocol.js";
import { SecureCatalogStore, configureLinuxSecretStore } from "./secure-catalog.js";
import { DesktopTrayController } from "./tray-controller.js";
import { DesktopUpdaterCoordinator } from "./updater/desktop-updater.js";
import { attachWindowStatePersistence, loadWindowBounds } from "./window-state.js";
import {
  WindowRecoveryGuard,
  appendDesktopDiagnosticLog,
  buildRecoveryPageDataUrl,
} from "./window-recovery.js";
import { computeNextZoomLevel, resolveZoomShortcutAction } from "./zoom-shortcuts.js";

// 로컬 프로바이더 UX/IA 재설계 전까지 백그라운드 CLI 프로브·자동 업데이트를 비활성화합니다.
const LOCAL_PROVIDERS_ENABLED = false;

const devServerUrl =
  process.env.FELLOW_DEV_SERVER_URL?.trim() ||
  process.env.COWORK_DEV_SERVER_URL?.trim() ||
  process.env.COOP_DEV_SERVER_URL?.trim() ||
  null;
const isDev = Boolean(devServerUrl);
const appScheme = getAppScheme(isDev);
const appOriginUrl = getAppOriginUrl(isDev);

const WORKSPACE_TITLEBAR_HEIGHT = 36;
const MAC_TITLEBAR_HEIGHT = 36;

// app.whenReady() 전에 반드시 동기 실행
registerPrivilegedSchemes();
configureLinuxSecretStore();
if (process.platform === "win32") {
  app.setAppUserModelId("org.haekii.fellow.desktop");
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let notificationController: DesktopNotificationController | null = null;
let trayController: DesktopTrayController | null = null;
let isQuitting = false;

function resolveStaticRootDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "web");
  }
  // client/apps/desktop/dist/main.cjs -> client/apps/web/dist
  return path.resolve(__dirname, "../../web/dist");
}

function resolveAppIconPath(): string | undefined {
  const candidates = [
    path.join(resolveStaticRootDir(), "brand", "default-icon-512.png"),
    path.resolve(__dirname, "../../web/public/brand/default-icon-512.png"),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function updateMacTrafficLights(win: BrowserWindow): void {
  if (process.platform !== "darwin" || win.isDestroyed()) return;
  const zoomFactor = win.webContents.getZoomFactor() || 1;
  const y = Math.round((MAC_TITLEBAR_HEIGHT * zoomFactor) / 2 - 7);
  win.setWindowButtonPosition({ x: 16, y });
}

function pushWindowState(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  win.webContents.send(DESKTOP_IPC_CHANNELS.windowStateChanged, readWindowState(win));
}

function sendToMainWindow(channel: string, payload: unknown): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send(channel, payload);
}

function createMainWindow(): BrowserWindow {
  const userDataDir = app.getPath("userData");
  const windowStatePath = path.join(userDataDir, "window-state.json");
  const bounds = loadWindowBounds(windowStatePath);

  const isMac = process.platform === "darwin";
  const isLinux = process.platform === "linux";
  const appIconPath = resolveAppIconPath();

  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 520,
    minHeight: 600,
    show: false,
    backgroundColor: "#14161b",
    title: "Fellow",
    ...(appIconPath && !isMac ? { icon: appIconPath } : {}),
    titleBarStyle: isMac ? "hiddenInset" : "hidden",
    ...(isMac
      ? {}
      : {
          titleBarOverlay: {
            // Linux에서 완전 투명(#00000000)은 버그가 있어 최소 알파값을 사용합니다.
            color: isLinux ? "#01000000" : "#00000000",
            symbolColor: "#d4d4dc",
            height: WORKSPACE_TITLEBAR_HEIGHT,
          },
        }),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  if (bounds.isMaximized) {
    win.maximize();
  }

  attachWindowStatePersistence(win, windowStatePath);

  win.once("ready-to-show", () => {
    win.show();
    // 트레이로 숨긴 상태에서도 렌더러 WebSocket ping과 실시간 알림이 끊기지 않도록 절전 스로틀링을 끕니다.
    win.webContents.setBackgroundThrottling(false);
    updateMacTrafficLights(win);
  });

  win.on("close", (event) => {
    if (!isQuitting && trayController?.isActive()) {
      event.preventDefault();
      win.hide();
    }
  });

  win.on("maximize", () => pushWindowState(win));
  win.on("unmaximize", () => pushWindowState(win));
  win.on("enter-full-screen", () => pushWindowState(win));
  win.on("leave-full-screen", () => pushWindowState(win));
  win.on("focus", () => {
    notificationController?.notifyWindowFocused();
  });
  win.on("resize", () => updateMacTrafficLights(win));
  win.webContents.on("zoom-changed", () => {
    updateMacTrafficLights(win);
    pushWindowState(win);
  });

  win.webContents.on("before-input-event", (event, input) => {
    const action = resolveZoomShortcutAction(input);
    if (!action) return;
    event.preventDefault();
    const nextLevel = computeNextZoomLevel(win.webContents.getZoomLevel(), action);
    win.webContents.setZoomLevel(nextLevel);
    updateMacTrafficLights(win);
    pushWindowState(win);
  });

  win.webContents.on("will-navigate", (event, targetUrl) => {
    if (isSameAppOrigin(targetUrl, appScheme)) return;
    event.preventDefault();
    if (targetUrl.startsWith("http://") || targetUrl.startsWith("https://")) {
      void shell.openExternal(targetUrl);
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  win.on("closed", () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  const recoveryGuard = new WindowRecoveryGuard();
  const recoverWindow = (trigger: string, detail: Record<string, unknown>) => {
    appendDesktopDiagnosticLog(userDataDir, trigger, {
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron,
      platform: process.platform,
      ...detail,
    });
    if (win.isDestroyed()) return;
    const { shouldReload, attemptCount } = recoveryGuard.recordFailure();
    if (shouldReload) {
      setTimeout(() => {
        if (!win.isDestroyed()) {
          void win.loadURL(appOriginUrl);
        }
      }, 150);
      return;
    }
    const reasonLabel = `${String(detail.reason ?? detail.errorDescription ?? trigger)} (${attemptCount}회)`;
    void win.loadURL(buildRecoveryPageDataUrl(appOriginUrl, reasonLabel, "dark"));
  };

  win.webContents.on("did-finish-load", () => {
    if (isSameAppOrigin(win.webContents.getURL(), appScheme)) {
      recoveryGuard.reset();
    }
  });

  win.webContents.on("render-process-gone", (_event, details) => {
    if (details.reason === "clean-exit") return;
    recoverWindow("render-process-gone", {
      reason: details.reason,
      exitCode: details.exitCode,
    });
  });

  win.webContents.on(
    "did-fail-load",
    (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return;
      recoverWindow("did-fail-load", {
        errorCode,
        errorDescription,
        validatedURL,
      });
    },
  );

  win.webContents.on("unresponsive", () => {
    appendDesktopDiagnosticLog(userDataDir, "renderer-unresponsive", {
      appVersion: app.getVersion(),
      url: win.webContents.getURL(),
    });
  });

  void win.loadURL(appOriginUrl);
  return win;
}

if (gotSingleInstanceLock) {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    if (!mainWindow.isVisible()) {
      mainWindow.show();
    }
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    const userDataDir = app.getPath("userData");
    const appIconPath = resolveAppIconPath();
    if (process.platform === "darwin" && !app.isPackaged && appIconPath) {
      app.dock?.setIcon(appIconPath);
    }
    const catalogStore = new SecureCatalogStore(userDataDir);
    const providerStore = new ProviderStore(userDataDir);
    const processTracker = new ProcessTreeTracker();
    const hostGuard = new HostIdentityGuard();
    trayController = new DesktopTrayController({
      iconPath: appIconPath,
      getMainWindow: () => mainWindow,
      createMainWindow: () => {
        mainWindow = createMainWindow();
        return mainWindow;
      },
      onRequestQuit: () => {
        isQuitting = true;
        app.quit();
      },
    });
    trayController.start();
    notificationController = new DesktopNotificationController({
      getMainWindow: () => mainWindow,
      defaultIconPath: appIconPath,
      onBadgeCountChanged: (total) => {
        trayController?.setUnreadCount(total);
      },
    });
    const activeNotificationController = notificationController;
    const backgroundMonitor = new BackgroundHostMonitor({
      hostGuard,
      getMainWindow: () => mainWindow,
      appVersion: app.getVersion(),
      iconPath: appIconPath,
      onUnreadTotalChanged: (total) => {
        activeNotificationController.setInactiveBadgeCount(total);
      },
      onNotificationShown: () => {
        activeNotificationController.triggerAttentionIfUnfocused();
      },
    });
    const providerRegistry = new ProviderRegistry({
      store: providerStore,
      tracker: processTracker,
      userDataDir,
      onStatusChanged: (summaries) => {
        sendToMainWindow(DESKTOP_IPC_CHANNELS.providersStatusChanged, summaries);
      },
      onLoginStateChanged: (state) => {
        sendToMainWindow(DESKTOP_IPC_CHANNELS.providersLoginStateChanged, state);
      },
      onTurnEvent: (event) => {
        sendToMainWindow(DESKTOP_IPC_CHANNELS.providersTurnEvent, event);
      },
    });

    const updater = new DesktopUpdaterCoordinator({
      userDataDir,
      currentVersion: app.getVersion(),
      isPackaged: app.isPackaged,
      providerRegistry,
      processTracker,
      enableProviderUpdates: LOCAL_PROVIDERS_ENABLED,
      onStateChanged: (snapshot) => {
        sendToMainWindow(DESKTOP_IPC_CHANNELS.updaterStateChanged, snapshot);
      },
      beforeQuitAndInstall: async () => {
        isQuitting = true;
        trayController?.dispose();
        backgroundMonitor.dispose();
        await providerRegistry.dispose();
        await processTracker.dispose();
      },
    });

    app.on("child-process-gone", (_event, details) => {
      appendDesktopDiagnosticLog(userDataDir, "child-process-gone", {
        appVersion: app.getVersion(),
        electronVersion: process.versions.electron,
        platform: process.platform,
        type: details.type,
        reason: details.reason,
        exitCode: details.exitCode,
        serviceName: details.serviceName ?? null,
        name: details.name ?? null,
      });
      if (details.type === "GPU" && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.invalidate();
      }
    });

    const [initialCatalog] = await Promise.all([catalogStore.load(), providerStore.load()]);

    installRemoteHeaderFilter(session.defaultSession, appScheme, devServerUrl);
    installMediaPermissionHandler(session.defaultSession, {
      confirmMicrophone: async (origin) => {
        const options = {
          type: "question" as const,
          buttons: ["허용", "거부"],
          defaultId: 1,
          cancelId: 1,
          title: "마이크 권한 요청",
          message: `${origin}에서 마이크 사용을 요청했어요.`,
          detail: "음성 녹음이 필요한 인앱인지 확인한 뒤 허용해 주세요.",
        };
        const result =
          mainWindow && !mainWindow.isDestroyed()
            ? await dialog.showMessageBox(mainWindow, options)
            : await dialog.showMessageBox(options);
        return result.response === 0;
      },
      ensureOsMicrophoneAccess: async () => {
        if (process.platform !== "darwin") return true;
        if (systemPreferences.getMediaAccessStatus("microphone") === "granted") {
          return true;
        }
        return systemPreferences.askForMediaAccess("microphone");
      },
    });
    registerAppProtocolHandler({
      isDev,
      devServerUrl,
      staticRootDir: resolveStaticRootDir(),
      catalogStore,
      hostGuard,
      appVersion: app.getVersion(),
    });
    registerIpcHandlers({
      getMainWindow: () => mainWindow,
      catalogStore,
      hostGuard,
      backgroundMonitor,
      notificationController: activeNotificationController,
      providerRegistry,
      updater,
    });

    mainWindow = createMainWindow();
    backgroundMonitor.syncCatalog(initialCatalog);

    // UI 첫 렌더를 막지 않도록 초기 로컬 프로바이더 진단은 비동기로 수행합니다.
    if (LOCAL_PROVIDERS_ENABLED) {
      void providerRegistry.refresh({ force: false });
    }
    updater.startScheduler();

    app.on("before-quit", () => {
      isQuitting = true;
      trayController?.dispose();
      updater.dispose();
      backgroundMonitor.dispose();
      void providerRegistry.dispose().finally(() => {
        void processTracker.dispose();
      });
    });

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createMainWindow();
      } else if (mainWindow && !mainWindow.isVisible()) {
        mainWindow.show();
      }
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin" && !trayController?.isActive()) {
      app.quit();
    }
  });
}
