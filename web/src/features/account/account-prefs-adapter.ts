import { useSyncExternalStore } from "react";

export type GlobalNotifyLevel = "all" | "mentions" | "off";
export type ComposerSendKey = "enter" | "ctrl_enter";
export type TimelineDensity = "comfortable" | "compact";
export type ClockFormat = "24h" | "12h";

export interface StatusPresetItem {
  id: string;
  label: string;
  clearLabel: string;
}

export interface AllowedToolGrant {
  id: string;
  toolName: string;
  scopeLabel: string;
  grantedDate: string;
}

export interface AccountProfilePrefs {
  bio: string;
  timezone: string;
  statusPresets: StatusPresetItem[];
}

export interface AccountNotificationPrefs {
  globalLevel: GlobalNotifyLevel;
  dndEnabled: boolean;
  dndStart: string;
  dndEnd: string;
  dndWeekends: boolean;
  pushEnabled: boolean;
  emailDigestEnabled: boolean;
  approvalPriorityEnabled: boolean;
  soundEnabled: boolean;
  keywords: string[];
}

export interface AccountChatPrefs {
  sendKey: ComposerSendKey;
  density: TimelineDensity;
  clockFormat: ClockFormat;
  linkPreviews: boolean;
  codeWrap: boolean;
  expandThinking: boolean;
  showToolPayload: boolean;
  showModelMeta: boolean;
  allowedTools: AllowedToolGrant[];
}

export interface AdminMessagingPolicy {
  defaultChannelIds: string[];
  editWindowHours: number;
  maxAttachmentMb: number;
  linkPreviewEnabled: boolean;
  approvalRoles: string[];
  monthlyBudgetUsd: number;
  currentMonthUsageUsd: number;
  allowModelOverride: boolean;
}

const PROFILE_KEY = "coop:account-profile-prefs:v1";
const NOTIFY_KEY = "coop:account-notify-prefs:v1";
const CHAT_KEY = "coop:account-chat-prefs:v1";
const POLICY_KEY = "coop:admin-messaging-policy:v1";

const DEFAULT_PROFILE_PREFS: AccountProfilePrefs = {
  bio: "",
  timezone: "Asia/Seoul (UTC+9)",
  statusPresets: [
    { id: "focus", label: "집중 작업 중", clearLabel: "2시간" },
    { id: "meeting", label: "회의 중", clearLabel: "1시간" },
    { id: "lunch", label: "점심 식사", clearLabel: "1시간" },
    { id: "vacation", label: "휴가 중", clearLabel: "직접 해제" },
  ],
};

const DEFAULT_NOTIFY_PREFS: AccountNotificationPrefs = {
  globalLevel: "mentions",
  dndEnabled: true,
  dndStart: "19:00",
  dndEnd: "09:00",
  dndWeekends: true,
  pushEnabled: true,
  emailDigestEnabled: true,
  approvalPriorityEnabled: true,
  soundEnabled: false,
  keywords: ["장애", "배포", "긴급"],
};

const DEFAULT_CHAT_PREFS: AccountChatPrefs = {
  sendKey: "enter",
  density: "comfortable",
  clockFormat: "24h",
  linkPreviews: true,
  codeWrap: true,
  expandThinking: false,
  showToolPayload: true,
  showModelMeta: true,
  allowedTools: [
    {
      id: "grant-ontology",
      toolName: "ontology_search",
      scopeLabel: "전역 읽기 전용",
      grantedDate: "12월 20일",
    },
    {
      id: "grant-github",
      toolName: "github_pr_diff",
      scopeLabel: "#플랫폼-개발 · 읽기",
      grantedDate: "12월 22일",
    },
    {
      id: "grant-files",
      toolName: "file_read",
      scopeLabel: "문서 허브 · 읽기",
      grantedDate: "12월 23일",
    },
  ],
};

const DEFAULT_MESSAGING_POLICY: AdminMessagingPolicy = {
  defaultChannelIds: [],
  editWindowHours: 24,
  maxAttachmentMb: 25,
  linkPreviewEnabled: true,
  approvalRoles: ["소유자", "관리자"],
  monthlyBudgetUsd: 250,
  currentMonthUsageUsd: 105,
  allowModelOverride: true,
};

function makeStore<T>(key: string, fallback: T) {
  let cached: T | null = null;
  const listeners = new Set<() => void>();

  const read = (): T => {
    if (cached !== null) return cached;
    if (typeof window === "undefined") return fallback;
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) {
        cached = fallback;
        return cached;
      }
      const parsed = JSON.parse(raw) as Partial<T>;
      cached = { ...fallback, ...parsed };
      return cached;
    } catch {
      cached = fallback;
      return cached;
    }
  };

  const write = (next: T): void => {
    cached = next;
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // 저장소 접근 불가 시 메모리 상태만 유지합니다.
      }
    }
    for (const listener of listeners) listener();
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    const onStorage = (ev: StorageEvent) => {
      if (ev.key !== key) return;
      cached = null;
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
  };

  return { read, write, subscribe };
}

const profileStore = makeStore<AccountProfilePrefs>(PROFILE_KEY, DEFAULT_PROFILE_PREFS);
const notifyStore = makeStore<AccountNotificationPrefs>(NOTIFY_KEY, DEFAULT_NOTIFY_PREFS);
const chatStore = makeStore<AccountChatPrefs>(CHAT_KEY, DEFAULT_CHAT_PREFS);
const policyStore = makeStore<AdminMessagingPolicy>(POLICY_KEY, DEFAULT_MESSAGING_POLICY);

export const loadProfilePrefs = () => profileStore.read();
export const saveProfilePrefs = (next: AccountProfilePrefs) => profileStore.write(next);
export const useProfilePrefs = () =>
  useSyncExternalStore(profileStore.subscribe, profileStore.read, () => DEFAULT_PROFILE_PREFS);

export const loadNotifyPrefs = () => notifyStore.read();
export const saveNotifyPrefs = (next: AccountNotificationPrefs) => notifyStore.write(next);
export const useNotifyPrefs = () =>
  useSyncExternalStore(notifyStore.subscribe, notifyStore.read, () => DEFAULT_NOTIFY_PREFS);

export const loadChatPrefs = () => chatStore.read();
export const saveChatPrefs = (next: AccountChatPrefs) => chatStore.write(next);
export const useChatPrefs = () =>
  useSyncExternalStore(chatStore.subscribe, chatStore.read, () => DEFAULT_CHAT_PREFS);

export const loadAdminMessagingPolicy = () => policyStore.read();
export const saveAdminMessagingPolicy = (next: AdminMessagingPolicy) => policyStore.write(next);
export const useAdminMessagingPolicy = () =>
  useSyncExternalStore(policyStore.subscribe, policyStore.read, () => DEFAULT_MESSAGING_POLICY);
