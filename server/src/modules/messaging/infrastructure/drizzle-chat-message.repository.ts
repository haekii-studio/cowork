import { Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, gt, inArray, isNull, lte } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import {
  chatAttachments,
  chatBotRuns,
  chatMessageReactions,
  chatMessages,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { ChatAttachment } from "../domain/message/chat-attachment";
import { ChatBotRun } from "../domain/message/chat-bot-run";
import { ChatMessage } from "../domain/message/chat-message";
import type {
  ChatMessageRepository,
  StoredReactionRow,
} from "../domain/message/chat-message.repository";

@Injectable()
export class DrizzleChatMessageRepository implements ChatMessageRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findMessageById(messageId: string): Promise<ChatMessage | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.id, messageId))
      .limit(1);
    const row = rows[0];
    return row ? ChatMessage.reconstitute(row) : null;
  }

  async findMessageByClientId(roomId: string, clientMsgId: string): Promise<ChatMessage | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(chatMessages)
      .where(and(eq(chatMessages.roomId, roomId), eq(chatMessages.clientMsgId, clientMsgId)))
      .limit(1);
    const row = rows[0];
    return row ? ChatMessage.reconstitute(row) : null;
  }

  async listRecentForBotContext(params: {
    roomId: string;
    afterSeq: number;
    limit: number;
  }): Promise<ChatMessage[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(chatMessages)
      .where(
        and(
          eq(chatMessages.roomId, params.roomId),
          gt(chatMessages.seq, params.afterSeq),
          isNull(chatMessages.deletedAt),
        ),
      )
      .orderBy(desc(chatMessages.seq))
      .limit(params.limit);
    return rows.reverse().map((row) => ChatMessage.reconstitute(row));
  }

  async listMessagesBySeqRange(params: {
    roomId: string;
    afterSeq: number;
    upToSeq: number;
    limit: number;
  }): Promise<ChatMessage[]> {
    if (params.upToSeq <= params.afterSeq || params.limit <= 0) return [];
    const rows = await this.tx
      .current()
      .select()
      .from(chatMessages)
      .where(
        and(
          eq(chatMessages.roomId, params.roomId),
          gt(chatMessages.seq, params.afterSeq),
          lte(chatMessages.seq, params.upToSeq),
          isNull(chatMessages.deletedAt),
        ),
      )
      .orderBy(asc(chatMessages.seq))
      .limit(params.limit);
    return rows.map((row) => ChatMessage.reconstitute(row));
  }

  async saveMessage(message: ChatMessage): Promise<void> {
    await this.tx
      .current()
      .insert(chatMessages)
      .values({
        id: message.id,
        roomId: message.roomId,
        seq: message.seq,
        clientMsgId: message.clientMsgId,
        senderType: message.senderType,
        senderUserId: message.senderUserId,
        senderBotId: message.senderBotId,
        messageKind: message.messageKind,
        bodyText: message.bodyText,
        bodyDoc: message.bodyDoc ? structuredClone(message.bodyDoc) : null,
        replyToMessageId: message.replyToMessageId,
        mentionsJson: structuredClone([...message.mentionsJson]),
        toolCallsJson: structuredClone([...message.toolCallsJson]),
        modelUsed: message.modelUsed,
        createdAt: message.createdAt,
        editedAt: message.editedAt,
        deletedAt: message.deletedAt,
      })
      .onConflictDoUpdate({
        target: chatMessages.id,
        set: {
          bodyText: message.bodyText,
          bodyDoc: message.bodyDoc ? structuredClone(message.bodyDoc) : null,
          mentionsJson: structuredClone([...message.mentionsJson]),
          toolCallsJson: structuredClone([...message.toolCallsJson]),
          modelUsed: message.modelUsed,
          editedAt: message.editedAt,
          deletedAt: message.deletedAt,
        },
      });
  }

  async findAttachmentById(attachmentId: string): Promise<ChatAttachment | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(chatAttachments)
      .where(and(eq(chatAttachments.id, attachmentId), isNull(chatAttachments.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? ChatAttachment.reconstitute(row) : null;
  }

  async findAttachmentsByIds(roomId: string, ids: ReadonlyArray<string>): Promise<ChatAttachment[]> {
    const uniqueIds = [...new Set(ids.filter((id) => id.length > 0))];
    if (uniqueIds.length === 0) return [];
    const rows = await this.tx
      .current()
      .select()
      .from(chatAttachments)
      .where(
        and(
          eq(chatAttachments.roomId, roomId),
          inArray(chatAttachments.id, uniqueIds),
          isNull(chatAttachments.deletedAt),
        ),
      );
    return rows.map((row) => ChatAttachment.reconstitute(row));
  }

  async listAttachmentsByMessageId(messageId: string): Promise<ChatAttachment[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(chatAttachments)
      .where(and(eq(chatAttachments.messageId, messageId), isNull(chatAttachments.deletedAt)))
      .orderBy(asc(chatAttachments.createdAt));
    return rows.map((row) => ChatAttachment.reconstitute(row));
  }

  async saveAttachment(attachment: ChatAttachment): Promise<void> {
    await this.tx
      .current()
      .insert(chatAttachments)
      .values({
        id: attachment.id,
        roomId: attachment.roomId,
        messageId: attachment.messageId,
        uploadedByUserId: attachment.uploadedByUserId,
        fileName: attachment.fileName,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
        storageDriver: attachment.storageDriver,
        storageKey: attachment.storageKey,
        blobId: attachment.blobId,
        width: attachment.width,
        height: attachment.height,
        dominantColor: attachment.dominantColor,
        hasThumbnail: attachment.hasThumbnail,
        hasDisplayVariant: attachment.hasDisplayVariant,
        createdAt: attachment.createdAt,
        deletedAt: attachment.deletedAt,
      })
      .onConflictDoUpdate({
        target: chatAttachments.id,
        set: {
          messageId: attachment.messageId,
          deletedAt: attachment.deletedAt,
        },
      });
  }

  async bindAttachmentsToMessage(
    roomId: string,
    attachmentIds: ReadonlyArray<string>,
    messageId: string,
  ): Promise<void> {
    const uniqueIds = [...new Set(attachmentIds.filter((id) => id.length > 0))];
    if (uniqueIds.length === 0) return;
    await this.tx
      .current()
      .update(chatAttachments)
      .set({ messageId })
      .where(
        and(
          eq(chatAttachments.roomId, roomId),
          inArray(chatAttachments.id, uniqueIds),
          isNull(chatAttachments.messageId),
          isNull(chatAttachments.deletedAt),
        ),
      );
  }

  async toggleReaction(params: {
    messageId: string;
    userId: string;
    emoji: string;
    now: Date;
  }): Promise<boolean> {
    const deleted = await this.tx
      .current()
      .delete(chatMessageReactions)
      .where(
        and(
          eq(chatMessageReactions.messageId, params.messageId),
          eq(chatMessageReactions.userId, params.userId),
          eq(chatMessageReactions.emoji, params.emoji),
        ),
      )
      .returning({ messageId: chatMessageReactions.messageId });

    if (deleted.length > 0) {
      return false;
    }

    await this.tx
      .current()
      .insert(chatMessageReactions)
      .values({
        messageId: params.messageId,
        userId: params.userId,
        emoji: params.emoji,
        createdAt: params.now,
      })
      .onConflictDoNothing();
    return true;
  }

  async listReactionsForMessage(messageId: string): Promise<StoredReactionRow[]> {
    const rows = await this.tx
      .current()
      .select({
        messageId: chatMessageReactions.messageId,
        userId: chatMessageReactions.userId,
        emoji: chatMessageReactions.emoji,
      })
      .from(chatMessageReactions)
      .where(eq(chatMessageReactions.messageId, messageId));
    return rows;
  }

  async saveBotRun(run: ChatBotRun): Promise<void> {
    await this.tx
      .current()
      .insert(chatBotRuns)
      .values({
        id: run.id,
        roomId: run.roomId,
        botId: run.botId,
        triggerType: run.triggerType,
        triggerMessageId: run.triggerMessageId,
        responseMessageId: run.responseMessageId,
        scheduleId: run.scheduleId,
        status: run.status,
        modelUsed: run.modelUsed,
        billingSource: run.billingSource,
        inputTokens: run.inputTokens,
        outputTokens: run.outputTokens,
        estimatedCostUsd: run.estimatedCostUsd,
        errorMessage: run.errorMessage,
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
      })
      .onConflictDoUpdate({
        target: chatBotRuns.id,
        set: {
          responseMessageId: run.responseMessageId,
          status: run.status,
          modelUsed: run.modelUsed,
          billingSource: run.billingSource,
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          estimatedCostUsd: run.estimatedCostUsd,
          errorMessage: run.errorMessage,
          finishedAt: run.finishedAt,
        },
      });
  }
}
