import type { ChatAttachment } from "./chat-attachment";
import type { ChatBotRun } from "./chat-bot-run";
import type { ChatMessage } from "./chat-message";

export interface StoredReactionRow {
  messageId: string;
  userId: string;
  emoji: string;
}

export interface ChatMessageRepository {
  findMessageById(messageId: string): Promise<ChatMessage | null>;
  findMessageByClientId(roomId: string, clientMsgId: string): Promise<ChatMessage | null>;
  listRecentForBotContext(params: {
    roomId: string;
    afterSeq: number;
    limit: number;
  }): Promise<ChatMessage[]>;
  listMessagesBySeqRange?(params: {
    roomId: string;
    afterSeq: number;
    upToSeq: number;
    limit: number;
  }): Promise<ChatMessage[]>;
  saveMessage(message: ChatMessage): Promise<void>;

  findAttachmentById(attachmentId: string): Promise<ChatAttachment | null>;
  findAttachmentsByIds(roomId: string, ids: ReadonlyArray<string>): Promise<ChatAttachment[]>;
  listAttachmentsByMessageId(messageId: string): Promise<ChatAttachment[]>;
  saveAttachment(attachment: ChatAttachment): Promise<void>;
  bindAttachmentsToMessage(
    roomId: string,
    attachmentIds: ReadonlyArray<string>,
    messageId: string,
  ): Promise<void>;

  toggleReaction(params: {
    messageId: string;
    userId: string;
    emoji: string;
    now: Date;
  }): Promise<boolean>;
  listReactionsForMessage(messageId: string): Promise<StoredReactionRow[]>;

  saveBotRun(run: ChatBotRun): Promise<void>;
}

export const CHAT_MESSAGE_REPOSITORY = Symbol("CHAT_MESSAGE_REPOSITORY");
