import { useSyncExternalStore } from "react";

export type RoomNotifyMode = "all" | "mentions" | "mute";
export type RoomKindOverride = "channel_public" | "channel_private" | "group";
export type AgentApprovalPolicy = "ask_all" | "read_auto" | "trusted_read";

export interface RoomPref {
  roomType?: RoomKindOverride;
  notifyMode?: RoomNotifyMode;
  hidden?: boolean;
  archived?: boolean;
  defaultBotIds?: string[];
  /** 에이전트 1:1 DM 오버라이드 (C-7) */
  overrideModel?: string | null;
  overrideThinking?: "꺼짐" | "낮음" | "보통" | "높음" | null;
  approvalPolicy?: AgentApprovalPolicy;
  retentionDays?: number;
}

const STORAGE_KEY = "coop:room-prefs:v1";
const EMPTY_STORE: Record<string, RoomPref> = {};

let cachedStore: Record<string, RoomPref> | null = null;
const listeners = new Set<() => void>();

function readStore(): Record<string, RoomPref> {
  if (cachedStore) return cachedStore;
  if (typeof window === "undefined") return EMPTY_STORE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      cachedStore = {};
      return cachedStore;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") {
      cachedStore = {};
      return cachedStore;
    }
    cachedStore = parsed as Record<string, RoomPref>;
    return cachedStore;
  } catch {
    cachedStore = {};
    return cachedStore;
  }
}

function writeStore(next: Record<string, RoomPref>): void {
  cachedStore = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // 저장소 접근 불가 시 메모리 상태만 유지합니다.
    }
  }
  for (const listener of listeners) {
    listener();
  }
}

export function getRoomPref(roomId: string): RoomPref {
  return readStore()[roomId] ?? {};
}

export function updateRoomPref(roomId: string, patch: Partial<RoomPref>): void {
  const prev = readStore();
  writeStore({
    ...prev,
    [roomId]: {
      ...(prev[roomId] ?? {}),
      ...patch,
    },
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== STORAGE_KEY) return;
    cachedStore = null;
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

export function useAllRoomPrefs(): Record<string, RoomPref> {
  return useSyncExternalStore(subscribe, readStore, () => EMPTY_STORE);
}

export function useRoomPref(roomId: string | null | undefined): RoomPref {
  const all = useAllRoomPrefs();
  if (!roomId) return {};
  return all[roomId] ?? {};
}
