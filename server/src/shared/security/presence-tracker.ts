export type TrackedPresenceStatus = "online" | "away" | "dnd" | "offline";

export interface PresenceConnectivityEvent {
  readonly userId: string;
  readonly connected: boolean;
}

export interface PresencePreferenceEvent {
  readonly userId: string;
  readonly preferredStatus: TrackedPresenceStatus;
}

type ConnectivityListener = (event: PresenceConnectivityEvent) => void;
type PreferenceListener = (event: PresencePreferenceEvent) => void;

const DEFAULT_OFFLINE_GRACE_MS = 6_000;

const connectionCounts = new Map<string, number>();
const connectedUsers = new Set<string>();
const offlineGraceTimers = new Map<string, ReturnType<typeof setTimeout>>();
const connectivityListeners = new Set<ConnectivityListener>();
const preferenceListeners = new Set<PreferenceListener>();

function emitConnectivity(event: PresenceConnectivityEvent): void {
  for (const listener of connectivityListeners) {
    try {
      listener(event);
    } catch {
      // 개별 리스너 예외가 접속 상태 전파를 막지 않도록 격리합니다.
    }
  }
}

/**
 * 사용자가 현재 활성 WebSocket 연결(또는 재연결 유예 구간)을 보유 중인지 반환합니다.
 */
export function isUserConnected(userId: string): boolean {
  return connectedUsers.has(userId);
}

/**
 * 실제 소켓 접속 여부와 사용자 선호 상태를 합성해 외부 노출 상태를 계산합니다.
 * 미접속 사용자는 선호 상태가 online/away/dnd여도 offline으로 표시합니다.
 */
export function resolveEffectivePresence(
  userId: string,
  preferredStatus: TrackedPresenceStatus | null | undefined,
): TrackedPresenceStatus {
  if (!isUserConnected(userId)) {
    return "offline";
  }
  return preferredStatus ?? "online";
}

export function markUserConnectionAdded(userId: string): void {
  const nextCount = (connectionCounts.get(userId) ?? 0) + 1;
  connectionCounts.set(userId, nextCount);

  const pendingTimer = offlineGraceTimers.get(userId);
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    offlineGraceTimers.delete(userId);
  }

  if (!connectedUsers.has(userId)) {
    connectedUsers.add(userId);
    emitConnectivity({ userId, connected: true });
  }
}

export function markUserConnectionRemoved(
  userId: string,
  graceMs: number = DEFAULT_OFFLINE_GRACE_MS,
): void {
  const prevCount = connectionCounts.get(userId) ?? 0;
  const nextCount = Math.max(0, prevCount - 1);
  if (nextCount > 0) {
    connectionCounts.set(userId, nextCount);
    return;
  }
  connectionCounts.delete(userId);

  if (!connectedUsers.has(userId)) {
    return;
  }

  const existingTimer = offlineGraceTimers.get(userId);
  if (existingTimer) {
    clearTimeout(existingTimer);
    offlineGraceTimers.delete(userId);
  }

  if (graceMs <= 0) {
    connectedUsers.delete(userId);
    emitConnectivity({ userId, connected: false });
    return;
  }

  // 새로고침·짧은 네트워크 단절 동안 초록불이 깜빡이지 않도록 유예 기간 뒤 offline으로 전환합니다.
  const timer = setTimeout(() => {
    offlineGraceTimers.delete(userId);
    if ((connectionCounts.get(userId) ?? 0) > 0) {
      return;
    }
    if (connectedUsers.delete(userId)) {
      emitConnectivity({ userId, connected: false });
    }
  }, graceMs);
  timer.unref?.();
  offlineGraceTimers.set(userId, timer);
}

export function emitPresencePreferenceChanged(
  userId: string,
  preferredStatus: TrackedPresenceStatus,
): void {
  for (const listener of preferenceListeners) {
    try {
      listener({ userId, preferredStatus });
    } catch {
      // 개별 리스너 예외가 선호 상태 저장 후처리를 막지 않도록 격리합니다.
    }
  }
}

export function subscribePresenceConnectivity(listener: ConnectivityListener): () => void {
  connectivityListeners.add(listener);
  return () => {
    connectivityListeners.delete(listener);
  };
}

export function subscribePresencePreferenceChanged(listener: PreferenceListener): () => void {
  preferenceListeners.add(listener);
  return () => {
    preferenceListeners.delete(listener);
  };
}

export function disposePresenceTracker(): void {
  for (const timer of offlineGraceTimers.values()) {
    clearTimeout(timer);
  }
  offlineGraceTimers.clear();
  connectionCounts.clear();
  connectedUsers.clear();
}

export function resetPresenceTrackerForTest(): void {
  disposePresenceTracker();
  connectivityListeners.clear();
  preferenceListeners.clear();
}
