import { useSyncExternalStore } from "react";
import type {
  ConnectionCatalogDocument,
  HostBackgroundStateMap,
  HostProbeResult,
  HostProfile,
} from "@cowork/desktop-contract";
import { queryClient } from "@/app/providers/query-client";
import { setActiveHostRuntime } from "@/shared/api/host-connection";
import { generateUuid } from "@/shared/lib/random-uuid";
import { getDesktopBridge, isDesktopRuntime } from "@/shared/platform/runtime";

export interface HostMismatchNotice {
  connectionId: string;
  expectedHostId: string | null;
  actualHostId: string | null;
  message: string;
}

export interface HostCatalogState {
  initialized: boolean;
  catalog: ConnectionCatalogDocument;
  backgroundState: HostBackgroundStateMap;
  hostMismatch: HostMismatchNotice | null;
  switchingConnectionId: string | null;
}

const EMPTY_CATALOG: ConnectionCatalogDocument = {
  schemaVersion: 1,
  activeConnectionId: null,
  profiles: {},
  credentials: {},
};

let state: HostCatalogState = {
  initialized: false,
  catalog: EMPTY_CATALOG,
  backgroundState: {},
  hostMismatch: null,
  switchingConnectionId: null,
};

const listeners = new Set<() => void>();

function emit(patch: Partial<HostCatalogState>): void {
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

function getSnapshot(): HostCatalogState {
  return state;
}

export function useHostCatalogState(): HostCatalogState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function getHostCatalogSnapshot(): HostCatalogState {
  return state;
}

export function getActiveHostProfile(): HostProfile | null {
  const activeId = state.catalog.activeConnectionId;
  if (!activeId) return null;
  return state.catalog.profiles[activeId] ?? null;
}

export function hasUsableActiveHost(): boolean {
  if (!isDesktopRuntime()) return true;
  const profile = getActiveHostProfile();
  if (!profile) return false;
  if (state.hostMismatch && state.hostMismatch.connectionId === profile.connectionId) {
    return false;
  }
  return true;
}

export function getBackgroundUnreadTotal(
  backgroundState: HostBackgroundStateMap,
  activeConnectionId: string | null,
): number {
  let total = 0;
  for (const entry of Object.values(backgroundState)) {
    if (entry.connectionId === activeConnectionId) continue;
    total += entry.unreadNotifications;
  }
  return total;
}

function applyRuntimeFromCatalog(
  catalog: ConnectionCatalogDocument,
  options?: { suppressToken?: boolean },
): void {
  const activeId = catalog.activeConnectionId;
  const profile = activeId ? catalog.profiles[activeId] ?? null : null;
  const credential =
    activeId && !options?.suppressToken ? catalog.credentials[activeId] ?? null : null;

  setActiveHostRuntime({
    connectionId: profile?.connectionId ?? null,
    hostId: profile?.hostId ?? null,
    serverUrl: profile?.serverUrl ?? null,
    accessToken: credential?.accessToken ?? null,
    deviceId: catalog.deviceId ?? null,
  });
}

function ensureDeviceId(catalog: ConnectionCatalogDocument): ConnectionCatalogDocument {
  if (catalog.deviceId) return catalog;
  return {
    ...catalog,
    deviceId: generateUuid(),
  };
}

export function setBackgroundHostState(nextState: HostBackgroundStateMap): void {
  emit({ backgroundState: nextState });
}

export async function initDesktopHostCatalog(): Promise<void> {
  if (!isDesktopRuntime()) {
    emit({ initialized: true });
    return;
  }

  const bridge = getDesktopBridge();
  if (!bridge) {
    emit({ initialized: true });
    return;
  }

  const [rawCatalog, backgroundState] = await Promise.all([
    bridge.hosts.getCatalog(),
    bridge.hosts.getBackgroundState?.() ?? Promise.resolve<HostBackgroundStateMap>({}),
  ]);
  const catalog = ensureDeviceId(rawCatalog);

  const activeId = catalog.activeConnectionId;
  const activeProfile = activeId ? catalog.profiles[activeId] ?? null : null;
  const activeCred = activeId ? catalog.credentials[activeId] ?? null : null;

  let hostMismatch: HostMismatchNotice | null = null;
  if (activeProfile && activeCred && bridge.hosts.verifyConnection) {
    const verified = await bridge.hosts.verifyConnection(activeProfile.connectionId);
    if (!verified.ok && verified.reason === "HOST_MISMATCH") {
      hostMismatch = {
        connectionId: activeProfile.connectionId,
        expectedHostId: verified.expectedHostId,
        actualHostId: verified.actualHostId,
        message: verified.errorMessage,
      };
    }
  }

  applyRuntimeFromCatalog(catalog, { suppressToken: Boolean(hostMismatch) });
  emit({
    initialized: true,
    catalog,
    backgroundState,
    hostMismatch,
  });
}

export async function probeCoworkServer(serverUrl: string): Promise<HostProbeResult> {
  const bridge = getDesktopBridge();
  if (!bridge?.hosts.probe) {
    return {
      ok: false,
      errorCode: "UNREACHABLE",
      errorMessage: "이 환경에서는 서버 연결 탐색을 지원하지 않아요.",
      serverUrl: null,
      serverVersion: null,
    };
  }
  return bridge.hosts.probe(serverUrl);
}

export async function saveProbedHostAndActivate(input: {
  serverUrl: string;
  branding: {
    hostId: string;
    serverVersion: string;
    name: string;
    tagline: string;
    themeColor: string;
    hasCustomLogo: boolean;
    logoVersion: number;
    logoUrl: string;
  };
  label?: string;
  accentColor?: string | null;
}): Promise<HostProfile> {
  const bridge = getDesktopBridge();
  if (!bridge) {
    throw new Error("데스크톱 환경에서만 호스트를 저장할 수 있어요.");
  }

  const base = ensureDeviceId(state.catalog);
  const existing = Object.values(base.profiles).find(
    (p) => p.hostId === input.branding.hostId,
  );
  const connectionId = existing?.connectionId ?? generateUuid();
  const profile: HostProfile = {
    connectionId,
    hostId: input.branding.hostId,
    label: input.label?.trim() || existing?.label || input.branding.name,
    serverUrl: input.serverUrl,
    accentColor: input.accentColor ?? existing?.accentColor ?? input.branding.themeColor ?? null,
    lastConnectedAt: new Date().toISOString(),
    branding: {
      name: input.branding.name,
      tagline: input.branding.tagline,
      themeColor: input.branding.themeColor,
      hasCustomLogo: input.branding.hasCustomLogo,
      logoVersion: input.branding.logoVersion,
      logoUrl: input.branding.logoUrl,
      serverVersion: input.branding.serverVersion,
    },
  };

  const nextCatalog: ConnectionCatalogDocument = {
    ...base,
    activeConnectionId: connectionId,
    profiles: {
      ...base.profiles,
      [connectionId]: profile,
    },
  };

  const saved = await bridge.hosts.setCatalog(nextCatalog);
  const nextMismatch =
    state.hostMismatch?.connectionId === connectionId ? null : state.hostMismatch;
  applyRuntimeFromCatalog(saved);
  queryClient.clear();
  emit({ catalog: saved, hostMismatch: nextMismatch });
  return profile;
}

export async function saveActiveHostSession(token: {
  accessToken: string;
  expiresAt?: string | null;
}): Promise<void> {
  const bridge = getDesktopBridge();
  const activeId = state.catalog.activeConnectionId;
  if (!bridge || !activeId) return;

  const base = ensureDeviceId(state.catalog);
  const profile = base.profiles[activeId];
  const nextCatalog: ConnectionCatalogDocument = {
    ...base,
    profiles: profile
      ? {
          ...base.profiles,
          [activeId]: {
            ...profile,
            lastConnectedAt: new Date().toISOString(),
          },
        }
      : base.profiles,
    credentials: {
      ...base.credentials,
      [activeId]: {
        connectionId: activeId,
        accessToken: token.accessToken,
        refreshToken: null,
        expiresAt: token.expiresAt ?? null,
      },
    },
  };

  const saved = await bridge.hosts.setCatalog(nextCatalog);
  applyRuntimeFromCatalog(saved);
  emit({ catalog: saved, hostMismatch: null });
}

export async function clearActiveHostCredential(): Promise<void> {
  const bridge = getDesktopBridge();
  const activeId = state.catalog.activeConnectionId;
  if (!bridge || !activeId) return;

  const nextCreds = { ...state.catalog.credentials };
  delete nextCreds[activeId];
  const nextCatalog: ConnectionCatalogDocument = {
    ...ensureDeviceId(state.catalog),
    credentials: nextCreds,
  };

  const saved = await bridge.hosts.setCatalog(nextCatalog);
  applyRuntimeFromCatalog(saved);
  emit({ catalog: saved });
}

export async function switchActiveHost(
  connectionId: string,
): Promise<
  | { ok: true; hasCredential: boolean }
  | { ok: false; reason: string; errorMessage: string }
> {
  const bridge = getDesktopBridge();
  if (!bridge) {
    return { ok: false, reason: "UNSUPPORTED", errorMessage: "데스크톱 전용 기능이에요." };
  }

  const profile = state.catalog.profiles[connectionId];
  if (!profile) {
    return { ok: false, reason: "NOT_FOUND", errorMessage: "등록되지 않은 서버예요." };
  }

  emit({ switchingConnectionId: connectionId });
  try {
    const hasCredential = Boolean(state.catalog.credentials[connectionId]?.accessToken);
    if (hasCredential && bridge.hosts.verifyConnection) {
      const verified = await bridge.hosts.verifyConnection(connectionId);
      if (!verified.ok && verified.reason === "HOST_MISMATCH") {
        emit({
          hostMismatch: {
            connectionId,
            expectedHostId: verified.expectedHostId,
            actualHostId: verified.actualHostId,
            message: verified.errorMessage,
          },
        });
        return {
          ok: false,
          reason: "HOST_MISMATCH",
          errorMessage: verified.errorMessage,
        };
      }
    }

    const nextCatalog: ConnectionCatalogDocument = {
      ...ensureDeviceId(state.catalog),
      activeConnectionId: connectionId,
      profiles: {
        ...state.catalog.profiles,
        [connectionId]: {
          ...profile,
          lastConnectedAt: new Date().toISOString(),
        },
      },
    };

    const saved = await bridge.hosts.setCatalog(nextCatalog);
    applyRuntimeFromCatalog(saved);
    queryClient.clear();
    emit({ catalog: saved, hostMismatch: null });
    return { ok: true, hasCredential };
  } finally {
    emit({ switchingConnectionId: null });
  }
}

export async function removeHost(connectionId: string): Promise<void> {
  const bridge = getDesktopBridge();
  if (!bridge) return;

  const nextProfiles = { ...state.catalog.profiles };
  const nextCreds = { ...state.catalog.credentials };
  delete nextProfiles[connectionId];
  delete nextCreds[connectionId];

  const remainingIds = Object.keys(nextProfiles);
  const nextActiveId =
    state.catalog.activeConnectionId === connectionId
      ? (remainingIds[0] ?? null)
      : state.catalog.activeConnectionId;

  const nextCatalog: ConnectionCatalogDocument = {
    ...ensureDeviceId(state.catalog),
    activeConnectionId: nextActiveId,
    profiles: nextProfiles,
    credentials: nextCreds,
  };

  const saved = await bridge.hosts.setCatalog(nextCatalog);
  const nextMismatch =
    state.hostMismatch?.connectionId === connectionId ? null : state.hostMismatch;
  applyRuntimeFromCatalog(saved, { suppressToken: Boolean(nextMismatch) });
  queryClient.clear();
  emit({ catalog: saved, hostMismatch: nextMismatch });
}
