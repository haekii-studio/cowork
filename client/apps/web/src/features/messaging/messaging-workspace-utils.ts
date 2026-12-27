import type { FailedLocalSyncItem } from "@/features/local-providers";
import type {
  ChatAttachmentView,
  ChatMention,
  ChatMessageView,
  ChatReactionSummaryView,
} from "@/shared/api/types";
import type { ArtifactViewerData } from "./room-side-panels";

export type RightPanelState =
  | { kind: "none" }
  | { kind: "participants" }
  | { kind: "search"; initialTab?: "search" | "pins" | "files" | "schedules" }
  | { kind: "thread"; messageId: string }
  | { kind: "artifact"; artifact: ArtifactViewerData };

export interface LocalTurnMeta {
  roomId: string;
  providerKind: "claude" | "codex" | "antigravity";
  providerLabel: string;
  modelId: string;
  promptText: string;
  replyToMessageId: string | null;
  tempUserMsgId: string;
}

export interface SendMessageDraftPayload {
  bodyText: string;
  bodyDoc: Record<string, unknown> | null;
  mentions: ChatMention[];
  attachmentIds: string[];
  attachmentsPreview: ChatAttachmentView[];
  replyTo: ChatMessageView | null;
}

export function subscribeDesktopMedia(callback: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const mq = window.matchMedia("(min-width: 768px)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

export function getDesktopSnapshot(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia("(min-width: 768px)").matches;
}

export function getDesktopServerSnapshot(): boolean {
  return true;
}

/** 메시지 ID 및 clientMsgId 중복을 제거하고 seq 오름차순으로 병합합니다. */
export function mergeMessagesBySeq(
  existing: ReadonlyArray<ChatMessageView>,
  incoming: ReadonlyArray<ChatMessageView>,
): ChatMessageView[] {
  const byId = new Map<string, ChatMessageView>();
  const byClientId = new Map<string, string>();
  for (const m of existing) {
    byId.set(m.id, m);
    if (m.clientMsgId) byClientId.set(m.clientMsgId, m.id);
  }
  for (const m of incoming) {
    if (m.clientMsgId && byClientId.has(m.clientMsgId)) {
      const oldId = byClientId.get(m.clientMsgId)!;
      if (oldId !== m.id) byId.delete(oldId);
    }
    byId.set(m.id, m);
  }
  return Array.from(byId.values()).sort((a, b) => a.seq - b.seq);
}

export function getNextOptimisticSeq(
  currentList: ReadonlyArray<ChatMessageView>,
  counter: number,
): number {
  const maxConfirmedSeq = currentList.reduce(
    (acc, m) => (m.seq < 1_000_000 ? Math.max(acc, m.seq) : acc),
    0,
  );
  return maxConfirmedSeq + 1_000_000 + counter;
}

export function mapLocalToolCalls(
  toolCalls: FailedLocalSyncItem["toolCalls"],
): ChatMessageView["toolCalls"] {
  return toolCalls.map((t) => ({
    callId: t.callId,
    toolName: t.toolName,
    source: "mcp" as const,
    args: t.inputPreview ? { preview: t.inputPreview } : {},
    resultPreview: t.outputPreview ?? t.summary ?? "",
    status: t.status === "failed" ? ("error" as const) : ("ok" as const),
  }));
}

export function buildOptimisticUserMessage(params: {
  id: string;
  roomId: string;
  seq: number;
  userId: string;
  userDisplayName: string;
  payload: SendMessageDraftPayload;
}): ChatMessageView {
  const { id, roomId, seq, userId, userDisplayName, payload } = params;
  return {
    id,
    roomId,
    seq,
    clientMsgId: id,
    senderType: "user",
    senderUserId: userId,
    senderBotId: null,
    senderName: userDisplayName,
    senderAvatarShape: null,
    senderAvatarColor: null,
    senderAvatarUrl: null,
    messageKind: "text",
    bodyText: payload.bodyText,
    bodyDoc: payload.bodyDoc,
    replyTo: payload.replyTo
      ? {
          id: payload.replyTo.id,
          seq: payload.replyTo.seq,
          senderName: payload.replyTo.senderName,
          bodyText: payload.replyTo.bodyText,
          deleted: payload.replyTo.deleted,
        }
      : null,
    mentions: payload.mentions,
    toolCalls: [],
    modelUsed: null,
    attachments: payload.attachmentsPreview,
    reactions: [],
    approvals: [],
    createdAt: new Date().toISOString(),
    editedAt: null,
    deleted: false,
  };
}

export function buildLocalFallbackBotMessage(params: {
  id: string;
  item: FailedLocalSyncItem;
  seq: number;
}): ChatMessageView {
  const { id, item, seq } = params;
  return {
    id,
    roomId: item.roomId,
    seq,
    clientMsgId: `local-run-bot:${item.runId}`,
    senderType: "bot",
    senderUserId: null,
    senderBotId: null,
    senderName: `${item.providerLabel} · ${item.modelId}`,
    senderAvatarShape: "robot",
    senderAvatarColor: "blue",
    senderAvatarUrl: null,
    messageKind: "text",
    bodyText: item.replyText,
    bodyDoc: null,
    replyTo: null,
    mentions: [],
    toolCalls: mapLocalToolCalls(item.toolCalls),
    modelUsed: `local:${item.providerKind}/${item.modelId}`,
    attachments: [],
    reactions: [],
    approvals: [],
    createdAt: new Date().toISOString(),
    editedAt: null,
    deleted: false,
  };
}

/** 낙관적 반응 토글을 적용하고 단일 이모지 롤백용 스냅샷을 함께 반환합니다. */
export function applyOptimisticReactionToggle(
  reactions: ReadonlyArray<ChatReactionSummaryView>,
  emoji: string,
  currentUserId: string,
): {
  nextReactions: ChatReactionSummaryView[];
  prevEntry: ChatReactionSummaryView | undefined;
  prevIndex: number;
} {
  const prevIndex = reactions.findIndex((r) => r.emoji === emoji);
  const prevEntry = prevIndex >= 0 ? reactions[prevIndex] : undefined;

  if (!prevEntry) {
    return {
      nextReactions: [
        ...reactions,
        { emoji, count: 1, reactedByMe: true, userIds: [currentUserId] },
      ],
      prevEntry,
      prevIndex,
    };
  }

  if (prevEntry.reactedByMe) {
    const nextCount = prevEntry.count - 1;
    const nextReactions =
      nextCount <= 0
        ? reactions.filter((r) => r.emoji !== emoji)
        : reactions.map((r) =>
            r.emoji === emoji
              ? {
                  ...r,
                  count: nextCount,
                  reactedByMe: false,
                  userIds: r.userIds.filter((id) => id !== currentUserId),
                }
              : r,
          );
    return { nextReactions, prevEntry, prevIndex };
  }

  const nextUserIds = prevEntry.userIds.includes(currentUserId)
    ? prevEntry.userIds
    : [...prevEntry.userIds, currentUserId];
  return {
    nextReactions: reactions.map((r) =>
      r.emoji === emoji
        ? {
            ...r,
            count: r.count + 1,
            reactedByMe: true,
            userIds: nextUserIds,
          }
        : r,
    ),
    prevEntry,
    prevIndex,
  };
}

/** 실패한 단일 이모지 반응만 이전 스냅샷으로 되돌립니다. */
export function rollbackSingleReaction(
  reactions: ReadonlyArray<ChatReactionSummaryView>,
  emoji: string,
  prevEntry: ChatReactionSummaryView | undefined,
  prevIndex: number,
): ChatReactionSummaryView[] {
  const currentIdx = reactions.findIndex((r) => r.emoji === emoji);
  if (!prevEntry) {
    return currentIdx >= 0 ? reactions.filter((r) => r.emoji !== emoji) : [...reactions];
  }
  if (currentIdx >= 0) {
    return reactions.map((r) => (r.emoji === emoji ? prevEntry : r));
  }
  const next = [...reactions];
  const insertAt = prevIndex >= 0 ? Math.min(prevIndex, next.length) : next.length;
  next.splice(insertAt, 0, prevEntry);
  return next;
}

/** 서버 반응 목록을 반영하되 같은 메시지의 다른 진행 중 낙관적 반응은 보존합니다. */
export function reconcileReactionsWithPending(
  serverReactions: ReadonlyArray<ChatReactionSummaryView>,
  currentReactions: ReadonlyArray<ChatReactionSummaryView>,
  messageId: string,
  completedEmoji: string,
  inFlightKeys: ReadonlySet<string>,
  roomId: string,
): ChatReactionSummaryView[] {
  const otherPendingEmojis = new Set<string>();
  const prefix = `${roomId}:${messageId}:`;
  for (const key of inFlightKeys) {
    if (key.startsWith(prefix)) {
      const emoji = key.slice(prefix.length);
      if (emoji !== completedEmoji) otherPendingEmojis.add(emoji);
    }
  }
  if (otherPendingEmojis.size === 0) return [...serverReactions];

  const merged = serverReactions.filter((r) => !otherPendingEmojis.has(r.emoji));
  for (const emoji of otherPendingEmojis) {
    const current = currentReactions.find((r) => r.emoji === emoji);
    if (current) merged.push(current);
  }
  return merged;
}
