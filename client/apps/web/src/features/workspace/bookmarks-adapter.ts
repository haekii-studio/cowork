import { useCallback, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { ChatMessageBookmarkView } from "@/shared/api/types";

export type SavedMessageBookmark = ChatMessageBookmarkView;

export type BookmarkPreviewInput = Partial<
  Pick<SavedMessageBookmark, "roomId" | "roomTitle" | "senderName" | "bodyText">
>;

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
  const toast = useToast();
  const inFlightRef = useRef<Set<string>>(new Set());

  const addMutation = useMutation({
    mutationFn: ({ messageId }: { messageId: string; preview?: BookmarkPreviewInput }) =>
      coworkApi.messaging.addBookmark(messageId),
    onMutate: async ({ messageId, preview }) => {
      await queryClient.cancelQueries({ queryKey: coworkQueryKeys.messagingBookmarks });
      const previous = queryClient.getQueryData<SavedMessageBookmark[]>(
        coworkQueryKeys.messagingBookmarks,
      );
      queryClient.setQueryData<SavedMessageBookmark[]>(
        coworkQueryKeys.messagingBookmarks,
        (prev) => {
          const list = prev ?? [];
          if (list.some((b) => b.messageId === messageId)) return list;
          const optimistic: SavedMessageBookmark = {
            messageId,
            roomId: preview?.roomId ?? "",
            roomTitle: preview?.roomTitle ?? "",
            senderName: preview?.senderName ?? "",
            bodyText: preview?.bodyText ?? "",
            savedAt: new Date().toISOString(),
          };
          return [optimistic, ...list];
        },
      );
      return { previous };
    },
    onSuccess: (created) => {
      queryClient.setQueryData<SavedMessageBookmark[]>(
        coworkQueryKeys.messagingBookmarks,
        (prev) => {
          const list = prev ?? [];
          const exists = list.some((b) => b.messageId === created.messageId);
          return exists
            ? list.map((b) => (b.messageId === created.messageId ? created : b))
            : [created, ...list];
        },
      );
    },
    onError: (err, _vars, context) => {
      if (context) {
        queryClient.setQueryData(coworkQueryKeys.messagingBookmarks, context.previous);
      }
      toast.show({
        title:
          err instanceof ProblemDetailsError
            ? err.message
            : "북마크를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
        color: "danger",
      });
    },
    onSettled: (_data, _err, { messageId }) => {
      inFlightRef.current.delete(messageId);
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingBookmarks });
    },
  });

  const removeMutation = useMutation({
    mutationFn: (messageId: string) => coworkApi.messaging.removeBookmark(messageId),
    onMutate: async (messageId) => {
      await queryClient.cancelQueries({ queryKey: coworkQueryKeys.messagingBookmarks });
      const previous = queryClient.getQueryData<SavedMessageBookmark[]>(
        coworkQueryKeys.messagingBookmarks,
      );
      queryClient.setQueryData<SavedMessageBookmark[]>(
        coworkQueryKeys.messagingBookmarks,
        (prev) => (prev ?? []).filter((b) => b.messageId !== messageId),
      );
      return { previous };
    },
    onError: (err, _messageId, context) => {
      if (context) {
        queryClient.setQueryData(coworkQueryKeys.messagingBookmarks, context.previous);
      }
      toast.show({
        title:
          err instanceof ProblemDetailsError
            ? err.message
            : "북마크를 해제하지 못했어요. 잠시 후 다시 시도해 주세요.",
        color: "danger",
      });
    },
    onSettled: (_data, _err, messageId) => {
      inFlightRef.current.delete(messageId);
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingBookmarks });
    },
  });

  return useCallback(
    async (
      messageId: string,
      currentlySaved: boolean,
      preview?: BookmarkPreviewInput,
    ): Promise<boolean> => {
      if (inFlightRef.current.has(messageId)) {
        throw new Error("BOOKMARK_IN_FLIGHT");
      }
      inFlightRef.current.add(messageId);
      if (currentlySaved) {
        await removeMutation.mutateAsync(messageId);
        return false;
      }
      await addMutation.mutateAsync({ messageId, preview });
      return true;
    },
    [addMutation, removeMutation],
  );
}

export function useRemoveMessageBookmark() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const inFlightRef = useRef<Set<string>>(new Set());

  const mutation = useMutation({
    mutationFn: (messageId: string) => coworkApi.messaging.removeBookmark(messageId),
    onMutate: async (messageId) => {
      await queryClient.cancelQueries({ queryKey: coworkQueryKeys.messagingBookmarks });
      const previous = queryClient.getQueryData<SavedMessageBookmark[]>(
        coworkQueryKeys.messagingBookmarks,
      );
      queryClient.setQueryData<SavedMessageBookmark[]>(
        coworkQueryKeys.messagingBookmarks,
        (prev) => (prev ?? []).filter((b) => b.messageId !== messageId),
      );
      return { previous };
    },
    onError: (err, _messageId, context) => {
      if (context) {
        queryClient.setQueryData(coworkQueryKeys.messagingBookmarks, context.previous);
      }
      toast.show({
        title:
          err instanceof ProblemDetailsError
            ? err.message
            : "북마크를 해제하지 못했어요. 잠시 후 다시 시도해 주세요.",
        color: "danger",
      });
    },
    onSettled: (_data, _err, messageId) => {
      inFlightRef.current.delete(messageId);
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingBookmarks });
    },
  });

  return useCallback(
    (messageId: string) => {
      if (inFlightRef.current.has(messageId)) return;
      inFlightRef.current.add(messageId);
      mutation.mutate(messageId);
    },
    [mutation],
  );
}
