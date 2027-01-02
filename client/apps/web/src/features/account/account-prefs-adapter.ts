import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fellowApi, fellowQueryKeys } from "@/shared/api/fellow-api";
import type {
  AdminMessagingPolicyView,
  ClockFormat,
  ComposerSendKey,
  GlobalNotifyLevel,
  MobilePushDelaySeconds,
  TimelineDensity,
  UserPreferencesView,
} from "@/shared/api/types";

export type {
  GlobalNotifyLevel,
  MobilePushDelaySeconds,
  ComposerSendKey,
  TimelineDensity,
  ClockFormat,
};
export type AdminMessagingPolicy = Omit<AdminMessagingPolicyView, "updatedAt">;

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
  mobilePushDelaySeconds: MobilePushDelaySeconds;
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
  mobilePushDelaySeconds: 15,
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

export function useMyPreferencesQuery() {
  return useQuery({
    queryKey: fellowQueryKeys.myPreferences,
    queryFn: () => fellowApi.auth.getMyPreferences(),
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
  const delay = data.notificationPrefs.mobilePushDelaySeconds;
  const normalizedDelay: MobilePushDelaySeconds =
    delay === 0 || delay === 15 || delay === 30 || delay === 60 ? delay : 15;
  return {
    ...DEFAULT_NOTIFY_PREFS,
    ...data.notificationPrefs,
    mobilePushDelaySeconds: normalizedDelay,
  };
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
      fellowApi.auth.updateMyPreferences(payload),
    onSuccess: (updated) => {
      queryClient.setQueryData(fellowQueryKeys.myPreferences, updated);
    },
  });
  return useCallback(
    (payload: Partial<Omit<UserPreferencesView, "statusUpdatedAt" | "updatedAt">>) =>
      mutation.mutateAsync(payload),
    [mutation],
  );
}
