export type ChatRoomKind = "dm" | "group" | "bot_dm";
export type ChatRoomType = "channel_public" | "channel_private" | "group";
export type RoomNotifyMode = "all" | "mentions" | "mute";
export type AgentApprovalPolicy = "ask_all" | "read_auto" | "trusted_read";
export type AgentThinkingOverride = "꺼짐" | "낮음" | "보통" | "높음";
export type ChatMemberType = "user" | "bot";
export type ChatMemberRole = "owner" | "member";
export type ChatSenderType = "user" | "bot" | "system";
export type ChatMessageKind = "text" | "system" | "context_reset" | "proactive";
export type ChatStorageDriver = "local_cas" | "s3" | "r2";
export type ChatBotTriggerType = "dm" | "mention" | "command" | "schedule";
export type ChatBotRunStatus = "running" | "completed" | "failed" | "cancelled";
export type ChatApprovalStatus = "pending" | "executed" | "rejected" | "failed";
export type BotScheduleKind = "once" | "cron";
export type BotScheduleLastStatus = "ok" | "failed" | "skipped";

export interface ChatMention {
  kind: "user" | "bot" | "entity";
  id: string;
  label: string;
}

export interface MessagingFacade {
  countUnreadRoomsForUser(userId: string): Promise<number>;
}

export const MESSAGING_FACADE_TOKEN = Symbol("MESSAGING_FACADE");
