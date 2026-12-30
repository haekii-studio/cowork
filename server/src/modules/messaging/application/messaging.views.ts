import type { AssistantToolCallRecord, BotSummary } from "../../assistant";
import type { UserSummary } from "../../identity";
import type {
  AgentApprovalPolicy,
  AgentThinkingOverride,
  BotScheduleKind,
  BotScheduleLastStatus,
  ChatApprovalStatus,
  ChatMemberRole,
  ChatMemberType,
  ChatMention,
  ChatMessageKind,
  ChatRoomKind,
  ChatRoomType,
  ChatSenderType,
  RoomNotifyMode,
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
  botHandle: string | null;
  displayName: string;
  email: string | null;
  botScope: "personal" | "team" | "org" | null;
  avatarShape: string | null;
  avatarColor: string | null;
  avatarStyle?: "3d" | "2d" | "pixel" | null;
  avatarUrl: string | null;
  avatarDominantColor?: string | null;
  presenceStatus?: "online" | "away" | "dnd" | "offline" | null;
  lastReadSeq: number;
  joinedAt: string;
}

export interface ChatRoomSummaryView {
  id: string;
  publicId?: string;
  kind: ChatRoomKind;
  roomType: ChatRoomType;
  title: string;
  description: string;
  primaryBotId: string | null;
  defaultBotIds: string[];
  overrideModel: string | null;
  overrideThinking: AgentThinkingOverride | null;
  approvalPolicy: AgentApprovalPolicy;
  retentionDays: number;
  avatarLabel: string;
  avatarShape: string | null;
  avatarColor: string | null;
  avatarStyle?: "3d" | "2d" | "pixel" | null;
  avatarUrl: string | null;
  avatarDominantColor?: string | null;
  isDefaultPersonalBot: boolean;
  isDefaultChannel: boolean;
  memberCount: number;
  botCount: number;
  lastSeq: number;
  contextResetSeq: number;
  lastReadSeq: number;
  unreadCount: number;
  pinned: boolean;
  muted: boolean;
  notifyMode: RoomNotifyMode;
  hidden: boolean;
  archived: boolean;
  lastMessagePreview: string;
  lastMessageAt: string;
  peerUserId: string | null;
  peerPresenceStatus?: "online" | "away" | "dnd" | "offline" | null;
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
  senderAvatarStyle?: "3d" | "2d" | "pixel" | null;
  senderAvatarUrl: string | null;
  senderAvatarDominantColor?: string | null;
  senderPresenceStatus?: "online" | "away" | "dnd" | "offline" | null;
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

export interface ChatMessageBookmarkView {
  messageId: string;
  roomId: string;
  roomTitle: string;
  senderName: string;
  bodyText: string;
  savedAt: string;
}

export interface AdminMessagingPolicyView {
  defaultChannelIds: string[];
  editWindowHours: number;
  maxAttachmentMb: number;
  linkPreviewEnabled: boolean;
  approvalRoles: string[];
  monthlyBudgetUsd: number;
  currentMonthUsageUsd: number;
  allowModelOverride: boolean;
  updatedAt: string;
}

export interface SyncLocalRunResultView {
  userMessage: ChatMessageView;
  assistantMessage: ChatMessageView;
  duplicate: boolean;
}
