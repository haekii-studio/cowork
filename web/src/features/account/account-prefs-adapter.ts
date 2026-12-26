import { useCallback, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import type {
  ClockFormat,
  ComposerSendKey,
  GlobalNotifyLevel,
  TimelineDensity,
  UserPreferencesView,
} from "@/shared/api/types";

export type { GlobalNotifyLevel, ComposerSendKey, TimelineDensity, ClockFormat };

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
  allowedTools: [],
};

const POLICY_KEY = "coop:admin-messaging-policy:v1";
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

function makePolicyStore(key: string, fallback: AdminMessagingPolicy) {
  let cached: AdminMessagingPolicy | null = null;
  const listeners = new Set<() => void>();
  const read = (): AdminMessagingPolicy => {
    if (cached !== null) return cached;
    if (typeof window === "undefined") return fallback;
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) {
        cached = fallback;
        return cached;
      }
      cached = { ...fallback, ...(JSON.parse(raw) as Partial<AdminMessagingPolicy>) };
      return cached;
    } catch {
      cached = fallback;
      return cached;
    }
  };
  const write = (next: AdminMessagingPolicy): void => {
    cached = next;
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // 무시
      }
    }
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  return { read, write, subscribe };
}

const policyStore = makePolicyStore(POLICY_KEY, DEFAULT_MESSAGING_POLICY);

export function useMyPreferencesQuery() {
  return useQuery({
    queryKey: denQueryKeys.myPreferences,
    queryFn: () => denApi.auth.getMyPreferences(),
    staleTime: 30_000,
  });
}

export function extractProfilePrefs(data?: UserPreferencesView): AccountProfilePrefs {
  if (!data) return DEFAULT_PROFILE_PREFS;
  return {
    bio: data.bio,
    timezone: data.timezone,
    statusPresets: data.statusPresets,
  };
}

export function extractNotifyPrefs(data?: UserPreferencesView): AccountNotificationPrefs {
  if (!data) return DEFAULT_NOTIFY_PREFS;
  return data.notificationPrefs;
}

export function extractChatPrefs(data?: UserPreferencesView): AccountChatPrefs {
  if (!data) return DEFAULT_CHAT_PREFS;
  return data.chatPrefs;
}

export function useProfilePrefs(): AccountProfilePrefs {
  return extractProfilePrefs(useMyPreferencesQuery().data);
}

export function useNotifyPrefs(): AccountNotificationPrefs {
  return extractNotifyPrefs(useMyPreferencesQuery().data);
}

export function useChatPrefs(): AccountChatPrefs {
  return extractChatPrefs(useMyPreferencesQuery().data);
}

export function useSavePreferencesMutation() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (payload: Partial<Omit<UserPreferencesView, "statusUpdatedAt" | "updatedAt">>) =>
      denApi.auth.updateMyPreferences(payload),
    onSuccess: (updated) => {
      queryClient.setQueryData(denQueryKeys.myPreferences, updated);
    },
  });
  return useCallback(
    (payload: Partial<Omit<UserPreferencesView, "statusUpdatedAt" | "updatedAt">>) =>
      mutation.mutateAsync(payload),
    [mutation],
  );
}

export const saveAdminMessagingPolicy = (next: AdminMessagingPolicy) => policyStore.write(next);
export const useAdminMessagingPolicy = () =>
  useSyncExternalStore(policyStore.subscribe, policyStore.read, () => DEFAULT_MESSAGING_POLICY);
