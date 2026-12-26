import { useSyncExternalStore } from "react";

export interface SavedMessageBookmark {
  messageId: string;
  roomId: string;
  roomTitle: string;
  senderName: string;
  bodyText: string;
  savedAt: string;
}

const STORAGE_KEY = "coop:bookmarks:v1";
const EMPTY_BOOKMARKS: SavedMessageBookmark[] = [];

let cachedBookmarks: SavedMessageBookmark[] | null = null;
const listeners = new Set<() => void>();

function readBookmarks(): SavedMessageBookmark[] {
  if (cachedBookmarks) return cachedBookmarks;
  if (typeof window === "undefined") return EMPTY_BOOKMARKS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      cachedBookmarks = [];
      return cachedBookmarks;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      cachedBookmarks = [];
      return cachedBookmarks;
    }
    cachedBookmarks = parsed.filter(
      (item): item is SavedMessageBookmark =>
        Boolean(
          item &&
            typeof item === "object" &&
            typeof (item as SavedMessageBookmark).messageId === "string" &&
            typeof (item as SavedMessageBookmark).roomId === "string",
        ),
    );
    return cachedBookmarks;
  } catch {
    cachedBookmarks = [];
    return cachedBookmarks;
  }
}

function saveBookmarks(next: SavedMessageBookmark[]): void {
  cachedBookmarks = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // 저장소 제한 환경에서는 메모리 상태만 유지합니다.
    }
  }
  for (const listener of listeners) {
    listener();
  }
}

export function toggleMessageBookmark(entry: Omit<SavedMessageBookmark, "savedAt">): boolean {
  const prev = readBookmarks();
  const exists = prev.some((item) => item.messageId === entry.messageId);
  if (exists) {
    saveBookmarks(prev.filter((item) => item.messageId !== entry.messageId));
    return false;
  }
  saveBookmarks([{ ...entry, savedAt: new Date().toISOString() }, ...prev]);
  return true;
}

export function removeMessageBookmark(messageId: string): void {
  const prev = readBookmarks();
  saveBookmarks(prev.filter((item) => item.messageId !== messageId));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== STORAGE_KEY) return;
    cachedBookmarks = null;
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

export function useSavedBookmarks(): SavedMessageBookmark[] {
  return useSyncExternalStore(subscribe, readBookmarks, () => EMPTY_BOOKMARKS);
}
