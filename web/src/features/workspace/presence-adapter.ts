import { useSyncExternalStore } from "react";

export type PresenceStatus = "online" | "away" | "dnd" | "offline";

export interface UserPresenceState {
  status: PresenceStatus;
  message: string;
  clearLabel: string;
  updatedAt: string;
}

const STORAGE_KEY = "coop:presence:v1";

const DEFAULT_PRESENCE: UserPresenceState = {
  status: "online",
  message: "",
  clearLabel: "지우지 않음",
  updatedAt: "",
};

export const PRESENCE_META: Record<
  PresenceStatus,
  { label: string; color: string; hint?: string }
> = {
  online: { label: "온라인", color: "#16A34A" },
  away: { label: "자리 비움", color: "#D97706" },
  dnd: { label: "방해 금지", color: "#DC2626", hint: "알림 끔" },
  offline: { label: "오프라인 표시", color: "#A1A1AA" },
};

let cachedState: UserPresenceState | null = null;
const listeners = new Set<() => void>();

function readPresence(): UserPresenceState {
  if (cachedState) return cachedState;
  if (typeof window === "undefined") return DEFAULT_PRESENCE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      cachedState = DEFAULT_PRESENCE;
      return cachedState;
    }
    const parsed = JSON.parse(raw) as Partial<UserPresenceState>;
    const status: PresenceStatus =
      parsed.status === "away" || parsed.status === "dnd" || parsed.status === "offline"
        ? parsed.status
        : "online";
    cachedState = {
      status,
      message: typeof parsed.message === "string" ? parsed.message : "",
      clearLabel: typeof parsed.clearLabel === "string" ? parsed.clearLabel : "지우지 않음",
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    };
    return cachedState;
  } catch {
    cachedState = DEFAULT_PRESENCE;
    return cachedState;
  }
}

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function setMyPresence(patch: Partial<Omit<UserPresenceState, "updatedAt">>): void {
  const prev = readPresence();
  const next: UserPresenceState = {
    status: patch.status ?? prev.status,
    message: patch.message !== undefined ? patch.message : prev.message,
    clearLabel: patch.clearLabel !== undefined ? patch.clearLabel : prev.clearLabel,
    updatedAt: new Date().toISOString(),
  };
  cachedState = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // 저장소 접근 불가 시 메모리 상태만 유지합니다.
    }
  }
  emitChange();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== STORAGE_KEY) return;
    cachedState = null;
    listener();
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

export function useMyPresence(): UserPresenceState {
  return useSyncExternalStore(subscribe, readPresence, () => DEFAULT_PRESENCE);
}
