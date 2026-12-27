import type {
  DesktopUpdaterSnapshot,
  LocalProviderKind,
  UpdaterUpdateSettingsRequest,
} from "@cowork/desktop-contract";
import type { ProcessTreeTracker } from "../process/windows-job.js";
import type { ProviderRegistry } from "../providers/provider-registry.js";
import { AppUpdaterService, type ElectronAutoUpdaterAdapter } from "./app-updater.js";
import { ProviderUpdaterService } from "./provider-updater.js";
import { UpdaterSettingsStore } from "./updater-settings-store.js";

const INITIAL_CHECK_DELAY_MS = 15_000;
const PERIODIC_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
const PROVIDER_KINDS: readonly LocalProviderKind[] = ["claude", "codex", "antigravity"];

export interface DesktopUpdaterCoordinatorOptions {
  userDataDir: string;
  currentVersion: string;
  isPackaged: boolean;
  providerRegistry: ProviderRegistry;
  processTracker: ProcessTreeTracker;
  enableProviderUpdates?: boolean;
  onStateChanged: (snapshot: DesktopUpdaterSnapshot) => void;
  beforeQuitAndInstall?: () => Promise<void> | void;
  appAdapter?: ElectronAutoUpdaterAdapter;
  fetchFn?: typeof fetch;
}

/**
 * 데스크톱 앱 자체 업데이트와 로컬 프로바이더 CLI 업데이트를 통합 조율합니다.
 * T3 Code 스타일의 "모두 업데이트" 연쇄 실행과 유휴 백그라운드 정책 스케줄러를 제공합니다.
 */
export class DesktopUpdaterCoordinator {
  private readonly settingsStore: UpdaterSettingsStore;
  private readonly appUpdater: AppUpdaterService;
  private readonly providerUpdater: ProviderUpdaterService;
  private readonly providerRegistry: ProviderRegistry;
  private readonly enableProviderUpdates: boolean;
  private readonly onStateChanged: (snapshot: DesktopUpdaterSnapshot) => void;
  private updatingAll = false;
  private initialTimer: ReturnType<typeof setTimeout> | null = null;
  private periodicTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: DesktopUpdaterCoordinatorOptions) {
    this.providerRegistry = options.providerRegistry;
    this.enableProviderUpdates = options.enableProviderUpdates ?? true;
    this.onStateChanged = options.onStateChanged;
    this.settingsStore = new UpdaterSettingsStore(options.userDataDir, options.currentVersion);

    this.appUpdater = new AppUpdaterService({
      currentVersion: options.currentVersion,
      isPackaged: options.isPackaged,
      getSettings: () => this.settingsStore.getSnapshot(),
      beforeQuitAndInstall: options.beforeQuitAndInstall,
      adapter: options.appAdapter,
      fetchFn: options.fetchFn,
      onStateChange: () => this.emitSnapshot(),
    });

    this.providerUpdater = new ProviderUpdaterService({
      registry: options.providerRegistry,
      tracker: options.processTracker,
      fetchFn: options.fetchFn,
      onStateChange: () => this.emitSnapshot(),
    });
  }

  getSnapshot(): DesktopUpdaterSnapshot {
    return {
      settings: this.settingsStore.getSnapshot(),
      app: this.appUpdater.getState(),
      providers: this.providerUpdater.getState(),
      updatingAll: this.updatingAll,
    };
  }

  private emitSnapshot(): DesktopUpdaterSnapshot {
    const snap = this.getSnapshot();
    this.onStateChanged(snap);
    return snap;
  }

  startScheduler(): void {
    this.stopScheduler();
    const settings = this.settingsStore.getSnapshot();
    if (!settings.autoCheck) return;

    this.initialTimer = setTimeout(() => {
      void this.runBackgroundCheck();
    }, INITIAL_CHECK_DELAY_MS);
    this.periodicTimer = setInterval(() => {
      void this.runBackgroundCheck();
    }, PERIODIC_CHECK_INTERVAL_MS);
  }

  stopScheduler(): void {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = null;
    }
    if (this.periodicTimer) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
  }

  private async runBackgroundCheck(): Promise<void> {
    const settings = this.settingsStore.getSnapshot();
    if (!settings.autoCheck) return;

    if (!this.enableProviderUpdates) {
      await this.appUpdater.checkForUpdates();
      return;
    }

    await Promise.all([
      this.appUpdater.checkForUpdates(),
      this.providerUpdater.checkAll({ force: false }),
    ]);

    if (settings.autoUpdateProviders && !this.providerRegistry.hasAnyActiveTurn()) {
      const state = this.providerUpdater.getState();
      for (const kind of PROVIDER_KINDS) {
        if (state[kind].status === "update_available" && state[kind].canAutoUpdate) {
          if (this.providerRegistry.hasAnyActiveTurn()) break;
          await this.providerUpdater.updateProvider(kind);
        }
      }
    }
  }

  updateSettings(patch: UpdaterUpdateSettingsRequest): DesktopUpdaterSnapshot {
    const prev = this.settingsStore.getSnapshot();
    const next = this.settingsStore.update(patch);
    this.appUpdater.applySettings(next);
    if (prev.autoCheck !== next.autoCheck) {
      this.startScheduler();
    }
    return this.emitSnapshot();
  }

  async checkApp(): Promise<DesktopUpdaterSnapshot> {
    await this.appUpdater.checkForUpdates();
    return this.getSnapshot();
  }

  async downloadApp(): Promise<DesktopUpdaterSnapshot> {
    await this.appUpdater.downloadUpdate();
    return this.getSnapshot();
  }

  async installApp(): Promise<void> {
    await this.appUpdater.installUpdate();
  }

  async checkProviders(options?: { force?: boolean }): Promise<DesktopUpdaterSnapshot> {
    await this.providerUpdater.checkAll(options);
    return this.getSnapshot();
  }

  async updateProvider(kind: LocalProviderKind): Promise<DesktopUpdaterSnapshot> {
    await this.providerUpdater.updateProvider(kind);
    return this.getSnapshot();
  }

  async updateAll(): Promise<DesktopUpdaterSnapshot> {
    if (this.updatingAll) return this.getSnapshot();
    this.updatingAll = true;
    this.emitSnapshot();
    try {
      if (this.enableProviderUpdates) {
        const providerStates = this.providerUpdater.getState();
        for (const kind of PROVIDER_KINDS) {
          const item = providerStates[kind];
          if (item.status === "update_available" && item.canAutoUpdate) {
            await this.providerUpdater.updateProvider(kind);
          }
        }
      }
      const appState = this.appUpdater.getState();
      if (appState.status === "available" && appState.canAutoInstall) {
        await this.appUpdater.downloadUpdate();
      }
    } finally {
      this.updatingAll = false;
      this.emitSnapshot();
    }
    return this.getSnapshot();
  }

  dispose(): void {
    this.stopScheduler();
  }
}
