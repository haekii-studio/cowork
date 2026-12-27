import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import type { ChatMessageBookmarkView } from "@/shared/api/types";

export type SavedMessageBookmark = ChatMessageBookmarkView;

const EMPTY_BOOKMARKS: SavedMessageBookmark[] = [];

/**
 * 서버 chat_message_bookmarks 목록을 구독합니다.
 */
export function useSavedBookmarks(): SavedMessageBookmark[] {
  const { data } = useQuery({
    queryKey: coworkQueryKeys.messagingBookmarks,
    queryFn: () => coworkApi.messaging.listBookmarks(),
    staleTime: 20_000,
  });
  return data ?? EMPTY_BOOKMARKS;
}

export function useToggleMessageBookmark() {
  const queryClient = useQueryClient();
  const addMutation = useMutation({
    mutationFn: (messageId: string) => coworkApi.messaging.addBookmark(messageId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingBookmarks });
    },
  });
  const removeMutation = useMutation({
    mutationFn: (messageId: string) => coworkApi.messaging.removeBookmark(messageId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingBookmarks });
    },
  });

  return useCallback(
    async (messageId: string, currentlySaved: boolean): Promise<boolean> => {
      if (currentlySaved) {
        await removeMutation.mutateAsync(messageId);
        return false;
      }
      await addMutation.mutateAsync(messageId);
      return true;
    },
    [addMutation, removeMutation],
  );
}

export function useRemoveMessageBookmark() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (messageId: string) => coworkApi.messaging.removeBookmark(messageId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingBookmarks });
    },
  });

  return useCallback(
    (messageId: string) => {
      mutation.mutate(messageId);
    },
    [mutation],
  );
}
