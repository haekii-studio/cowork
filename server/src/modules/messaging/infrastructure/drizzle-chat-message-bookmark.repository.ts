import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq, isNull } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import {
  chatMessageBookmarks,
  chatMessages,
  chatRoomMembers,
  chatRooms,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type {
  ChatMessageBookmarkRepository,
  ChatMessageBookmarkRow,
} from "../domain/bookmark/chat-message-bookmark.repository";

@Injectable()
export class DrizzleChatMessageBookmarkRepository implements ChatMessageBookmarkRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async listByUser(userId: string, limit = 100): Promise<ChatMessageBookmarkRow[]> {
    const rows = await this.tx
      .current()
      .select({
        messageId: chatMessageBookmarks.messageId,
        roomId: chatMessageBookmarks.roomId,
        roomKind: chatRooms.kind,
        roomName: chatRooms.name,
        primaryBotId: chatRooms.primaryBotId,
        senderType: chatMessages.senderType,
        senderUserId: chatMessages.senderUserId,
        senderBotId: chatMessages.senderBotId,
        bodyText: chatMessages.bodyText,
        savedAt: chatMessageBookmarks.savedAt,
      })
      .from(chatMessageBookmarks)
      .innerJoin(chatMessages, eq(chatMessages.id, chatMessageBookmarks.messageId))
      .innerJoin(chatRooms, eq(chatRooms.id, chatMessageBookmarks.roomId))
      .innerJoin(
        chatRoomMembers,
        and(
          eq(chatRoomMembers.roomId, chatMessageBookmarks.roomId),
          eq(chatRoomMembers.memberType, "user"),
          eq(chatRoomMembers.userId, userId),
          isNull(chatRoomMembers.leftAt),
        ),
      )
      .where(
        and(
          eq(chatMessageBookmarks.userId, userId),
          isNull(chatMessages.deletedAt),
          isNull(chatRooms.archivedAt),
        ),
      )
      .orderBy(desc(chatMessageBookmarks.savedAt))
      .limit(Math.min(200, Math.max(1, limit)));

    return rows;
  }

  async upsert(params: {
    userId: string;
    messageId: string;
    roomId: string;
    savedAt: Date;
  }): Promise<void> {
    await this.tx
      .current()
      .insert(chatMessageBookmarks)
      .values({
        userId: params.userId,
        messageId: params.messageId,
        roomId: params.roomId,
        savedAt: params.savedAt,
      })
      .onConflictDoUpdate({
        target: [chatMessageBookmarks.userId, chatMessageBookmarks.messageId],
        set: { savedAt: params.savedAt },
      });
  }

  async remove(userId: string, messageId: string): Promise<void> {
    await this.tx
      .current()
      .delete(chatMessageBookmarks)
      .where(
        and(
          eq(chatMessageBookmarks.userId, userId),
          eq(chatMessageBookmarks.messageId, messageId),
        ),
      );
  }
}
