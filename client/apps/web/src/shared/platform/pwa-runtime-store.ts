import { useSyncExternalStore } from "react";

export interface PwaRuntimeState {
  updateAvailable: boolean;
  updating: boolean;
  updateDismissed: boolean;
  online: boolean;
}

let state: PwaRuntimeState = {
  updateAvailable: false,
  updating: false,
  updateDismissed: false,
  online: typeof navigator === "undefined" ? true : navigator.onLine,
};

let pendingApplyHandler: (() => void) | null = null;
let updateCheckHandler: ((options?: { delayMs?: number; force?: boolean }) => void) | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function setState(patch: Partial<PwaRuntimeState>): void {
  state = { ...state, ...patch };
  emit();
}

export function registerPwaUpdateChecker(
  checker: ((options?: { delayMs?: number; force?: boolean }) => void) | null,
): void {
  updateCheckHandler = checker;
}

export function triggerPwaUpdateCheck(options?: { delayMs?: number; force?: boolean }): void {
  updateCheckHandler?.(options);
}

export function markPwaUpdateReady(applyFn: () => void): void {
  pendingApplyHandler = applyFn;
  setState({
    updateAvailable: true,
    updating: false,
    updateDismissed: false,
  });
}

export function applyPwaUpdate(): void {
  if (!pendingApplyHandler || state.updating) return;
  setState({ updating: true });
  pendingApplyHandler();
}

export function dismissPwaUpdate(): void {
  if (!state.updateAvailable || state.updateDismissed) return;
  setState({ updateDismissed: true });
}

export function setPwaOnlineStatus(online: boolean): void {
  if (state.online === online) return;
  setState({ online });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): PwaRuntimeState {
  return state;
}

export function usePwaRuntimeState(): PwaRuntimeState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
