import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Spinner,
  TextField,
  Textarea,
  useToast,
} from "@haekii-studio/ui-react";
import { resolveRoomPref } from "@/features/messaging";
import { fellowApi, fellowQueryKeys } from "@/shared/api/fellow-api";
import {
  buildInitialShareText,
  clearPendingSharePayload,
  loadPendingSharePayload,
} from "@/shared/platform/pwa-share-target";
import { useSafeBack } from "@/shared/platform/pwa-navigation";
import { FellowEmptyState } from "@/shared/ui/fellow-empty-state";
import { Icon } from "@/shared/ui/icon";
import { fileToBase64, formatFileSize, readImageDimensions } from "@/shared/ui/rich-editor/file-utils";

export const Route = createFileRoute("/_app/share")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { shareId?: string; title?: string; text?: string; url?: string } => ({
    shareId: typeof search.shareId === "string" ? search.shareId : undefined,
    title: typeof search.title === "string" ? search.title : undefined,
    text: typeof search.text === "string" ? search.text : undefined,
    url: typeof search.url === "string" ? search.url : undefined,
  }),
  component: ShareTargetPage,
});

/**
 * OS 공유 시트(share_target)로 전달된 텍스트·URL·파일을 대화방으로 보내는 수신 화면 (/share, ADR-0022).
 */
function ShareTargetPage() {
  const { shareId, title, text, url } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const handleBack = useSafeBack("/");

  const [messageText, setMessageText] = useState(() =>
    buildInitialShareText({ title, text, url }),
  );
  const [files, setFiles] = useState<File[]>([]);
  const [loadedShareId, setLoadedShareId] = useState<string | null>(null);
  const [roomQuery, setRoomQuery] = useState("");
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const loadingPayload = Boolean(shareId) && loadedShareId !== shareId;

  useEffect(() => {
    if (!shareId) return;
    let cancelled = false;
    void loadPendingSharePayload(shareId)
      .then((payload) => {
        if (cancelled || !payload) return;
        const combined = buildInitialShareText(payload);
        if (combined) setMessageText(combined);
        setFiles(payload.files);
      })
      .finally(() => {
        if (!cancelled) setLoadedShareId(shareId);
      });
    return () => {
      cancelled = true;
    };
  }, [shareId]);

  const roomsQuery = useQuery({
    queryKey: fellowQueryKeys.messagingRooms,
    queryFn: () => fellowApi.messaging.listRooms(),
    staleTime: 10_000,
  });

  const filteredRooms = useMemo(() => {
    const keyword = roomQuery.trim().toLowerCase();
    return (roomsQuery.data ?? [])
      .filter((room) => {
        const pref = resolveRoomPref(room);
        return !pref.hidden && !pref.archived;
      })
      .filter((room) => !keyword || room.title.toLowerCase().includes(keyword));
  }, [roomsQuery.data, roomQuery]);

  const hasContent = messageText.trim().length > 0 || files.length > 0;
  const canSend = Boolean(selectedRoomId && hasContent && !sending);

  const handleCancel = async () => {
    await clearPendingSharePayload(shareId);
    handleBack();
  };

  const handleSend = async () => {
    if (!selectedRoomId || !hasContent || sending) return;
    setSending(true);
    try {
      const attachmentIds: string[] = [];
      for (const file of files) {
        const contentBase64 = await fileToBase64(file);
        const dims = file.type.startsWith("image/")
          ? await readImageDimensions(file)
          : null;
        const uploaded = await fellowApi.messaging.uploadAttachment(selectedRoomId, {
          fileName: file.name || "shared-file",
          mimeType: file.type || "application/octet-stream",
          contentBase64,
          width: dims?.width ?? null,
          height: dims?.height ?? null,
        });
        attachmentIds.push(uploaded.id);
      }

      await fellowApi.messaging.sendMessage(selectedRoomId, {
        bodyText: messageText.trim(),
        attachmentIds,
      });

      await clearPendingSharePayload(shareId);
      await queryClient.invalidateQueries({ queryKey: fellowQueryKeys.messagingRooms });
      toast.show({ title: "선택한 대화방으로 공유했어요", color: "success" });
      await navigate({ to: "/messages/$roomId", params: { roomId: selectedRoomId } });
    } catch (err) {
      toast.show({
        title: "공유 메시지를 보내지 못했어요",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="min-h-[calc(100dvh-var(--fellow-titlebar-h,0px))] bg-surface flex justify-center px-4 py-6 pb-[calc(32px+env(safe-area-inset-bottom,0px))]">
      <section
        aria-label="대화방으로 공유"
        className="w-full max-w-[560px] flex flex-col gap-5"
      >
        <header className="flex items-center gap-2">
          <Button
            variant="plain"
            size="s"
            aria-label="취소하고 돌아가기"
            onClick={() => void handleCancel()}
          >
            <Icon name="chevron-left" size={18} />
          </Button>
          <h1 className="text-[18px] leading-6 font-semibold text-normal m-0">
            대화방으로 공유
          </h1>
        </header>

        {loadingPayload ? (
          <div className="py-10 flex items-center justify-center">
            <Spinner size="m" label="공유 내용을 불러오는 중" />
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <span className="text-[12.5px] font-medium text-quiet">보낼 내용</span>
              <Textarea
                aria-label="공유할 메시지 내용"
                placeholder="함께 보낼 메시지를 입력해 주세요"
                resize="vertical"
                rows={4}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
              />

              {files.length > 0 ? (
                <ul className="flex flex-col gap-1.5 m-0 p-0 list-none">
                  {files.map((file, idx) => (
                    <li
                      key={`${file.name}-${file.size}-${idx}`}
                      className="rounded-field border border-surface bg-surface-lowered px-3 py-2 flex items-center gap-2.5 min-w-0"
                    >
                      <Icon
                        name={file.type.startsWith("image/") ? "image" : "paperclip"}
                        variant="duotone"
                        size={16}
                        className="text-quiet shrink-0"
                      />
                      <span className="text-[13px] text-normal truncate flex-1 min-w-0">
                        {file.name}
                      </span>
                      <Badge color="neutral" size="s" variant="filled-outlined">
                        {formatFileSize(file.size)}
                      </Badge>
                      <Button
                        variant="plain"
                        size="s"
                        aria-label={`${file.name} 제외`}
                        onClick={() =>
                          setFiles((prev) => prev.filter((_, fileIndex) => fileIndex !== idx))
                        }
                      >
                        <Icon name="close" size={14} />
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : null}

              {!hasContent ? (
                <Callout color="neutral" icon={<Icon name="info" variant="duotone" size={17} />}>
                  <span className="text-[12.5px] text-normal">
                    전달된 내용이나 파일이 없어요. 보낼 메시지를 직접 입력해 주세요.
                  </span>
                </Callout>
              ) : null}
            </div>

            <div className="flex flex-col gap-2.5">
              <span className="text-[12.5px] font-medium text-quiet">대화방 선택</span>
              <TextField
                aria-label="대화방 검색"
                size="s"
                placeholder="대화방 이름 검색..."
                start={<Icon name="search" size={15} />}
                value={roomQuery}
                onChange={(e) => setRoomQuery(e.target.value)}
              />

              {roomsQuery.isLoading ? (
                <div className="py-8 flex items-center justify-center">
                  <Spinner size="s" label="대화방 목록 불러오는 중" />
                </div>
              ) : filteredRooms.length === 0 ? (
                <FellowEmptyState
                  kind="search"
                  title="표시할 대화방이 없어요"
                  description="검색어를 바꾸거나 새 대화를 먼저 시작해 주세요."
                />
              ) : (
                <div
                  role="listbox"
                  aria-label="공유할 대화방 목록"
                  className="max-h-[300px] overflow-y-auto rounded-field border border-surface divide-y divide-surface bg-surface"
                >
                  {filteredRooms.map((room) => {
                    const selected = selectedRoomId === room.id;
                    const kindLabel =
                      room.kind === "group"
                        ? "채널"
                        : room.kind === "bot_dm"
                          ? "에이전트"
                          : "DM";
                    return (
                      <Button
                        key={room.id}
                        variant="plain"
                        size="m"
                        role="option"
                        aria-selected={selected}
                        className={`w-full justify-start rounded-none px-3.5 py-2.5 ${
                          selected ? "bg-surface-selected font-semibold" : ""
                        }`}
                        onClick={() => setSelectedRoomId(room.id)}
                      >
                        <span className="flex items-center gap-2.5 w-full min-w-0">
                          <Icon
                            name={selected ? "check-circle" : room.kind === "group" ? "hashtag" : "chat"}
                            variant={selected ? "duotone" : "linear"}
                            size={16}
                            className="shrink-0"
                          />
                          <span className="truncate flex-1 text-left">{room.title}</span>
                          <Badge color={selected ? "brand" : "neutral"} size="s" variant="filled-outlined">
                            {kindLabel}
                          </Badge>
                        </span>
                      </Button>
                    );
                  })}
                </div>
              )}
            </div>

            <footer className="flex items-center justify-end gap-2 pt-2">
              <Button
                variant="outlined"
                size="m"
                disabled={sending}
                onClick={() => void handleCancel()}
              >
                취소
              </Button>
              <Button
                variant="accent"
                color="brand"
                size="m"
                loading={sending}
                disabled={!canSend}
                start={<Icon name="send" size={15} />}
                onClick={() => void handleSend()}
              >
                선택한 방으로 보내기
              </Button>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}
