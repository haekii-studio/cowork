import { useCallback, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { PresenceStatus, UserPreferencesView } from "@/shared/api/types";

export type { PresenceStatus };

export interface UserPresenceState {
  status: PresenceStatus;
  message: string;
  clearLabel: string;
  updatedAt: string;
}

export interface UpdateMyPresenceOptions {
  onSuccess?: (updated: UserPreferencesView) => void;
  onError?: (err: unknown) => void;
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
 * 현재 사용자의 상태를 낙관적으로 즉시 반영하고 서버 DB에 저장합니다.
 * 실패하면 직전 스냅샷으로 롤백하고 한국어 오류 토스트를 표시합니다.
 */
export function useUpdateMyPresence() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const seqRef = useRef(0);
  const [inFlightCount, setInFlightCount] = useState(0);

  const mutation = useMutation({
    mutationFn: ({
      patch,
    }: {
      patch: Partial<Omit<UserPresenceState, "updatedAt">>;
      seq: number;
      options?: UpdateMyPresenceOptions;
    }) =>
      coworkApi.auth.updateMyPreferences({
        ...(patch.status !== undefined ? { presenceStatus: patch.status } : {}),
        ...(patch.message !== undefined ? { statusMessage: patch.message } : {}),
        ...(patch.clearLabel !== undefined ? { statusClearLabel: patch.clearLabel } : {}),
      }),
    onMutate: async ({ patch, seq }) => {
      await queryClient.cancelQueries({ queryKey: coworkQueryKeys.myPreferences });
      const previous = queryClient.getQueryData<UserPreferencesView>(
        coworkQueryKeys.myPreferences,
      );
      if (previous) {
        queryClient.setQueryData<UserPreferencesView>(coworkQueryKeys.myPreferences, {
          ...previous,
          ...(patch.status !== undefined ? { presenceStatus: patch.status } : {}),
          ...(patch.message !== undefined ? { statusMessage: patch.message } : {}),
          ...(patch.clearLabel !== undefined ? { statusClearLabel: patch.clearLabel } : {}),
          statusUpdatedAt: new Date().toISOString(),
        });
      }
      return { previous, seq };
    },
    onError: (err, { seq, options }, context) => {
      if (context && seq === seqRef.current) {
        queryClient.setQueryData(coworkQueryKeys.myPreferences, context.previous);
      }
      toast.show({
        title:
          err instanceof ProblemDetailsError
            ? err.message
            : "상태를 변경하지 못했어요. 잠시 후 다시 시도해 주세요.",
        color: "danger",
      });
      options?.onError?.(err);
    },
    onSuccess: (updated: UserPreferencesView, { seq, options }) => {
      if (seq === seqRef.current) {
        queryClient.setQueryData(coworkQueryKeys.myPreferences, updated);
        void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.me });
        void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingDirectory });
      }
      options?.onSuccess?.(updated);
    },
    onSettled: () => {
      setInFlightCount((prev) => Math.max(0, prev - 1));
    },
  });

  const updatePresence = useCallback(
    (
      patch: Partial<Omit<UserPresenceState, "updatedAt">>,
      options?: UpdateMyPresenceOptions,
    ) => {
      seqRef.current += 1;
      const seq = seqRef.current;
      setInFlightCount((prev) => prev + 1);
      mutation.mutate({ patch, seq, options });
    },
    [mutation],
  );

  return {
    updatePresence,
    isPending: inFlightCount > 0,
  };
}
