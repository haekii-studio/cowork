import { apiRequest, buildQueryString } from "./http";
import type {
  AdminMessagingPolicyView,
  AgentApprovalPolicy,
  AgentThinkingOverride,
  AssistantMemoryCategory,
  BotScheduleKind,
  BotScheduleView,
  ChatApprovalView,
  ChatAttachmentView,
  ChatMention,
  ChatMessageBookmarkView,
  ChatMessagesPageView,
  ChatMessageView,
  ChatReactionSummaryView,
  ChatRoomDetailView,
  ChatRoomKind,
  ChatRoomSummaryView,
  ChatRoomType,
  MessagingDirectoryView,
  RoomMemoryView,
  RoomNotifyMode,
  SyncLocalRunResultView,
} from "./types";

/** 메시징 및 관리자 메시징 정책 API 묶음입니다. */
export const messagingApi = {
  directory: () => apiRequest<MessagingDirectoryView>("/api/v1/messages/directory"),
  listRooms: () => apiRequest<ChatRoomSummaryView[]>("/api/v1/messages/rooms"),
  createOrOpenRoom: (payload: {
    kind: ChatRoomKind;
    roomType?: ChatRoomType;
    targetUserId?: string;
    targetBotId?: string;
    name?: string;
    description?: string;
    memberUserIds?: string[];
    memberBotIds?: string[];
  }) =>
    apiRequest<ChatRoomDetailView>("/api/v1/messages/rooms", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getRoom: (roomId: string) =>
    apiRequest<ChatRoomDetailView>(`/api/v1/messages/rooms/${encodeURIComponent(roomId)}`),
  updateRoom: (
    roomId: string,
    payload: {
      name?: string;
      description?: string;
      roomType?: ChatRoomType;
      pinned?: boolean;
      muted?: boolean;
      notifyMode?: RoomNotifyMode;
      hidden?: boolean;
      archived?: boolean;
      defaultBotIds?: string[];
      overrideModel?: string | null;
      overrideThinking?: AgentThinkingOverride | null;
      approvalPolicy?: AgentApprovalPolicy;
      retentionDays?: number;
    },
  ) =>
    apiRequest<ChatRoomDetailView>(`/api/v1/messages/rooms/${encodeURIComponent(roomId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteRoom: (roomId: string) =>
    apiRequest<void>(`/api/v1/messages/rooms/${encodeURIComponent(roomId)}`, {
      method: "DELETE",
    }),
  addMembers: (roomId: string, payload: { userIds?: string[]; botIds?: string[] }) =>
    apiRequest<ChatRoomDetailView>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/members`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  removeMember: (roomId: string, memberId: string) =>
    apiRequest<void>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(memberId)}`,
      { method: "DELETE" },
    ),
  markRead: (roomId: string, seq?: number) =>
    apiRequest<{ roomId: string; lastReadSeq: number }>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/read`,
      {
        method: "PATCH",
        body: JSON.stringify(seq !== undefined ? { seq } : {}),
      },
    ),
  resetContext: (roomId: string) =>
    apiRequest<ChatMessageView>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/reset-context`,
      { method: "POST" },
    ),
  listMessages: (
    roomId: string,
    params?: { beforeSeq?: number; afterSeq?: number; q?: string; limit?: number },
  ) =>
    apiRequest<ChatMessagesPageView>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/messages${buildQueryString(params ?? {})}`,
    ),
  sendMessage: (
    roomId: string,
    payload: {
      clientMsgId?: string;
      bodyText: string;
      bodyDoc?: Record<string, unknown> | null;
      replyToMessageId?: string | null;
      attachmentIds?: string[];
      mentions?: ChatMention[];
    },
  ) =>
    apiRequest<ChatMessageView>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/messages`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  syncLocalRun: (
    roomId: string,
    payload: {
      clientRunId: string;
      providerKind: "claude" | "codex" | "antigravity";
      providerLabel: string;
      modelId: string;
      promptText: string;
      replyText: string;
      replyToMessageId?: string | null;
      toolCalls: Array<{
        callId: string;
        toolName: string;
        status: "running" | "completed" | "failed";
        summary?: string;
        inputPreview?: string;
        outputPreview?: string;
      }>;
    },
  ) =>
    apiRequest<SyncLocalRunResultView>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/local-runs`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  editMessage: (
    roomId: string,
    messageId: string,
    payload: {
      bodyText: string;
      bodyDoc?: Record<string, unknown> | null;
      mentions?: ChatMention[];
    },
  ) =>
    apiRequest<ChatMessageView>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(messageId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    ),
  deleteMessage: (roomId: string, messageId: string) =>
    apiRequest<void>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(messageId)}`,
      { method: "DELETE" },
    ),
  toggleReaction: (roomId: string, messageId: string, emoji: string) =>
    apiRequest<ChatReactionSummaryView[]>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(messageId)}/reactions`,
      {
        method: "POST",
        body: JSON.stringify({ emoji }),
      },
    ),
  listAttachments: (roomId: string, limit = 40) =>
    apiRequest<ChatAttachmentView[]>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/attachments${buildQueryString({ limit })}`,
    ),
  uploadAttachment: (
    roomId: string,
    payload: {
      fileName: string;
      mimeType: string;
      contentBase64: string;
      width?: number | null;
      height?: number | null;
    },
  ) =>
    apiRequest<ChatAttachmentView>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/attachments`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  decideApproval: (
    approvalId: string,
    payload: { decision: "approve" | "reject"; reason?: string },
  ) =>
    apiRequest<ChatApprovalView>(
      `/api/v1/messages/approvals/${encodeURIComponent(approvalId)}/decision`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  listSchedules: (roomId: string) =>
    apiRequest<BotScheduleView[]>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/schedules`,
    ),
  listRoomMemories: (roomId: string) =>
    apiRequest<RoomMemoryView[]>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/memories`,
    ),
  createRoomMemory: (
    roomId: string,
    payload: {
      category: AssistantMemoryCategory;
      content: string;
      importance?: number;
    },
  ) =>
    apiRequest<RoomMemoryView>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/memories`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  deleteRoomMemory: (roomId: string, memoryId: string) =>
    apiRequest<void>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/memories/${encodeURIComponent(memoryId)}`,
      { method: "DELETE" },
    ),
  createSchedule: (
    roomId: string,
    payload: {
      botId?: string;
      title: string;
      prompt: string;
      scheduleKind: BotScheduleKind;
      cronExpr?: string | null;
      runAt?: string | null;
      timezone?: string;
      enabled?: boolean;
      notifyOnComplete?: boolean;
    },
  ) =>
    apiRequest<BotScheduleView>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/schedules`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  updateSchedule: (
    roomId: string,
    scheduleId: string,
    payload: {
      title?: string;
      prompt?: string;
      cronExpr?: string | null;
      runAt?: string | null;
      timezone?: string;
      enabled?: boolean;
      notifyOnComplete?: boolean;
    },
  ) =>
    apiRequest<BotScheduleView>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/schedules/${encodeURIComponent(scheduleId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    ),
  deleteSchedule: (roomId: string, scheduleId: string) =>
    apiRequest<void>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/schedules/${encodeURIComponent(scheduleId)}`,
      { method: "DELETE" },
    ),
  runScheduleNow: (roomId: string, scheduleId: string) =>
    apiRequest<{ schedule: BotScheduleView; message: ChatMessageView | null }>(
      `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/schedules/${encodeURIComponent(scheduleId)}/run-now`,
      { method: "POST" },
    ),
  listBookmarks: () => apiRequest<ChatMessageBookmarkView[]>("/api/v1/messages/bookmarks"),
  addBookmark: (messageId: string) =>
    apiRequest<ChatMessageBookmarkView>(
      `/api/v1/messages/bookmarks/${encodeURIComponent(messageId)}`,
      { method: "POST" },
    ),
  removeBookmark: (messageId: string) =>
    apiRequest<void>(`/api/v1/messages/bookmarks/${encodeURIComponent(messageId)}`, {
      method: "DELETE",
    }),
};

export const adminMessagingApi = {
  getPolicy: () => apiRequest<AdminMessagingPolicyView>("/api/v1/admin/messaging/policy"),
  updatePolicy: (payload: {
    defaultChannelIds?: string[];
    editWindowHours?: number;
    maxAttachmentMb?: number;
    linkPreviewEnabled?: boolean;
    approvalRoles?: string[];
    monthlyBudgetUsd?: number;
    allowModelOverride?: boolean;
  }) =>
    apiRequest<AdminMessagingPolicyView>("/api/v1/admin/messaging/policy", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
};
