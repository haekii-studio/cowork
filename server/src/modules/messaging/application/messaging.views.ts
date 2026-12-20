import type { AssistantToolCallRecord, BotSummary } from "../../assistant";
import type { UserSummary } from "../../identity";
import type {
  BotScheduleKind,
  BotScheduleLastStatus,
  ChatApprovalStatus,
  ChatMemberRole,
  ChatMemberType,
  ChatMention,
  ChatMessageKind,
  ChatRoomKind,
  ChatSenderType,
} from "../messaging.facade";

export interface MessagingDirectoryView {
  users: UserSummary[];
  bots: BotSummary[];
}

export interface ChatRoomMemberView {
  id: string;
  memberType: ChatMemberType;
  role: ChatMemberRole;
  userId: string | null;
  botId: string | null;
  displayName: string;
  email: string | null;
  botScope: "personal" | "team" | "org" | null;
  avatarShape: string | null;
  avatarColor: string | null;
  avatarUrl: string | null;
  lastReadSeq: number;
  joinedAt: string;
}

export interface ChatRoomSummaryView {
  id: string;
  kind: ChatRoomKind;
  title: string;
  description: string;
  primaryBotId: string | null;
  avatarLabel: string;
  avatarShape: string | null;
  avatarColor: string | null;
  avatarUrl: string | null;
  isDefaultPersonalBot: boolean;
  memberCount: number;
  botCount: number;
  lastSeq: number;
  contextResetSeq: number;
  lastReadSeq: number;
  unreadCount: number;
  pinned: boolean;
  muted: boolean;
  lastMessagePreview: string;
  lastMessageAt: string;
  peerUserId: string | null;
}

export interface ChatRoomDetailView extends ChatRoomSummaryView {
  members: ChatRoomMemberView[];
  pendingApprovals: ChatApprovalView[];
  scheduleCount: number;
}

export interface ChatAttachmentView {
  id: string;
  roomId: string;
  messageId: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  dominantColor: string | null;
  url: string;
  thumbnailUrl: string | null;
  displayUrl: string | null;
  isImage: boolean;
  createdAt: string;
}

export interface ChatReactionSummaryView {
  emoji: string;
  count: number;
  reactedByMe: boolean;
  userIds: string[];
}

export interface ChatReplyPreviewView {
  id: string;
  seq: number;
  senderName: string;
  bodyText: string;
  deleted: boolean;
}

export interface ChatMessageView {
  id: string;
  roomId: string;
  seq: number;
  clientMsgId: string | null;
  senderType: ChatSenderType;
  senderUserId: string | null;
  senderBotId: string | null;
  senderName: string;
  senderAvatarShape: string | null;
  senderAvatarColor: string | null;
  senderAvatarUrl: string | null;
  messageKind: ChatMessageKind;
  bodyText: string;
  bodyDoc: Record<string, unknown> | null;
  replyTo: ChatReplyPreviewView | null;
  mentions: ChatMention[];
  toolCalls: AssistantToolCallRecord[];
  modelUsed: string | null;
  attachments: ChatAttachmentView[];
  reactions: ChatReactionSummaryView[];
  approvals: ChatApprovalView[];
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
}

export interface ChatMessagesPageView {
  roomId: string;
  items: ChatMessageView[];
  hasMoreBefore: boolean;
  oldestSeq: number | null;
  newestSeq: number | null;
}

export interface ChatApprovalView {
  id: string;
  roomId: string;
  messageId: string | null;
  botId: string | null;
  requestedByUserId: string;
  decidedByUserId: string | null;
  toolName: string;
  title: string;
  summary: string;
  toolArgs: Record<string, unknown>;
  status: ChatApprovalStatus;
  resultSummary: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface BotScheduleView {
  id: string;
  roomId: string;
  botId: string;
  botName: string;
  ownerUserId: string;
  title: string;
  prompt: string;
  scheduleKind: BotScheduleKind;
  cronExpr: string | null;
  runAt: string | null;
  timezone: string;
  enabled: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastStatus: BotScheduleLastStatus | null;
  lastError: string | null;
  notifyOnComplete: boolean;
  createdAt: string;
  updatedAt: string;
}
