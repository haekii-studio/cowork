import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { isPublicId, isUuid } from "../../../shared/domain/public-id";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { assistantProfiles, chatRoomMembers, chatRooms } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { ChatRoom } from "../domain/room/chat-room";
import { ChatRoomMember } from "../domain/room/chat-room-member";
import type { ChatRoomRepository } from "../domain/room/chat-room.repository";

@Injectable()
export class DrizzleChatRoomRepository implements ChatRoomRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findById(roomId: string): Promise<ChatRoom | null> {
    const trimmed = roomId.trim();
    if (!trimmed) return null;
    // 외부 12자 public_id를 우선 조회하고, 기존 36자 UUID는 하위호환 경로로 유지합니다.
    const condition = isPublicId(trimmed)
      ? eq(chatRooms.publicId, trimmed)
      : isUuid(trimmed)
        ? eq(chatRooms.id, trimmed)
        : null;
    if (!condition) return null;
    const rows = await this.tx
      .current()
      .select()
      .from(chatRooms)
      .where(and(condition, isNull(chatRooms.archivedAt)))
      .limit(1);
    const row = rows[0];
    return row ? ChatRoom.reconstitute(row) : null;
  }

  async findByDirectKey(directKey: string): Promise<ChatRoom | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(chatRooms)
      .where(and(eq(chatRooms.directKey, directKey), isNull(chatRooms.archivedAt)))
      .limit(1);
    const row = rows[0];
    return row ? ChatRoom.reconstitute(row) : null;
  }

  async saveRoom(room: ChatRoom): Promise<void> {
    await this.tx
      .current()
      .insert(chatRooms)
      .values({
        id: room.id,
        publicId: room.publicId,
        kind: room.kind,
        directKey: room.directKey,
        name: room.name,
        description: room.description,
        roomType: room.roomType,
        defaultBotIds: [...room.defaultBotIds],
        overrideModel: room.overrideModel,
        overrideThinking: room.overrideThinking,
        approvalPolicy: room.approvalPolicy,
        retentionDays: room.retentionDays,
        createdByUserId: room.createdByUserId,
        primaryBotId: room.primaryBotId,
        lastSeq: room.lastSeq,
        contextResetSeq: room.contextResetSeq,
        rollingSummary: room.rollingSummary,
        summarizedUntilSeq: room.summarizedUntilSeq,
        lastMessagePreview: room.lastMessagePreview,
        lastMessageAt: room.lastMessageAt,
        createdAt: room.createdAt,
        updatedAt: room.updatedAt,
        archivedAt: room.archivedAt,
      })
      .onConflictDoUpdate({
        target: chatRooms.id,
        set: {
          name: room.name,
          description: room.description,
          roomType: room.roomType,
          defaultBotIds: [...room.defaultBotIds],
          overrideModel: room.overrideModel,
          overrideThinking: room.overrideThinking,
          approvalPolicy: room.approvalPolicy,
          retentionDays: room.retentionDays,
          lastSeq: room.lastSeq,
          contextResetSeq: room.contextResetSeq,
          rollingSummary: room.rollingSummary,
          summarizedUntilSeq: room.summarizedUntilSeq,
          lastMessagePreview: room.lastMessagePreview,
          lastMessageAt: room.lastMessageAt,
          updatedAt: room.updatedAt,
          archivedAt: room.archivedAt,
        },
      });
  }

  async deleteRoom(roomId: string): Promise<void> {
    // 외래 키 ON DELETE CASCADE로 참여자·메시지·첨부·반응·북마크·실행 로그·승인·예약·방 기억이 함께 정리됩니다.
    await this.tx.current().delete(chatRooms).where(eq(chatRooms.id, roomId));
  }

  async deleteBotDmRoomsByBotId(
    botId: string,
  ): Promise<Array<{ roomId: string; memberUserIds: string[] }>> {
    const db = this.tx.current();
    const byPrimary = await db
      .select({ id: chatRooms.id })
      .from(chatRooms)
      .where(and(eq(chatRooms.kind, "bot_dm"), eq(chatRooms.primaryBotId, botId)));
    const byMember = await db
      .select({ id: chatRooms.id })
      .from(chatRoomMembers)
      .innerJoin(chatRooms, eq(chatRooms.id, chatRoomMembers.roomId))
      .where(
        and(
          eq(chatRooms.kind, "bot_dm"),
          eq(chatRoomMembers.memberType, "bot"),
          eq(chatRoomMembers.botId, botId),
        ),
      );

    const roomIds = [...new Set([...byPrimary, ...byMember].map((r) => r.id))];
    if (roomIds.length === 0) return [];

    const userRows = await db
      .select({ roomId: chatRoomMembers.roomId, userId: chatRoomMembers.userId })
      .from(chatRoomMembers)
      .where(
        and(
          inArray(chatRoomMembers.roomId, roomIds),
          eq(chatRoomMembers.memberType, "user"),
          isNull(chatRoomMembers.leftAt),
        ),
      );
    const usersByRoom = new Map<string, Set<string>>();
    for (const row of userRows) {
      if (!row.userId) continue;
      const set = usersByRoom.get(row.roomId) ?? new Set<string>();
      set.add(row.userId);
      usersByRoom.set(row.roomId, set);
    }

    await db.delete(chatRooms).where(inArray(chatRooms.id, roomIds));
    return roomIds.map((roomId) => ({
      roomId,
      memberUserIds: [...(usersByRoom.get(roomId) ?? [])],
    }));
  }

  async markBotLeftGroupRooms(
    botId: string,
    now: Date,
  ): Promise<Array<{ roomId: string; memberUserIds: string[] }>> {
    const db = this.tx.current();
    const targetRows = await db
      .select({
        memberId: chatRoomMembers.id,
        roomId: chatRoomMembers.roomId,
      })
      .from(chatRoomMembers)
      .innerJoin(chatRooms, eq(chatRooms.id, chatRoomMembers.roomId))
      .where(
        and(
          ne(chatRooms.kind, "bot_dm"),
          eq(chatRoomMembers.memberType, "bot"),
          eq(chatRoomMembers.botId, botId),
          isNull(chatRoomMembers.leftAt),
        ),
      );
    if (targetRows.length === 0) return [];

    const memberIds = targetRows.map((row) => row.memberId);
    const roomIds = [...new Set(targetRows.map((row) => row.roomId))];

    await db
      .update(chatRoomMembers)
      .set({ leftAt: now })
      .where(inArray(chatRoomMembers.id, memberIds));

    const userRows = await db
      .select({ roomId: chatRoomMembers.roomId, userId: chatRoomMembers.userId })
      .from(chatRoomMembers)
      .where(
        and(
          inArray(chatRoomMembers.roomId, roomIds),
          eq(chatRoomMembers.memberType, "user"),
          isNull(chatRoomMembers.leftAt),
        ),
      );
    const usersByRoom = new Map<string, Set<string>>();
    for (const row of userRows) {
      if (!row.userId) continue;
      const set = usersByRoom.get(row.roomId) ?? new Set<string>();
      set.add(row.userId);
      usersByRoom.set(row.roomId, set);
    }

    return roomIds.map((roomId) => ({
      roomId,
      memberUserIds: [...(usersByRoom.get(roomId) ?? [])],
    }));
  }

  async allocateNextSeq(roomId: string): Promise<number> {
    const rows = await this.tx
      .current()
      .update(chatRooms)
      .set({ lastSeq: sql`${chatRooms.lastSeq} + 1` })
      .where(eq(chatRooms.id, roomId))
      .returning({ lastSeq: chatRooms.lastSeq });
    const nextSeq = rows[0]?.lastSeq;
    if (nextSeq === undefined) {
      throw new Error(`대화방(${roomId})의 시퀀스를 발급할 수 없습니다.`);
    }
    return nextSeq;
  }

  async listActiveMembers(roomId: string): Promise<ChatRoomMember[]> {
    // 컨텍스트 간 예외 JOIN: 소프트 삭제되었거나 누락된 에이전트 프로필이 채널 멤버 수·목록에 잔존하지 않도록 제외합니다.
    const rows = await this.tx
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
          eq(chatRoomMembers.roomId, roomId),
          isNull(chatRoomMembers.leftAt),
          or(
            ne(chatRoomMembers.memberType, "bot"),
            and(isNotNull(assistantProfiles.id), isNull(assistantProfiles.deletedAt)),
          ),
        ),
      )
      .orderBy(asc(chatRoomMembers.joinedAt));
    return rows.map((row) => ChatRoomMember.reconstitute(row.member));
  }

  async findActiveUserMember(roomId: string, userId: string): Promise<ChatRoomMember | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(chatRoomMembers)
      .where(
        and(
          eq(chatRoomMembers.roomId, roomId),
          eq(chatRoomMembers.memberType, "user"),
          eq(chatRoomMembers.userId, userId),
          isNull(chatRoomMembers.leftAt),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? ChatRoomMember.reconstitute(row) : null;
  }

  async findActiveBotMember(roomId: string, botId: string): Promise<ChatRoomMember | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(chatRoomMembers)
      .where(
        and(
          eq(chatRoomMembers.roomId, roomId),
          eq(chatRoomMembers.memberType, "bot"),
          eq(chatRoomMembers.botId, botId),
          isNull(chatRoomMembers.leftAt),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? ChatRoomMember.reconstitute(row) : null;
  }

  async findMemberById(memberId: string): Promise<ChatRoomMember | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(chatRoomMembers)
      .where(eq(chatRoomMembers.id, memberId))
      .limit(1);
    const row = rows[0];
    return row ? ChatRoomMember.reconstitute(row) : null;
  }

  async listActiveUserIdsInRoom(roomId: string): Promise<string[]> {
    const rows = await this.tx
      .current()
      .select({ userId: chatRoomMembers.userId })
      .from(chatRoomMembers)
      .where(
        and(
          eq(chatRoomMembers.roomId, roomId),
          eq(chatRoomMembers.memberType, "user"),
          isNull(chatRoomMembers.leftAt),
        ),
      );
    return rows.map((r) => r.userId).filter((id): id is string => typeof id === "string");
  }

  async saveMember(member: ChatRoomMember): Promise<void> {
    await this.tx
      .current()
      .insert(chatRoomMembers)
      .values({
        id: member.id,
        roomId: member.roomId,
        memberType: member.memberType,
        userId: member.userId,
        botId: member.botId,
        role: member.role,
        lastReadSeq: member.lastReadSeq,
        pinned: member.pinned,
        muted: member.muted,
        notifyMode: member.notifyMode,
        hidden: member.hidden,
        joinedAt: member.joinedAt,
        leftAt: member.leftAt,
      })
      .onConflictDoUpdate({
        target: chatRoomMembers.id,
        set: {
          role: member.role,
          lastReadSeq: member.lastReadSeq,
          pinned: member.pinned,
          muted: member.muted,
          notifyMode: member.notifyMode,
          hidden: member.hidden,
          leftAt: member.leftAt,
        },
      });
  }

  async saveMembers(members: ReadonlyArray<ChatRoomMember>): Promise<void> {
    if (members.length === 0) return;
    await this.tx
      .current()
      .insert(chatRoomMembers)
      .values(
        members.map((member) => ({
          id: member.id,
          roomId: member.roomId,
          memberType: member.memberType,
          userId: member.userId,
          botId: member.botId,
          role: member.role,
          lastReadSeq: member.lastReadSeq,
          pinned: member.pinned,
          muted: member.muted,
          notifyMode: member.notifyMode,
          hidden: member.hidden,
          joinedAt: member.joinedAt,
          leftAt: member.leftAt,
        })),
      )
      .onConflictDoNothing();
  }
}
