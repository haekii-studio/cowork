import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import type { PresenceStatus, UserPreferencesView } from "@/shared/api/types";

export type { PresenceStatus };

export interface UserPresenceState {
  status: PresenceStatus;
  message: string;
  clearLabel: string;
  updatedAt: string;
}

export const PRESENCE_META: Record<
  PresenceStatus,
  { label: string; color: string; hint?: string }
> = {
  online: { label: "온라인", color: "#16A34A" },
  away: { label: "자리 비움", color: "#D97706" },
  dnd: { label: "방해 금지", color: "#DC2626", hint: "알림 끔" },
  offline: { label: "오프라인 표시", color: "#A1A1AA" },
};

const DEFAULT_PRESENCE: UserPresenceState = {
  status: "online",
  message: "",
  clearLabel: "지우지 않음",
  updatedAt: "",
};

/**
 * 현재 사용자의 서버 상태(user_preferences)를 구독합니다.
 */
export function useMyPresence(): UserPresenceState {
  const { data } = useQuery({
    queryKey: coworkQueryKeys.myPreferences,
    queryFn: () => coworkApi.auth.getMyPreferences(),
    staleTime: 30_000,
  });

  if (!data) return DEFAULT_PRESENCE;
  return {
    status: data.presenceStatus,
    message: data.statusMessage,
    clearLabel: data.statusClearLabel,
    updatedAt: data.statusUpdatedAt ?? "",
  };
}

/**
 * 현재 사용자의 상태를 서버 DB에 저장하고 캐시를 즉시 갱신합니다.
 */
export function useUpdateMyPresence() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (patch: Partial<Omit<UserPresenceState, "updatedAt">>) =>
      coworkApi.auth.updateMyPreferences({
        ...(patch.status !== undefined ? { presenceStatus: patch.status } : {}),
        ...(patch.message !== undefined ? { statusMessage: patch.message } : {}),
        ...(patch.clearLabel !== undefined ? { statusClearLabel: patch.clearLabel } : {}),
      }),
    onSuccess: (updated: UserPreferencesView) => {
      queryClient.setQueryData(coworkQueryKeys.myPreferences, updated);
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.me });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingDirectory });
    },
  });

  return useCallback(
    (patch: Partial<Omit<UserPresenceState, "updatedAt">>) => {
      mutation.mutate(patch);
    },
    [mutation],
  );
}
