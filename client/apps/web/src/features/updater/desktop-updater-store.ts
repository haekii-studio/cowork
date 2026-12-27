import { useSyncExternalStore } from "react";
import type {
  DesktopUpdaterSnapshot,
  LocalProviderKind,
  ProviderUpdateItem,
  UpdaterUpdateSettingsRequest,
} from "@cowork/desktop-contract";
import {
  getDesktopBridge,
  isDesktopRuntime,
  isLocalProvidersUiEnabled,
} from "@/shared/platform/runtime";

interface UpdaterStoreState {
  snapshot: DesktopUpdaterSnapshot | null;
  checkingAll: boolean;
}

let state: UpdaterStoreState = {
  snapshot: null,
  checkingAll: false,
};

const listeners = new Set<() => void>();

function emit(patch: Partial<UpdaterStoreState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let initialized = false;
let cleanupFn: (() => void) | null = null;

export function initDesktopUpdaterBridge(): () => void {
  if (!isDesktopRuntime()) return () => undefined;
  const bridge = getDesktopBridge();
  if (!bridge?.updater) return () => undefined;
  if (initialized) return cleanupFn ?? (() => undefined);
  initialized = true;

  void bridge.updater
    .getState()
    .then((snapshot) => emit({ snapshot }))
    .catch(() => undefined);

  const unsub = bridge.updater.onStateChanged((snapshot) => {
    emit({ snapshot });
  });

  cleanupFn = () => {
    unsub();
    initialized = false;
    cleanupFn = null;
  };
  return cleanupFn;
}

export function useDesktopUpdaterState(): DesktopUpdaterSnapshot | null {
  return useSyncExternalStore(
    subscribe,
    () => state.snapshot,
    () => null,
  );
}

export function useDesktopUpdaterCheckingAll(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => state.checkingAll,
    () => false,
  );
}

export function useProviderUpdateItem(kind: LocalProviderKind): ProviderUpdateItem | null {
  return useSyncExternalStore(
    subscribe,
    () => state.snapshot?.providers[kind] ?? null,
    () => null,
  );
}

export interface PendingUpdateSummary {
  total: number;
  appAvailable: boolean;
  appNeedsDownload: boolean;
  appDownloaded: boolean;
  providerKinds: LocalProviderKind[];
}

export function getPendingUpdateSummary(
  snapshot: DesktopUpdaterSnapshot | null,
): PendingUpdateSummary {
  if (!snapshot) {
    return {
      total: 0,
      appAvailable: false,
      appNeedsDownload: false,
      appDownloaded: false,
      providerKinds: [],
    };
  }
  const appDownloaded = snapshot.app.status === "downloaded";
  const appNeedsDownload = snapshot.app.status === "available";
  const appAvailable = appNeedsDownload || appDownloaded;
  const providerKinds: LocalProviderKind[] = [];
  if (isLocalProvidersUiEnabled()) {
    for (const kind of ["claude", "codex", "antigravity"] as const) {
      if (snapshot.providers[kind]?.status === "update_available") {
        providerKinds.push(kind);
      }
    }
  }
  return {
    total: (appAvailable ? 1 : 0) + providerKinds.length,
    appAvailable,
    appNeedsDownload,
    appDownloaded,
    providerKinds,
  };
}

export async function checkAllUpdates(options?: { force?: boolean }): Promise<void> {
  const bridge = getDesktopBridge();
  if (!bridge?.updater) return;
  emit({ checkingAll: true });
  try {
    if (isLocalProvidersUiEnabled()) {
      await Promise.all([
        bridge.updater.checkApp(options),
        bridge.updater.checkProviders(options),
      ]);
    } else {
      await bridge.updater.checkApp(options);
    }
  } finally {
    emit({ checkingAll: false });
  }
}

export async function updateUpdaterSettings(patch: UpdaterUpdateSettingsRequest): Promise<void> {
  const bridge = getDesktopBridge();
  if (!bridge?.updater) return;
  const next = await bridge.updater.updateSettings(patch);
  emit({ snapshot: next });
}

export async function downloadAppUpdate(): Promise<void> {
  const bridge = getDesktopBridge();
  if (!bridge?.updater) return;
  const next = await bridge.updater.downloadApp();
  emit({ snapshot: next });
}

export async function installAppUpdate(): Promise<void> {
  const bridge = getDesktopBridge();
  if (!bridge?.updater) return;
  await bridge.updater.installApp();
}

export async function updateLocalProviderCli(kind: LocalProviderKind): Promise<void> {
  const bridge = getDesktopBridge();
  if (!bridge?.updater) return;
  const next = await bridge.updater.updateProvider(kind);
  emit({ snapshot: next });
}

export async function runUpdateAll(): Promise<void> {
  const bridge = getDesktopBridge();
  if (!bridge?.updater) return;
  const next = await bridge.updater.updateAll();
  emit({ snapshot: next });
}
