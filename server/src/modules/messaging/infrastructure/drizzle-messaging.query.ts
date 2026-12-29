import { Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { escapeLikePattern } from "../../../shared/persistence/escape-like";
import {
  assistantProfiles,
  botSchedules,
  chatAttachments,
  chatMessageReactions,
  chatMessages,
  chatRoomMembers,
  chatRooms,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type {
  MessagePageRecord,
  MessagingQuery,
  UserRoomRecord,
} from "../application/messaging.query";
import { ChatAttachment } from "../domain/message/chat-attachment";
import { ChatMessage } from "../domain/message/chat-message";
import { ChatRoom } from "../domain/room/chat-room";
import { ChatRoomMember } from "../domain/room/chat-room-member";

@Injectable()
export class DrizzleMessagingQuery implements MessagingQuery {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async listRoomsForUser(userId: string): Promise<UserRoomRecord[]> {
    const memberships = await this.tx
      .current()
      .select({
        room: chatRooms,
        membership: chatRoomMembers,
      })
      .from(chatRoomMembers)
      .innerJoin(chatRooms, eq(chatRooms.id, chatRoomMembers.roomId))
      .where(
        and(
          eq(chatRoomMembers.memberType, "user"),
          eq(chatRoomMembers.userId, userId),
          isNull(chatRoomMembers.leftAt),
          isNull(chatRooms.archivedAt),
        ),
      )
      .orderBy(desc(chatRoomMembers.pinned), desc(chatRooms.lastMessageAt));

    if (memberships.length === 0) return [];

    const roomIds = memberships.map((m) => m.room.id);
    // 컨텍스트 간 예외 JOIN: listActiveMembers와 동일하게 소프트 삭제·누락된 에이전트를 목록 집계에서도 제외합니다.
    const allMemberRows = await this.tx
      .current()
      .select({ member: chatRoomMembers })
      .from(chatRoomMembers)
      .leftJoin(
        assistantProfiles,
        and(
          eq(chatRoomMembers.memberType, "bot"),
          eq(assistantProfiles.id, chatRoomMembers.botId),
        ),
      )
      .where(
        and(
          inArray(chatRoomMembers.roomId, roomIds),
          isNull(chatRoomMembers.leftAt),
          or(
            ne(chatRoomMembers.memberType, "bot"),
            and(isNotNull(assistantProfiles.id), isNull(assistantProfiles.deletedAt)),
          ),
        ),
      )
      .orderBy(asc(chatRoomMembers.joinedAt));

    const membersByRoomId = new Map<string, ChatRoomMember[]>();
    for (const row of allMemberRows) {
      const list = membersByRoomId.get(row.member.roomId) ?? [];
      list.push(ChatRoomMember.reconstitute(row.member));
      membersByRoomId.set(row.member.roomId, list);
    }

    return memberships.map((item) => ({
      room: ChatRoom.reconstitute(item.room),
      membership: ChatRoomMember.reconstitute(item.membership),
      activeMembers: membersByRoomId.get(item.room.id) ?? [],
    }));
  }

  async countUnreadRoomsForUser(userId: string): Promise<number> {
    const rows = await this.tx
      .current()
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(chatRoomMembers)
      .innerJoin(chatRooms, eq(chatRooms.id, chatRoomMembers.roomId))
      .where(
        and(
          eq(chatRoomMembers.memberType, "user"),
          eq(chatRoomMembers.userId, userId),
          isNull(chatRoomMembers.leftAt),
          isNull(chatRooms.archivedAt),
          gt(chatRooms.lastSeq, chatRoomMembers.lastReadSeq),
        ),
      );
    return Number(rows[0]?.count ?? 0);
  }

  async listRoomMessages(params: {
    roomId: string;
    beforeSeq?: number;
    afterSeq?: number;
    q?: string;
    limit: number;
  }): Promise<MessagePageRecord> {
    const db = this.tx.current();
    const limit = Math.min(100, Math.max(1, params.limit));
    const conditions = [eq(chatMessages.roomId, params.roomId)];
    // PostgreSQL UTF-8 문자열에 허용되지 않는 NUL 바이트를 제거해 검색 시 500 오류를 방지합니다.
    const trimmedQuery = params.q?.replace(/\0/g, "").trim();
    if (trimmedQuery) {
      const pattern = `%${escapeLikePattern(trimmedQuery)}%`;
      conditions.push(isNull(chatMessages.deletedAt));
      conditions.push(sql`${chatMessages.bodyText} ILIKE ${pattern} ESCAPE '\\'`);
    }

    let rawRows: Array<typeof chatMessages.$inferSelect>;
    let hasMoreBefore = false;

    if (params.afterSeq !== undefined) {
      conditions.push(gt(chatMessages.seq, params.afterSeq));
      rawRows = await db
        .select()
        .from(chatMessages)
        .where(and(...conditions))
        .orderBy(asc(chatMessages.seq))
        .limit(limit);
    } else {
      if (params.beforeSeq !== undefined) {
        conditions.push(lt(chatMessages.seq, params.beforeSeq));
      }
      const fetched = await db
        .select()
        .from(chatMessages)
        .where(and(...conditions))
        .orderBy(desc(chatMessages.seq))
        .limit(limit + 1);
      hasMoreBefore = fetched.length > limit;
      rawRows = fetched.slice(0, limit).reverse();
    }

    const messages = rawRows.map((row) => ChatMessage.reconstitute(row));
    const messageIds = messages.map((m) => m.id);

    const attachmentsByMessageId = new Map<string, ChatAttachment[]>();
    const reactionsByMessageId = new Map<string, Array<{ userId: string; emoji: string }>>();
    const replyTargetsById = new Map<string, ChatMessage>();

    if (messageIds.length > 0) {
      const [attRows, reactRows] = await Promise.all([
        db
          .select()
          .from(chatAttachments)
          .where(
            and(
              inArray(chatAttachments.messageId, messageIds),
              isNull(chatAttachments.deletedAt),
            ),
          )
          .orderBy(asc(chatAttachments.createdAt)),
        db
          .select({
            messageId: chatMessageReactions.messageId,
            userId: chatMessageReactions.userId,
            emoji: chatMessageReactions.emoji,
          })
          .from(chatMessageReactions)
          .where(inArray(chatMessageReactions.messageId, messageIds)),
      ]);

      for (const att of attRows) {
        if (!att.messageId) continue;
        const list = attachmentsByMessageId.get(att.messageId) ?? [];
        list.push(ChatAttachment.reconstitute(att));
        attachmentsByMessageId.set(att.messageId, list);
      }

      for (const react of reactRows) {
        const list = reactionsByMessageId.get(react.messageId) ?? [];
        list.push({ userId: react.userId, emoji: react.emoji });
        reactionsByMessageId.set(react.messageId, list);
      }

      const replyIds = [
        ...new Set(
          messages
            .map((m) => m.replyToMessageId)
            .filter((id): id is string => typeof id === "string" && id.length > 0),
        ),
      ];
      if (replyIds.length > 0) {
        const replyRows = await db
          .select()
          .from(chatMessages)
          .where(and(eq(chatMessages.roomId, params.roomId), inArray(chatMessages.id, replyIds)));
        for (const row of replyRows) {
          replyTargetsById.set(row.id, ChatMessage.reconstitute(row));
        }
      }
    }

    return {
      messages,
      hasMoreBefore,
      attachmentsByMessageId,
      reactionsByMessageId,
      replyTargetsById,
    };
  }

  async listRoomAttachments(roomId: string, limit: number): Promise<ChatAttachment[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(chatAttachments)
      .where(
        and(
          eq(chatAttachments.roomId, roomId),
          isNotNull(chatAttachments.messageId),
          isNull(chatAttachments.deletedAt),
        ),
      )
      .orderBy(desc(chatAttachments.createdAt))
      .limit(Math.min(100, Math.max(1, limit)));
    return rows.map((row) => ChatAttachment.reconstitute(row));
  }

  async countActiveSchedulesByRoom(roomId: string): Promise<number> {
    const rows = await this.tx
      .current()
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(botSchedules)
      .where(
        and(
          eq(botSchedules.roomId, roomId),
          eq(botSchedules.enabled, true),
          isNull(botSchedules.deletedAt),
        ),
      );
    return Number(rows[0]?.count ?? 0);
  }
}
