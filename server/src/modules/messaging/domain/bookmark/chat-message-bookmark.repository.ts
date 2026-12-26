export interface ChatMessageBookmarkRow {
  readonly messageId: string;
  readonly roomId: string;
  readonly roomKind: "dm" | "group" | "bot_dm";
  readonly roomName: string;
  readonly primaryBotId: string | null;
  readonly senderType: "user" | "bot" | "system";
  readonly senderUserId: string | null;
  readonly senderBotId: string | null;
  readonly bodyText: string;
  readonly savedAt: Date;
}

export interface ChatMessageBookmarkRepository {
  listByUser(userId: string, limit?: number): Promise<ChatMessageBookmarkRow[]>;
  upsert(params: {
    userId: string;
    messageId: string;
    roomId: string;
    savedAt: Date;
  }): Promise<void>;
  remove(userId: string, messageId: string): Promise<void>;
}

export const CHAT_MESSAGE_BOOKMARK_REPOSITORY = Symbol("CHAT_MESSAGE_BOOKMARK_REPOSITORY");
