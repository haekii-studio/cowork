import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { BusinessException } from "../src/shared/error/business-exception";
import { DomainRuleViolation } from "../src/shared/domain/domain-rule-violation";
import { isPublicId, isUuid } from "../src/shared/domain/public-id";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import type { AssistantFacade, BotSummary } from "../src/modules/assistant";
import { AssistantService } from "../src/modules/assistant/application/chat/assistant.service";
import type { AssistantQuery } from "../src/modules/assistant/application/assistant.query";
import { AssistantProfile } from "../src/modules/assistant/domain/profile/assistant-profile";
import type { AssistantRepository } from "../src/modules/assistant/domain/assistant.repository";
import type { LlmProviderRepository } from "../src/modules/assistant/domain/provider/llm-provider.repository";
import { DrizzleAssistantRepository } from "../src/modules/assistant/infrastructure/drizzle-assistant.repository";
import type { AuthPrincipal, IdentityFacade } from "../src/modules/identity";
import { RoleService } from "../src/modules/identity/application/role/role.service";
import { IdentityErrorCode } from "../src/modules/identity/application/identity.error-code";
import { Role } from "../src/modules/identity/domain/role/role";
import type { RoleRepository } from "../src/modules/identity/domain/role/role.repository";
import type { UserRepository } from "../src/modules/identity/domain/user/user.repository";
import { SYSTEM_ROLE_IDS } from "../src/modules/identity/domain/role/permission-key";
import { ApprovalsService } from "../src/modules/messaging/application/approvals/approvals.service";
import { MessagesService } from "../src/modules/messaging/application/messages/messages.service";
import type { MessagingQuery } from "../src/modules/messaging/application/messaging.query";
import { RoomMemoriesService } from "../src/modules/messaging/application/rooms/room-memories.service";
import { RoomsService } from "../src/modules/messaging/application/rooms/rooms.service";
import { MessagingPresenter } from "../src/modules/messaging/application/runtime/messaging-presenter";
import { SchedulesService } from "../src/modules/messaging/application/schedules/schedules.service";
import { ChatApproval } from "../src/modules/messaging/domain/approval/chat-approval";
import type { ChatApprovalRepository } from "../src/modules/messaging/domain/approval/chat-approval.repository";
import { ChatMessage } from "../src/modules/messaging/domain/message/chat-message";
import type { ChatMessageRepository } from "../src/modules/messaging/domain/message/chat-message.repository";
import type { RealtimeBrokerPort } from "../src/modules/messaging/domain/ports/realtime-broker.port";
import { ChatRoom } from "../src/modules/messaging/domain/room/chat-room";
import { ChatRoomMember } from "../src/modules/messaging/domain/room/chat-room-member";
import type { ChatRoomRepository } from "../src/modules/messaging/domain/room/chat-room.repository";
import { BotSchedule } from "../src/modules/messaging/domain/schedule/bot-schedule";
import type { BotScheduleRepository } from "../src/modules/messaging/domain/schedule/bot-schedule.repository";
import { DrizzleChatRoomRepository } from "../src/modules/messaging/infrastructure/drizzle-chat-room.repository";
import { DrizzleMessagingQuery } from "../src/modules/messaging/infrastructure/drizzle-messaging.query";
import type { NotificationsFacade } from "../src/modules/notifications";
import type { StorageFacade } from "../src/modules/storage";

const NOW = new Date("2026-12-29T08:30:00.000Z");

const OWNER: AuthPrincipal = {
  userId: "11111111-1111-4111-8111-111111111111",
  email: "owner@example.com",
  displayName: "소유자",
  role: "owner",
  authType: "session",
  scopes: [],
  allowedProjectIds: null,
};

function makePgUniqueError(constraint: string): Error {
  const cause = Object.assign(new Error("duplicate key value violates unique constraint"), {
    code: "23505",
    constraint,
  });
  return Object.assign(new Error("Failed query"), { cause });
}

function makeInspectingTx(rowsByMatch: (sql: string) => Record<string, unknown>[]) {
  const dialect = new PgDialect();
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const chain = {
    from: () => chain,
    leftJoin: () => chain,
    innerJoin: () => chain,
    where: (condition: SQL) => {
      const compiled = dialect.sqlToQuery(condition);
      calls.push({ sql: compiled.sql, params: compiled.params });
      const result = rowsByMatch(compiled.sql);
      return {
        limit: async () => result,
        orderBy: async () => result,
      };
    },
  };
  const tx: TxManager = {
    inReadTx: async (fn) => fn(),
    inWriteTx: async (fn) => fn(),
    current: () => ({ select: () => chain }) as unknown as ReturnType<TxManager["current"]>,
  };
  return { tx, calls };
}

describe("messaging·assistant public_id 듀얼 리드 및 삭제 봇 목록 정합성", () => {
  it("ChatRoom·AssistantProfile 생성 시 12자 publicId를 자동 발급하고 잘못된 형식은 거부한다", () => {
    const group = ChatRoom.createGroup({
      id: "22222222-2222-4222-8222-222222222222",
      name: "일반 채널",
      createdByUserId: OWNER.userId,
      now: NOW,
    });
    const dm = ChatRoom.createDm({
      id: "33333333-3333-4333-8333-333333333333",
      userAId: OWNER.userId,
      userBId: "44444444-4444-4444-8444-444444444444",
      createdByUserId: OWNER.userId,
      now: NOW,
    });
    const bot = AssistantProfile.createBot({
      id: "55555555-5555-4555-8555-555555555555",
      scope: "org",
      ownerUserId: OWNER.userId,
      name: "안내 에이전트",
      now: NOW,
    });

    expect(isPublicId(group.publicId)).toBe(true);
    expect(isPublicId(dm.publicId)).toBe(true);
    expect(isPublicId(bot.publicId)).toBe(true);

    expect(() =>
      ChatRoom.createGroup({
        id: "22222222-2222-4222-8222-222222222222",
        publicId: "short",
        name: "오류 채널",
        createdByUserId: OWNER.userId,
        now: NOW,
      }),
    ).toThrow(DomainRuleViolation);

    expect(() =>
      AssistantProfile.createBot({
        id: "55555555-5555-4555-8555-555555555555",
        publicId: "bad-public!",
        scope: "org",
        ownerUserId: OWNER.userId,
        name: "오류 에이전트",
        now: NOW,
      }),
    ).toThrow(DomainRuleViolation);
  });

  it("DrizzleChatRoomRepository·DrizzleAssistantRepository는 public_id 우선 조회, UUID 하위호환, 비정상 ID 조기 차단을 수행한다", async () => {
    const roomRow = {
      id: "22222222-2222-4222-8222-222222222222",
      publicId: "RmAbc1234567",
      kind: "group" as const,
      directKey: null,
      name: "일반",
      description: "",
      roomType: "channel_public" as const,
      defaultBotIds: [],
      overrideModel: null,
      overrideThinking: null,
      approvalPolicy: "read_auto" as const,
      retentionDays: 0,
      createdByUserId: OWNER.userId,
      primaryBotId: null,
      lastSeq: 0,
      contextResetSeq: 0,
      rollingSummary: "",
      summarizedUntilSeq: 0,
      lastMessagePreview: "",
      lastMessageAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
      archivedAt: null,
    };
    const roomTx = makeInspectingTx(() => [roomRow]);
    const roomRepo = new DrizzleChatRoomRepository(roomTx.tx);
    expect((await roomRepo.findById(roomRow.publicId))?.id).toBe(roomRow.id);
    expect((await roomRepo.findById(roomRow.id))?.publicId).toBe(roomRow.publicId);
    expect(await roomRepo.findById("invalid")).toBeNull();
    expect(roomTx.calls).toHaveLength(2);
    expect(roomTx.calls[0]!.sql).toContain('"public_id"');
    expect(roomTx.calls[1]!.sql).toContain('"id"');

    const botRow = {
      id: "55555555-5555-4555-8555-555555555555",
      publicId: "BtAbc1234567",
      scope: "org" as const,
      ownerUserId: OWNER.userId,
      name: "도움 에이전트",
      description: "",
      avatarShape: "asterisk",
      avatarColor: "#7C5CE7",
      avatarStyle: "3d" as const,
      avatarUrl: null,
      avatarDominantColor: null,
      handle: "@helper",
      engine: "builtin" as const,
      acpEndpoint: "",
      thinkingLevel: "보통" as const,
      invokeScope: "전체" as const,
      coreConnectionsJson: { knowledge: true, feed: true, memory: true },
      disabledEquipmentKeys: [],
      routines: [],
      isDefault: false,
      systemInstructions: "",
      preferredProviderId: null,
      preferredModel: null,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
    };
    const botTx = makeInspectingTx(() => [botRow]);
    const botRepo = new DrizzleAssistantRepository(botTx.tx);
    expect((await botRepo.findProfileById(botRow.publicId))?.id).toBe(botRow.id);
    expect((await botRepo.findProfileById(botRow.id))?.publicId).toBe(botRow.publicId);
    expect(await botRepo.findProfileById("invalid")).toBeNull();
    expect(botTx.calls).toHaveLength(2);
    expect(botTx.calls[0]!.sql).toContain('"public_id"');
    expect(botTx.calls[1]!.sql).toContain('"id"');
  });

  it("DrizzleMessagingQuery.listRoomsForUser는 소프트 삭제·누락된 봇 멤버를 activeMembers 쿼리에서 제외한다", async () => {
    const roomRow = {
      id: "22222222-2222-4222-8222-222222222222",
      publicId: "RmQry1234567",
      kind: "group" as const,
      directKey: null,
      name: "개발",
      description: "",
      roomType: "channel_public" as const,
      defaultBotIds: [],
      overrideModel: null,
      overrideThinking: null,
      approvalPolicy: "read_auto" as const,
      retentionDays: 0,
      createdByUserId: OWNER.userId,
      primaryBotId: null,
      lastSeq: 0,
      contextResetSeq: 0,
      rollingSummary: "",
      summarizedUntilSeq: 0,
      lastMessagePreview: "",
      lastMessageAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
      archivedAt: null,
    };
    const memberRow = {
      id: "66666666-6666-4666-8666-666666666666",
      roomId: roomRow.id,
      memberType: "user" as const,
      userId: OWNER.userId,
      botId: null,
      role: "owner" as const,
      lastReadSeq: 0,
      pinned: false,
      muted: false,
      notifyMode: "mentions" as const,
      hidden: false,
      joinedAt: NOW,
      leftAt: null,
    };

    const queryTx = makeInspectingTx((sql) => {
      if (sql.includes('"chat_rooms"."archived_at"')) {
        return [{ room: roomRow, membership: memberRow }];
      }
      return [{ member: memberRow }];
    });
    const messagingQuery = new DrizzleMessagingQuery(queryTx.tx);
    const records = await messagingQuery.listRoomsForUser(OWNER.userId);

    expect(records).toHaveLength(1);
    expect(records[0]!.room.publicId).toBe(roomRow.publicId);
    expect(records[0]!.activeMembers).toHaveLength(1);
    const memberSql = queryTx.calls[1]!.sql;
    expect(memberSql).toContain('"assistant_profiles"."id" is not null');
    expect(memberSql).toContain('"assistant_profiles"."deleted_at" is null');
  });

  it("RoomsService는 생성 시 public_id 충돌을 재시도하고 publicId로 단건 조회·수정·읽음 처리를 내부 UUID로 안전하게 수행한다", async () => {
    const rooms = new Map<string, ChatRoom>();
    const members: ChatRoomMember[] = [];
    const seenUserMemberRoomIds: string[] = [];
    const publishedEvents: Array<Record<string, unknown>> = [];
    let roomSaveAttempts = 0;

    const findDualRoom = (id: string) => {
      const active = [...rooms.values()].filter((r) => !r.archivedAt);
      return active.find((r) => r.publicId === id) ?? active.find((r) => r.id === id) ?? null;
    };

    const roomRepo: ChatRoomRepository = {
      findById: async (id) => findDualRoom(id),
      findByDirectKey: async (key) =>
        [...rooms.values()].find((r) => !r.archivedAt && r.directKey === key) ?? null,
      saveRoom: async (room) => {
        roomSaveAttempts += 1;
        if (roomSaveAttempts === 1) {
          throw makePgUniqueError("uq_chat_rooms_public_id");
        }
        rooms.set(room.id, room);
      },
      deleteRoom: async (id) => {
        rooms.delete(id);
      },
      deleteBotDmRoomsByBotId: async () => [],
      allocateNextSeq: async (id) => {
        const r = rooms.get(id)!;
        return r.lastSeq + 1;
      },
      listActiveMembers: async (id) => members.filter((m) => m.roomId === id && !m.leftAt),
      findActiveUserMember: async (roomId, userId) => {
        seenUserMemberRoomIds.push(roomId);
        return (
          members.find(
            (m) => m.roomId === roomId && m.memberType === "user" && m.userId === userId && !m.leftAt,
          ) ?? null
        );
      },
      findActiveBotMember: async () => null,
      findMemberById: async (memberId) => members.find((m) => m.id === memberId) ?? null,
      listActiveUserIdsInRoom: async (id) =>
        members
          .filter((m) => m.roomId === id && m.memberType === "user" && !m.leftAt && m.userId)
          .map((m) => m.userId!),
      saveMember: async (m) => {
        const idx = members.findIndex((item) => item.id === m.id);
        if (idx >= 0) members[idx] = m;
        else members.push(m);
      },
      saveMembers: async (list) => {
        members.push(...list);
      },
    };

    const messageRepo = {
      saveMessage: async () => {},
    } as unknown as ChatMessageRepository;
    const approvalRepo = {
      listByRoom: async () => [],
    } as unknown as ChatApprovalRepository;
    const query = {
      countActiveSchedulesByRoom: async () => 0,
    } as unknown as MessagingQuery;
    const identity = {
      listActiveUsers: async () => [],
      findUsersByIds: async () => new Map(),
    } as unknown as IdentityFacade;
    const assistant = {
      listAccessibleBots: async () => [],
      findBotsByIds: async () => new Map<string, BotSummary>(),
    } as unknown as AssistantFacade;
    const broker: RealtimeBrokerPort = {
      registerConnection: () => {},
      unregisterConnection: () => {},
      disconnectSession: () => {},
      publishToUser: (_u, event) => {
        publishedEvents.push(event);
      },
      publishToUsers: (_u, event) => {
        publishedEvents.push(event);
      },
      publishToAll: (event) => {
        publishedEvents.push(event);
      },
      getConnectedUserCount: () => 0,
    };
    const presenter = new MessagingPresenter(identity, assistant);
    const tx: TxManager = {
      inReadTx: async (fn) => fn(),
      inWriteTx: async (fn) => fn(),
      current: () => {
        throw new Error("unused");
      },
    };

    const service = new RoomsService(
      roomRepo,
      messageRepo,
      approvalRepo,
      query,
      identity,
      assistant,
      broker,
      presenter,
      tx,
      { now: () => NOW },
    );

    const created = await service.createOrOpenRoom(OWNER, {
      kind: "group",
      name: "테스트 채널",
      description: "",
      roomType: "channel_public",
      memberUserIds: [],
      memberBotIds: [],
    });

    expect(roomSaveAttempts).toBe(3); // 1회 충돌 + 1회 성공 + intro recordMessage 저장
    expect(isPublicId(created.publicId!)).toBe(true);
    expect(isUuid(created.id)).toBe(true);

    const byPublicId = await service.getRoomDetail(OWNER, created.publicId!);
    expect(byPublicId.id).toBe(created.id);
    expect(byPublicId.publicId).toBe(created.publicId);

    const updated = await service.updateRoom(OWNER, created.publicId!, { name: "변경된 채널" });
    expect(updated.id).toBe(created.id);
    expect(updated.title).toBe("변경된 채널");

    const readRes = await service.markRead(OWNER, created.publicId!, { seq: 1 });
    expect(readRes.roomId).toBe(created.id);
    expect(seenUserMemberRoomIds.every((id) => id === created.id)).toBe(true);
    expect(
      publishedEvents.every((e) => typeof e.roomId !== "string" || e.roomId === created.id),
    ).toBe(true);
  });

  it("AssistantService는 생성 시 public_id 충돌을 재시도하고 publicId로 조회·수정·삭제 및 뷰 노출을 지원한다", async () => {
    const profiles = new Map<string, AssistantProfile>();
    let saveAttempts = 0;

    const findDualBot = (id: string) => {
      const active = [...profiles.values()].filter((p) => !p.deletedAt);
      return active.find((p) => p.publicId === id) ?? active.find((p) => p.id === id) ?? null;
    };

    const repo = {
      findProfileById: async (id: string) => findDualBot(id),
      findProfilesByIds: async (ids: ReadonlyArray<string>) =>
        ids.map((id) => profiles.get(id)).filter((p): p is AssistantProfile => Boolean(p)),
      saveProfile: async (profile: AssistantProfile) => {
        saveAttempts += 1;
        if (saveAttempts === 1) {
          throw makePgUniqueError("uq_assistant_profiles_public_id");
        }
        profiles.set(profile.id, profile);
      },
      countPendingApprovals: async () => 0,
      listEquipments: async () => [],
      countMemoriesByProfiles: async () => new Map<string, number>(),
    } as unknown as AssistantRepository;

    const providerRepo = {
      listActive: async () => [],
    } as unknown as LlmProviderRepository;

    const tx: TxManager = {
      inReadTx: async (fn) => fn(),
      inWriteTx: async (fn) => fn(),
      current: () => {
        throw new Error("unused");
      },
    };

    const service = new AssistantService(
      repo,
      {} as AssistantQuery,
      providerRepo,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      tx,
      { now: () => NOW },
    );

    const created = await service.createBot(OWNER, {
      scope: "org",
      name: "테스트 봇",
      description: "소개",
      systemInstructions: "",
      routines: [],
    });

    expect(saveAttempts).toBe(2);
    expect(isPublicId(created.publicId!)).toBe(true);
    expect(isUuid(created.id)).toBe(true);

    const fetched = await service.getBot(OWNER, created.publicId!);
    expect(fetched.id).toBe(created.id);

    const updated = await service.updateBot(OWNER, created.publicId!, { name: "수정된 봇" });
    expect(updated.id).toBe(created.id);
    expect(updated.name).toBe("수정된 봇");

    await service.deleteBot(OWNER, created.publicId!);
    expect(profiles.get(created.id)?.deletedAt).not.toBeNull();
  });

  it("RoleService.deleteRole은 fallbackRoleId가 publicId로 자신을 가리켜도 INVALID_FALLBACK_ROLE을 반환한다", async () => {
    const customRole = Role.create({
      id: "77777777-7777-4777-8777-777777777777",
      publicId: "RlSelf123456",
      slug: "custom",
      name: "커스텀",
      isSystem: false,
      permissions: ["knowledge.read"],
      now: NOW,
    });
    const memberRole = Role.create({
      id: SYSTEM_ROLE_IDS.member,
      slug: "member",
      name: "멤버",
      isSystem: true,
      permissions: [],
      now: NOW,
    });
    const list = [customRole, memberRole];
    const roleRepo = {
      findById: async (id: string) =>
        list.find((r) => r.publicId === id) ?? list.find((r) => r.id === id) ?? null,
      listMemberIdsByRoleIds: async () => new Map<string, string[]>(),
    } as unknown as RoleRepository;
    const tx: TxManager = {
      inReadTx: async (fn) => fn(),
      inWriteTx: async (fn) => fn(),
      current: () => {
        throw new Error("unused");
      },
    };
    const service = new RoleService(roleRepo, {} as UserRepository, tx, { now: () => NOW });

    await expect(
      service.deleteRole(customRole.id, OWNER, customRole.publicId),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof BusinessException &&
        err.errorCode === IdentityErrorCode.INVALID_FALLBACK_ROLE,
    );
  });

  it("MessagesService·ApprovalsService·SchedulesService·RoomMemoriesService는 publicId 호출 시 내부 UUID(room.id)로 모든 FK 조회·저장·이벤트를 처리한다", async () => {
    const room = ChatRoom.createGroup({
      id: "22222222-2222-4222-8222-222222222222",
      publicId: "RmSvc1234567",
      name: "협업 채널",
      createdByUserId: OWNER.userId,
      now: NOW,
    });
    const member = ChatRoomMember.createUser({
      id: "66666666-6666-4666-8666-666666666666",
      roomId: room.id,
      userId: OWNER.userId,
      role: "owner",
      now: NOW,
    });
    const message = ChatMessage.create({
      id: "88888888-8888-4888-8888-888888888888",
      roomId: room.id,
      seq: 1,
      senderType: "user",
      senderUserId: OWNER.userId,
      messageKind: "text",
      bodyText: "원문",
      now: NOW,
    });
    const schedule = BotSchedule.create({
      id: "99999999-9999-4999-8999-999999999999",
      roomId: room.id,
      botId: "55555555-5555-4555-8555-555555555555",
      ownerUserId: OWNER.userId,
      title: "점검",
      prompt: "상태 확인",
      scheduleKind: "once",
      runAt: new Date(NOW.getTime() + 60_000),
      timezone: "Asia/Seoul",
      enabled: true,
      notifyOnComplete: true,
      now: NOW,
    });
    const approval = ChatApproval.createPending({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      roomId: room.id,
      botId: null,
      requestedByUserId: OWNER.userId,
      toolName: "channel_update_info",
      title: "채널 이름 변경",
      summary: "요약",
      toolArgs: { roomId: room.publicId, name: "새 협업 채널" },
      now: NOW,
    });

    const recordedRoomIds: string[] = [];
    const publishedRoomIds: string[] = [];
    const assertInternalRoomId = (id: string) => {
      recordedRoomIds.push(id);
      if (id !== room.id) {
        throw new Error(`Expected internal UUID ${room.id}, got ${id}`);
      }
    };

    const roomRepo: ChatRoomRepository = {
      findById: async (id) => (id === room.publicId || id === room.id ? room : null),
      findByDirectKey: async () => null,
      saveRoom: async () => {},
      deleteRoom: async (id) => assertInternalRoomId(id),
      deleteBotDmRoomsByBotId: async () => [],
      allocateNextSeq: async (id) => {
        assertInternalRoomId(id);
        return room.lastSeq + 1;
      },
      listActiveMembers: async (id) => {
        assertInternalRoomId(id);
        return [member];
      },
      findActiveUserMember: async (id, userId) => {
        assertInternalRoomId(id);
        return userId === OWNER.userId ? member : null;
      },
      findActiveBotMember: async (id) => {
        assertInternalRoomId(id);
        return null;
      },
      findMemberById: async () => member,
      listActiveUserIdsInRoom: async (id) => {
        assertInternalRoomId(id);
        return [OWNER.userId];
      },
      saveMember: async (m) => assertInternalRoomId(m.roomId),
      saveMembers: async (list) => list.forEach((m) => assertInternalRoomId(m.roomId)),
    };
    const messageRepo = {
      findMessageByClientId: async (id: string) => {
        assertInternalRoomId(id);
        return null;
      },
      findMessageById: async () => message,
      findAttachmentsByIds: async (id: string) => {
        assertInternalRoomId(id);
        return [];
      },
      bindAttachmentsToMessage: async (id: string) => assertInternalRoomId(id),
      listAttachmentsByMessageId: async () => [],
      saveMessage: async (m: ChatMessage) => assertInternalRoomId(m.roomId),
      toggleReaction: async () => {},
      listReactionsForMessage: async () => [],
    } as unknown as ChatMessageRepository;
    const scheduleRepo = {
      listByRoom: async (id: string) => {
        assertInternalRoomId(id);
        return [schedule];
      },
      findById: async () => schedule,
      save: async (s: BotSchedule) => assertInternalRoomId(s.roomId),
    } as unknown as BotScheduleRepository;
    const approvalRepo = {
      findById: async () => approval,
      save: async () => {},
    } as unknown as ChatApprovalRepository;
    const broker: RealtimeBrokerPort = {
      registerConnection: () => {},
      unregisterConnection: () => {},
      disconnectSession: () => {},
      publishToUser: (_u, event) => {
        if (typeof event.roomId === "string") publishedRoomIds.push(event.roomId);
      },
      publishToUsers: (_u, event) => {
        if (typeof event.roomId === "string") publishedRoomIds.push(event.roomId);
      },
      publishToAll: (event) => {
        if (typeof event.roomId === "string") publishedRoomIds.push(event.roomId);
      },
      getConnectedUserCount: () => 0,
    };
    const identity = {
      findUsersByIds: async () => new Map(),
      listActiveUsers: async () => [],
    } as unknown as IdentityFacade;
    const assistant = {
      findBotsByIds: async () => new Map<string, BotSummary>(),
      listAccessibleBots: async () => [],
      listRoomMemories: async (id: string) => {
        assertInternalRoomId(id);
        return [];
      },
      deleteRoomMemory: async (id: string) => {
        assertInternalRoomId(id);
        return true;
      },
    } as unknown as AssistantFacade;
    const presenter = new MessagingPresenter(identity, assistant);
    const tx: TxManager = {
      inReadTx: async (fn) => fn(),
      inWriteTx: async (fn) => fn(),
      current: () => {
        throw new Error("unused");
      },
    };
    const clock = { now: () => NOW };

    const messagesService = new MessagesService(
      roomRepo,
      messageRepo,
      approvalRepo,
      {} as MessagingQuery,
      {} as StorageFacade,
      broker,
      { send: async () => {} } as unknown as NotificationsFacade,
      { triggerReplyInBackground: () => {} } as never,
      presenter,
      tx,
      clock,
    );
    await messagesService.sendMessage(OWNER, room.publicId, {
      bodyText: "안녕하세요",
      attachmentIds: [],
      mentions: [],
    });
    await messagesService.editMessage(OWNER, room.publicId, message.id, {
      bodyText: "수정됨",
      mentions: [],
    });
    await messagesService.toggleReaction(OWNER, room.publicId, message.id, { emoji: "👍" });
    await messagesService.deleteMessage(OWNER, room.publicId, message.id);

    const approvalsService = new ApprovalsService(
      approvalRepo,
      roomRepo,
      {} as never,
      {} as never,
      broker,
      presenter,
      tx,
      clock,
      undefined,
      assistant,
      identity,
    );
    const decided = await approvalsService.decideApproval(OWNER, approval.id, {
      decision: "approve",
    });
    expect(decided.status).toBe("executed");

    const schedulesService = new SchedulesService(
      scheduleRepo,
      roomRepo,
      assistant,
      {} as never,
      broker,
      presenter,
      tx,
      clock,
    );
    await schedulesService.listSchedules(OWNER, room.publicId);
    await schedulesService.updateSchedule(OWNER, room.publicId, schedule.id, { title: "점검2" });
    await schedulesService.deleteSchedule(OWNER, room.publicId, schedule.id);

    const memoriesService = new RoomMemoriesService(roomRepo, assistant, tx);
    await memoriesService.list(OWNER, room.publicId);
    await memoriesService.remove(OWNER, room.publicId, "mem-1");

    expect(recordedRoomIds.length).toBeGreaterThan(10);
    expect(recordedRoomIds.every((id) => id === room.id)).toBe(true);
    expect(publishedRoomIds.length).toBeGreaterThan(5);
    expect(publishedRoomIds.every((id) => id === room.id)).toBe(true);
  });
});
