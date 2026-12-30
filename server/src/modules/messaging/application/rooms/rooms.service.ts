import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { withPublicIdRetry } from "../../../../shared/domain/public-id";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { emitUserRoomAcknowledged } from "../../../../shared/security/presence-tracker";
import { ASSISTANT_FACADE_TOKEN, type AssistantFacade } from "../../../assistant";
import {
  IDENTITY_FACADE_TOKEN,
  type AuthPrincipal,
  type IdentityFacade,
} from "../../../identity";
import {
  CHAT_APPROVAL_REPOSITORY,
  type ChatApprovalRepository,
} from "../../domain/approval/chat-approval.repository";
import { ChatMessage } from "../../domain/message/chat-message";
import {
  CHAT_MESSAGE_REPOSITORY,
  type ChatMessageRepository,
} from "../../domain/message/chat-message.repository";
import {
  REALTIME_BROKER_PORT,
  type RealtimeBrokerPort,
} from "../../domain/ports/realtime-broker.port";
import { ChatRoom } from "../../domain/room/chat-room";
import { ChatRoomMember } from "../../domain/room/chat-room-member";
import {
  CHAT_ROOM_REPOSITORY,
  type ChatRoomRepository,
} from "../../domain/room/chat-room.repository";
import { MessagingErrorCode } from "../messaging.error-code";
import { MESSAGING_QUERY, type MessagingQuery } from "../messaging.query";
import type {
  AddRoomMembersRequest,
  CreateRoomRequest,
  MarkRoomReadRequest,
  UpdateRoomRequest,
} from "../messaging.requests";
import type {
  ChatMessageView,
  ChatRoomDetailView,
  ChatRoomSummaryView,
  MessagingDirectoryView,
} from "../messaging.views";
import { MessagingPresenter } from "../runtime/messaging-presenter";

@Injectable()
export class RoomsService {
  constructor(
    @Inject(CHAT_ROOM_REPOSITORY) private readonly roomRepo: ChatRoomRepository,
    @Inject(CHAT_MESSAGE_REPOSITORY) private readonly messageRepo: ChatMessageRepository,
    @Inject(CHAT_APPROVAL_REPOSITORY) private readonly approvalRepo: ChatApprovalRepository,
    @Inject(MESSAGING_QUERY) private readonly query: MessagingQuery,
    @Inject(IDENTITY_FACADE_TOKEN) private readonly identity: IdentityFacade,
    @Inject(ASSISTANT_FACADE_TOKEN) private readonly assistant: AssistantFacade,
    @Inject(REALTIME_BROKER_PORT) private readonly broker: RealtimeBrokerPort,
    @Inject(MessagingPresenter) private readonly presenter: MessagingPresenter,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  async getDirectory(principal: AuthPrincipal): Promise<MessagingDirectoryView> {
    const [users, bots] = await Promise.all([
      this.identity.listActiveUsers(),
      this.assistant.listAccessibleBots(principal.userId),
    ]);
    return { users, bots };
  }

  async listRooms(principal: AuthPrincipal): Promise<ChatRoomSummaryView[]> {
    await this.ensureDefaultGeneralChannel(principal);
    const allRecords = await this.tx.inReadTx(() => this.query.listRoomsForUser(principal.userId));
    if (allRecords.length === 0) return [];

    const userIds = new Set<string>();
    const botIds = new Set<string>();
    for (const rec of allRecords) {
      if (rec.room.primaryBotId) botIds.add(rec.room.primaryBotId);
      for (const m of rec.activeMembers) {
        if (m.userId) userIds.add(m.userId);
        if (m.botId) botIds.add(m.botId);
      }
    }

    const { users, bots } = await this.presenter.resolveActors({
      userIds: [...userIds],
      botIds: [...botIds],
    });

    // 소프트 삭제된 에이전트의 고아 1:1 DM 방은 목록에서 즉시 제외합니다.
    const records = allRecords.filter((rec) => {
      if (rec.room.kind !== "bot_dm") return true;
      const botId =
        rec.room.primaryBotId ??
        rec.activeMembers.find((m) => m.memberType === "bot")?.botId ??
        null;
      return Boolean(botId && bots.has(botId));
    });
    if (records.length === 0) return [];

    return records.map((rec) =>
      this.presenter.toRoomSummaryView({
        room: rec.room,
        membership: rec.membership,
        activeMembers: rec.activeMembers,
        viewerUserId: principal.userId,
        users,
        bots,
      }),
    );
  }

  async createOrOpenRoom(
    principal: AuthPrincipal,
    body: CreateRoomRequest,
  ): Promise<ChatRoomDetailView> {
    if (body.kind === "dm") {
      return this.openOrCreateDm(principal, body.targetUserId);
    }
    if (body.kind === "bot_dm") {
      return this.openOrCreateBotDm(principal, body.targetBotId);
    }
    return this.createGroupRoom(principal, body);
  }

  async getRoomDetail(principal: AuthPrincipal, roomId: string): Promise<ChatRoomDetailView> {
    const [room, membership, activeMembers, approvals, scheduleCount] = await this.tx.inReadTx(
      async () => {
        const foundRoom = await this.roomRepo.findById(roomId);
        if (!foundRoom) return [null, null, [], [], 0] as const;
        const resolvedRoomId = foundRoom.id;
        const foundMember = await this.roomRepo.findActiveUserMember(
          resolvedRoomId,
          principal.userId,
        );
        if (!foundMember) return [foundRoom, null, [], [], 0] as const;
        // 단일 읽기 트랜잭션 안에서 pg.Client 동시 쿼리를 피하려고 순차 조회합니다.
        const members = await this.roomRepo.listActiveMembers(resolvedRoomId);
        const roomApprovals = await this.approvalRepo.listByRoom(resolvedRoomId, 30);
        const activeSchedules = await this.query.countActiveSchedulesByRoom(resolvedRoomId);
        return [foundRoom, foundMember, members, roomApprovals, activeSchedules] as const;
      },
    );

    if (!room || !membership) {
      throw new BusinessException(MessagingErrorCode.ROOM_NOT_FOUND);
    }

    const userIds = activeMembers
      .map((m) => m.userId)
      .filter((id): id is string => typeof id === "string");
    const botIds = [
      ...(room.primaryBotId ? [room.primaryBotId] : []),
      ...activeMembers.map((m) => m.botId).filter((id): id is string => typeof id === "string"),
    ];
    const { users, bots } = await this.presenter.resolveActors({ userIds, botIds });

    if (room.kind === "bot_dm") {
      const botId =
        room.primaryBotId ?? activeMembers.find((m) => m.memberType === "bot")?.botId ?? null;
      if (!botId || !bots.has(botId)) {
        throw new BusinessException(MessagingErrorCode.ROOM_NOT_FOUND);
      }
    }

    const summary = this.presenter.toRoomSummaryView({
      room,
      membership,
      activeMembers,
      viewerUserId: principal.userId,
      users,
      bots,
    });

    return {
      ...summary,
      members: this.presenter.toMemberViews(activeMembers, users, bots),
      pendingApprovals: approvals
        .filter((a) => a.status === "pending")
        .map((a) => this.presenter.toApprovalView(a)),
      scheduleCount,
    };
  }

  async updateRoom(
    principal: AuthPrincipal,
    roomId: string,
    body: UpdateRoomRequest,
  ): Promise<ChatRoomDetailView> {
    const now = this.clock.now();
    const { memberUserIds, room, membership, activeMembers } = await this.tx.inWriteTx(async () => {
      const foundRoom = await this.roomRepo.findById(roomId);
      const foundMembership = foundRoom
        ? await this.roomRepo.findActiveUserMember(foundRoom.id, principal.userId)
        : null;
      if (!foundRoom || !foundMembership) {
        throw new BusinessException(MessagingErrorCode.ROOM_NOT_FOUND);
      }

      if (
        body.pinned !== undefined ||
        body.muted !== undefined ||
        body.notifyMode !== undefined ||
        body.hidden !== undefined
      ) {
        foundMembership.updatePreferences({
          pinned: body.pinned,
          muted: body.muted,
          notifyMode: body.notifyMode,
          hidden: body.hidden,
        });
        await this.roomRepo.saveMember(foundMembership);
      }

      const hasInfoUpdate = body.name !== undefined || body.description !== undefined;
      const hasSettingsUpdate =
        body.roomType !== undefined ||
        body.defaultBotIds !== undefined ||
        body.overrideModel !== undefined ||
        body.overrideThinking !== undefined ||
        body.approvalPolicy !== undefined ||
        body.retentionDays !== undefined;
      const hasArchiveUpdate = body.archived !== undefined;

      if (hasInfoUpdate || hasSettingsUpdate || hasArchiveUpdate) {
        const isRoomOwner = foundMembership.role === "owner";
        const isWorkspaceAdmin = principal.role === "owner" || principal.role === "admin";
        if (!isRoomOwner && !isWorkspaceAdmin) {
          throw new BusinessException(
            MessagingErrorCode.ROOM_FORBIDDEN,
            "방 소유자 또는 워크스페이스 관리자만 대화방 정보·설정·보관 상태를 변경할 수 있습니다.",
          );
        }
      }

      if (hasInfoUpdate) {
        foundRoom.updateInfo({ name: body.name, description: body.description, now });
      }
      if (hasSettingsUpdate) {
        foundRoom.updateSettings(
          {
            roomType: body.roomType,
            defaultBotIds: body.defaultBotIds,
            overrideModel: body.overrideModel,
            overrideThinking: body.overrideThinking,
            approvalPolicy: body.approvalPolicy,
            retentionDays: body.retentionDays,
          },
          now,
        );
      }
      if (body.archived === true) {
        foundRoom.archive(now);
      } else if (body.archived === false) {
        foundRoom.unarchive(now);
      }
      if (hasInfoUpdate || hasSettingsUpdate || hasArchiveUpdate) {
        await this.roomRepo.saveRoom(foundRoom);
      }

      const members = await this.roomRepo.listActiveMembers(foundRoom.id);
      const userIds = members
        .filter((m) => m.memberType === "user" && m.userId)
        .map((m) => m.userId!);
      return {
        memberUserIds: userIds,
        room: foundRoom,
        membership: foundMembership,
        activeMembers: members,
      };
    });

    if (body.archived === true) {
      this.broker.publishToUsers(memberUserIds, { type: "room.updated", roomId: room.id });
      const userIds = activeMembers
        .map((m) => m.userId)
        .filter((id): id is string => typeof id === "string");
      const botIds = [
        ...(room.primaryBotId ? [room.primaryBotId] : []),
        ...activeMembers.map((m) => m.botId).filter((id): id is string => typeof id === "string"),
      ];
      const { users, bots } = await this.presenter.resolveActors({ userIds, botIds });
      const summary = this.presenter.toRoomSummaryView({
        room,
        membership,
        activeMembers,
        viewerUserId: principal.userId,
        users,
        bots,
      });
      return {
        ...summary,
        members: this.presenter.toMemberViews(activeMembers, users, bots),
        pendingApprovals: [],
        scheduleCount: 0,
      };
    }

    const detail = await this.getRoomDetail(principal, room.id);
    if (
      body.name !== undefined ||
      body.description !== undefined ||
      body.roomType !== undefined ||
      body.defaultBotIds !== undefined ||
      body.overrideModel !== undefined ||
      body.overrideThinking !== undefined ||
      body.approvalPolicy !== undefined ||
      body.retentionDays !== undefined ||
      body.archived !== undefined
    ) {
      this.broker.publishToUsers(memberUserIds, {
        type: "room.updated",
        roomId: room.id,
      });
    }
    return detail;
  }

  async deleteRoom(principal: AuthPrincipal, roomId: string): Promise<void> {
    const { resolvedRoomId, memberUserIds } = await this.tx.inWriteTx(async () => {
      const room = await this.roomRepo.findById(roomId);
      const membership = room
        ? await this.roomRepo.findActiveUserMember(room.id, principal.userId)
        : null;
      if (!room || !membership) {
        throw new BusinessException(MessagingErrorCode.ROOM_NOT_FOUND);
      }
      if (room.kind !== "bot_dm") {
        throw new BusinessException(
          MessagingErrorCode.ROOM_FORBIDDEN,
          "에이전트 1:1 다이렉트 메시지만 완전 삭제할 수 있습니다.",
        );
      }
      const userIds = await this.roomRepo.listActiveUserIdsInRoom(room.id);
      await this.roomRepo.deleteRoom(room.id);
      return { resolvedRoomId: room.id, memberUserIds: userIds };
    });

    this.broker.publishToUsers(memberUserIds, {
      type: "room.updated",
      roomId: resolvedRoomId,
      deleted: true,
    });
  }

  async addMembers(
    principal: AuthPrincipal,
    roomId: string,
    body: AddRoomMembersRequest,
  ): Promise<ChatRoomDetailView> {
    const room = await this.tx.inReadTx(() => this.roomRepo.findById(roomId));
    const membership = room
      ? await this.tx.inReadTx(() => this.roomRepo.findActiveUserMember(room.id, principal.userId))
      : null;
    if (!room || !membership) {
      throw new BusinessException(MessagingErrorCode.ROOM_NOT_FOUND);
    }
    const resolvedRoomId = room.id;
    if (room.kind !== "group") {
      throw new BusinessException(
        MessagingErrorCode.ROOM_FORBIDDEN,
        "그룹 대화방에만 참여자나 에이전트를 초대할 수 있습니다.",
      );
    }

    const activeUsers = await this.identity.listActiveUsers();
    const activeUserMap = new Map(activeUsers.map((u) => [u.id, u]));
    const validUsers = [...new Set(body.userIds)]
      .map((uid) => activeUserMap.get(uid))
      .filter((u): u is NonNullable<typeof u> => Boolean(u));

    const requestedBotIds = [...new Set(body.botIds)];
    const accessibleBots =
      requestedBotIds.length > 0 ? await this.assistant.listAccessibleBots(principal.userId) : [];
    const accessibleBotMap = new Map(accessibleBots.map((b) => [b.id, b]));
    const validBots = requestedBotIds
      .map((bid) => accessibleBotMap.get(bid))
      .filter((b): b is NonNullable<typeof b> => Boolean(b));

    const now = this.clock.now();
    const { systemMsg, allUserIds } = await this.tx.inWriteTx(async () => {
      const existingMembers = await this.roomRepo.listActiveMembers(resolvedRoomId);
      const existingUserIds = new Set(
        existingMembers
          .filter((m) => m.memberType === "user" && m.userId)
          .map((m) => m.userId!),
      );
      const existingBotIds = new Set(
        existingMembers
          .filter((m) => m.memberType === "bot" && m.botId)
          .map((m) => m.botId!),
      );

      const newMembers: ChatRoomMember[] = [];
      const insertedLabels: string[] = [];
      for (const user of validUsers) {
        if (existingUserIds.has(user.id)) continue;
        newMembers.push(
          ChatRoomMember.createUser({
            id: crypto.randomUUID(),
            roomId: resolvedRoomId,
            userId: user.id,
            role: "member",
            now,
          }),
        );
        insertedLabels.push(user.displayName);
      }
      for (const bot of validBots) {
        if (existingBotIds.has(bot.id)) continue;
        newMembers.push(
          ChatRoomMember.createBot({
            id: crypto.randomUUID(),
            roomId: resolvedRoomId,
            botId: bot.id,
            now,
          }),
        );
        insertedLabels.push(`@${bot.name}`);
      }

      let createdMsg: ChatMessage | null = null;
      if (newMembers.length > 0) {
        await this.roomRepo.saveMembers(newMembers);
        const seq = await this.roomRepo.allocateNextSeq(resolvedRoomId);
        createdMsg = ChatMessage.create({
          id: crypto.randomUUID(),
          roomId: resolvedRoomId,
          seq,
          senderType: "system",
          messageKind: "system",
          bodyText: `${principal.displayName}님이 ${insertedLabels.join(", ")}을(를) 초대했습니다.`,
          now,
        });
        await this.messageRepo.saveMessage(createdMsg);
        const latestRoom = await this.roomRepo.findById(resolvedRoomId);
        if (latestRoom) {
          latestRoom.recordMessage(seq, createdMsg.bodyText, now);
          await this.roomRepo.saveRoom(latestRoom);
        }
      }

      const memberUids = await this.roomRepo.listActiveUserIdsInRoom(resolvedRoomId);
      return { systemMsg: createdMsg, allUserIds: memberUids };
    });

    if (systemMsg) {
      this.broadcastSystemMessage(resolvedRoomId, systemMsg, principal.userId, allUserIds);
    }
    this.broker.publishToUsers(allUserIds, { type: "room.updated", roomId: resolvedRoomId });
    return this.getRoomDetail(principal, resolvedRoomId);
  }

  async removeMember(principal: AuthPrincipal, roomId: string, memberId: string): Promise<void> {
    const now = this.clock.now();
    const { resolvedRoomId, allUserIds, removedUserId, systemMsg } = await this.tx.inWriteTx(
      async () => {
        const room = await this.roomRepo.findById(roomId);
        const actorMember = room
          ? await this.roomRepo.findActiveUserMember(room.id, principal.userId)
          : null;
        if (!room || !actorMember) {
          throw new BusinessException(MessagingErrorCode.ROOM_NOT_FOUND);
        }
        if (room.kind !== "group") {
          throw new BusinessException(
            MessagingErrorCode.ROOM_FORBIDDEN,
            "그룹 대화방에서만 참여자를 내보내거나 나갈 수 있습니다.",
          );
        }

        const target = await this.roomRepo.findMemberById(memberId);
        if (!target || target.roomId !== room.id || !target.isActive()) {
          throw new BusinessException(MessagingErrorCode.MEMBER_NOT_FOUND);
        }

        const isSelf = target.memberType === "user" && target.userId === principal.userId;
        const isRoomOwner = actorMember.role === "owner";
        if (!isSelf && !isRoomOwner && principal.role !== "owner" && principal.role !== "admin") {
          throw new BusinessException(
            MessagingErrorCode.ROOM_FORBIDDEN,
            "방 소유자만 다른 참여자나 에이전트를 내보낼 수 있습니다.",
          );
        }

        const beforeUserIds = await this.roomRepo.listActiveUserIdsInRoom(room.id);
        target.leave(now);
        await this.roomRepo.saveMember(target);

        const seq = await this.roomRepo.allocateNextSeq(room.id);
        const text = isSelf
          ? `${principal.displayName}님이 대화방을 나갔습니다.`
          : `${principal.displayName}님이 참여자를 대화방에서 제외했습니다.`;
        const createdMsg = ChatMessage.create({
          id: crypto.randomUUID(),
          roomId: room.id,
          seq,
          senderType: "system",
          messageKind: "system",
          bodyText: text,
          now,
        });
        await this.messageRepo.saveMessage(createdMsg);
        room.recordMessage(seq, text, now);
        await this.roomRepo.saveRoom(room);

        return {
          resolvedRoomId: room.id,
          allUserIds: beforeUserIds,
          removedUserId: target.userId,
          systemMsg: createdMsg,
        };
      },
    );

    this.broadcastSystemMessage(resolvedRoomId, systemMsg, principal.userId, allUserIds);
    this.broker.publishToUsers(allUserIds, {
      type: "room.updated",
      roomId: resolvedRoomId,
      removedUserId,
    });
  }

  async markRead(
    principal: AuthPrincipal,
    roomId: string,
    body: MarkRoomReadRequest,
  ): Promise<{ roomId: string; lastReadSeq: number }> {
    const { resolvedRoomId, lastReadSeq, memberUserIds } = await this.tx.inWriteTx(async () => {
      const room = await this.roomRepo.findById(roomId);
      const membership = room
        ? await this.roomRepo.findActiveUserMember(room.id, principal.userId)
        : null;
      if (!room || !membership) {
        throw new BusinessException(MessagingErrorCode.ROOM_NOT_FOUND);
      }
      const targetSeq =
        body.seq !== undefined ? Math.min(body.seq, room.lastSeq) : room.lastSeq;
      membership.markRead(targetSeq);
      await this.roomRepo.saveMember(membership);
      const userIds = await this.roomRepo.listActiveUserIdsInRoom(room.id);
      return { resolvedRoomId: room.id, lastReadSeq: membership.lastReadSeq, memberUserIds: userIds };
    });

    emitUserRoomAcknowledged(principal.userId, resolvedRoomId);

    this.broker.publishToUsers(memberUserIds, {
      type: "read.updated",
      roomId: resolvedRoomId,
      userId: principal.userId,
      lastReadSeq,
    });
    return { roomId: resolvedRoomId, lastReadSeq };
  }

  async resetContext(principal: AuthPrincipal, roomId: string): Promise<ChatMessageView> {
    const now = this.clock.now();
    const { resolvedRoomId, dividerMessage, memberUserIds } = await this.tx.inWriteTx(async () => {
      const room = await this.roomRepo.findById(roomId);
      const membership = room
        ? await this.roomRepo.findActiveUserMember(room.id, principal.userId)
        : null;
      if (!room || !membership) {
        throw new BusinessException(MessagingErrorCode.ROOM_NOT_FOUND);
      }

      const seq = await this.roomRepo.allocateNextSeq(room.id);
      const divider = ChatMessage.create({
        id: crypto.randomUUID(),
        roomId: room.id,
        seq,
        senderType: "system",
        messageKind: "context_reset",
        bodyText: `${principal.displayName}님이 에이전트 대화 문맥을 초기화했습니다. 이후 메시지는 새 문맥으로 처리됩니다.`,
        now,
      });
      await this.messageRepo.saveMessage(divider);
      room.resetContext(seq, now);
      await this.roomRepo.saveRoom(room);
      membership.markRead(seq);
      await this.roomRepo.saveMember(membership);

      const userIds = await this.roomRepo.listActiveUserIdsInRoom(room.id);
      return { resolvedRoomId: room.id, dividerMessage: divider, memberUserIds: userIds };
    });

    const view = this.broadcastSystemMessage(
      resolvedRoomId,
      dividerMessage,
      principal.userId,
      memberUserIds,
    );
    this.broker.publishToUsers(memberUserIds, { type: "room.updated", roomId: resolvedRoomId });
    return view;
  }

  private async ensureDefaultGeneralChannel(principal: AuthPrincipal): Promise<void> {
    const existing = await this.tx.inReadTx(() =>
      this.roomRepo.findByDirectKey(ChatRoom.DEFAULT_CHANNEL_KEY),
    );
    const now = this.clock.now();
    if (existing) {
      const member = await this.tx.inReadTx(() =>
        this.roomRepo.findActiveUserMember(existing.id, principal.userId),
      );
      if (member) return;
      await this.tx.inWriteTx(async () => {
        const doubleCheck = await this.roomRepo.findActiveUserMember(existing.id, principal.userId);
        if (doubleCheck) return;
        await this.roomRepo.saveMember(
          ChatRoomMember.createUser({
            id: crypto.randomUUID(),
            roomId: existing.id,
            userId: principal.userId,
            role: "member",
            now,
          }),
        );
      });
      return;
    }

    try {
      await withPublicIdRetry((publicId) =>
        this.tx.inWriteTx(async () => {
          const doubleCheck = await this.roomRepo.findByDirectKey(ChatRoom.DEFAULT_CHANNEL_KEY);
          if (doubleCheck) {
            const member = await this.roomRepo.findActiveUserMember(
              doubleCheck.id,
              principal.userId,
            );
            if (!member) {
              await this.roomRepo.saveMember(
                ChatRoomMember.createUser({
                  id: crypto.randomUUID(),
                  roomId: doubleCheck.id,
                  userId: principal.userId,
                  role: "member",
                  now,
                }),
              );
            }
            return;
          }
          const room = ChatRoom.createDefaultChannel({
            id: crypto.randomUUID(),
            publicId,
            createdByUserId: principal.userId,
            now,
          });
          await this.roomRepo.saveRoom(room);
          await this.roomRepo.saveMember(
            ChatRoomMember.createUser({
              id: crypto.randomUUID(),
              roomId: room.id,
              userId: principal.userId,
              role: "owner",
              pinned: true,
              now,
            }),
          );
        }),
      );
    } catch {
      // 동시 최초 진입으로 unique(direct_key)가 충돌하면 재조회해 현재 사용자만 안전하게 합류시킵니다.
      const raced = await this.tx.inReadTx(() =>
        this.roomRepo.findByDirectKey(ChatRoom.DEFAULT_CHANNEL_KEY),
      );
      if (!raced) return;
      await this.tx.inWriteTx(async () => {
        const member = await this.roomRepo.findActiveUserMember(raced.id, principal.userId);
        if (!member) {
          await this.roomRepo.saveMember(
            ChatRoomMember.createUser({
              id: crypto.randomUUID(),
              roomId: raced.id,
              userId: principal.userId,
              role: "member",
              now,
            }),
          );
        }
      });
    }
  }

  private async openOrCreateDm(
    principal: AuthPrincipal,
    targetUserId: string | undefined,
  ): Promise<ChatRoomDetailView> {
    if (!targetUserId) {
      throw new BusinessException(MessagingErrorCode.TARGET_USER_NOT_FOUND);
    }
    const targetUser = await this.identity.findActiveUserById(targetUserId);
    if (!targetUser) {
      throw new BusinessException(MessagingErrorCode.TARGET_USER_NOT_FOUND);
    }

    const directKey = ChatRoom.dmDirectKey(principal.userId, targetUser.id);
    const now = this.clock.now();

    const roomId = await withPublicIdRetry((publicId) =>
      this.tx.inWriteTx(async () => {
        const existing = await this.roomRepo.findByDirectKey(directKey);
        if (existing) {
          const myMembership = await this.roomRepo.findActiveUserMember(
            existing.id,
            principal.userId,
          );
          if (!myMembership) {
            await this.roomRepo.saveMember(
              ChatRoomMember.createUser({
                id: crypto.randomUUID(),
                roomId: existing.id,
                userId: principal.userId,
                role: "member",
                now,
              }),
            );
          } else if (myMembership.hidden) {
            myMembership.updatePreferences({ hidden: false });
            await this.roomRepo.saveMember(myMembership);
          }
          return existing.id;
        }

        const room = ChatRoom.createDm({
          id: crypto.randomUUID(),
          publicId,
          userAId: principal.userId,
          userBId: targetUser.id,
          createdByUserId: principal.userId,
          now,
        });
        await this.roomRepo.saveRoom(room);
        await this.roomRepo.saveMember(
          ChatRoomMember.createUser({
            id: crypto.randomUUID(),
            roomId: room.id,
            userId: principal.userId,
            role: "owner",
            now,
          }),
        );
        await this.roomRepo.saveMember(
          ChatRoomMember.createUser({
            id: crypto.randomUUID(),
            roomId: room.id,
            userId: targetUser.id,
            role: "member",
            now,
          }),
        );
        return room.id;
      }),
    );

    this.broker.publishToUsers([principal.userId, targetUser.id], {
      type: "room.updated",
      roomId,
    });
    return this.getRoomDetail(principal, roomId);
  }

  private async openOrCreateBotDm(
    principal: AuthPrincipal,
    targetBotId: string | undefined,
  ): Promise<ChatRoomDetailView> {
    if (!targetBotId) {
      throw new BusinessException(MessagingErrorCode.TARGET_BOT_NOT_FOUND);
    }
    const bot = await this.assistant.findReadableBot(targetBotId, principal.userId);
    if (!bot || bot.scope === "personal") {
      throw new BusinessException(MessagingErrorCode.TARGET_BOT_NOT_FOUND);
    }

    const directKey = ChatRoom.botDmDirectKey(principal.userId, bot.id);
    const now = this.clock.now();

    const roomId = await withPublicIdRetry((publicId) =>
      this.tx.inWriteTx(async () => {
        const existing = await this.roomRepo.findByDirectKey(directKey);
        if (existing) {
          const myMembership = await this.roomRepo.findActiveUserMember(
            existing.id,
            principal.userId,
          );
          if (myMembership?.hidden) {
            myMembership.updatePreferences({ hidden: false });
            await this.roomRepo.saveMember(myMembership);
          }
          return existing.id;
        }

        const room = ChatRoom.createBotDm({
          id: crypto.randomUUID(),
          publicId,
          userId: principal.userId,
          botId: bot.id,
          botName: bot.name,
          now,
        });
        await this.roomRepo.saveRoom(room);
        await this.roomRepo.saveMember(
          ChatRoomMember.createUser({
            id: crypto.randomUUID(),
            roomId: room.id,
            userId: principal.userId,
            role: "owner",
            pinned: bot.scope === "personal" && bot.isDefault,
            now,
          }),
        );
        await this.roomRepo.saveMember(
          ChatRoomMember.createBot({
            id: crypto.randomUUID(),
            roomId: room.id,
            botId: bot.id,
            now,
          }),
        );
        return room.id;
      }),
    );

    this.broker.publishToUser(principal.userId, { type: "room.updated", roomId });
    return this.getRoomDetail(principal, roomId);
  }

  private async createGroupRoom(
    principal: AuthPrincipal,
    body: CreateRoomRequest,
  ): Promise<ChatRoomDetailView> {
    const activeUsers = await this.identity.listActiveUsers();
    const activeUserSet = new Set(activeUsers.map((u) => u.id));
    const invitedUserIds = [...new Set(body.memberUserIds ?? [])].filter(
      (id) => id !== principal.userId && activeUserSet.has(id),
    );

    const requestedBotIds = [...new Set(body.memberBotIds ?? [])];
    const accessibleBots =
      requestedBotIds.length > 0 ? await this.assistant.listAccessibleBots(principal.userId) : [];
    const accessibleBotIdSet = new Set(accessibleBots.map((b) => b.id));
    const invitedBotIds = requestedBotIds.filter((botId) => accessibleBotIdSet.has(botId));

    const now = this.clock.now();
    const room = await withPublicIdRetry((publicId) =>
      this.tx.inWriteTx(async () => {
        const created = ChatRoom.createGroup({
          id: crypto.randomUUID(),
          publicId,
          name: body.name ?? "새 그룹 대화",
          description: body.description,
          roomType: body.roomType ?? "channel_public",
          createdByUserId: principal.userId,
          now,
        });
        await this.roomRepo.saveRoom(created);
        const membersToCreate: ChatRoomMember[] = [
          ChatRoomMember.createUser({
            id: crypto.randomUUID(),
            roomId: created.id,
            userId: principal.userId,
            role: "owner",
            now,
          }),
          ...invitedUserIds.map((uid) =>
            ChatRoomMember.createUser({
              id: crypto.randomUUID(),
              roomId: created.id,
              userId: uid,
              role: "member",
              now,
            }),
          ),
          ...invitedBotIds.map((bid) =>
            ChatRoomMember.createBot({
              id: crypto.randomUUID(),
              roomId: created.id,
              botId: bid,
              now,
            }),
          ),
        ];
        await this.roomRepo.saveMembers(membersToCreate);

        const seq = await this.roomRepo.allocateNextSeq(created.id);
        const intro = ChatMessage.create({
          id: crypto.randomUUID(),
          roomId: created.id,
          seq,
          senderType: "system",
          messageKind: "system",
          bodyText: `${principal.displayName}님이 '${created.name}' 그룹 대화를 시작했습니다.`,
          now,
        });
        await this.messageRepo.saveMessage(intro);
        created.recordMessage(seq, intro.bodyText, now);
        await this.roomRepo.saveRoom(created);
        return created;
      }),
    );

    const allUserIds = [principal.userId, ...invitedUserIds];
    this.broker.publishToUsers(allUserIds, { type: "room.updated", roomId: room.id });
    return this.getRoomDetail(principal, room.id);
  }

  private broadcastSystemMessage(
    roomId: string,
    message: ChatMessage,
    viewerUserId: string,
    memberUserIds: ReadonlyArray<string>,
  ): ChatMessageView {
    const [view] = this.presenter.toMessageViews({
      messages: [message],
      viewerUserId,
      users: new Map(),
      bots: new Map(),
      attachmentsByMessageId: new Map(),
      reactionsByMessageId: new Map(),
      approvalsByMessageId: new Map(),
      replyTargetsById: new Map(),
    });
    this.broker.publishToUsers(memberUserIds, {
      type: "message.created",
      roomId,
      message: view,
    });
    return view!;
  }
}
