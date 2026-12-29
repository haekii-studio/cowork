import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { FixedClock } from "../src/shared/domain/clock";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { AssistantToolBuilder } from "../src/modules/assistant/application/chat/assistant-tool.builder";
import { AssistantService } from "../src/modules/assistant/application/chat/assistant.service";
import {
  BotLifecycleRegistry,
  type AssistantFacade,
  type BotSummary,
} from "../src/modules/assistant";
import type { AssistantQuery } from "../src/modules/assistant/application/assistant.query";
import type { AgentRuntimePort } from "../src/modules/assistant/domain/agent-runtime.port";
import type { AssistantRepository } from "../src/modules/assistant/domain/assistant.repository";
import type { ExternalMcpClientPort } from "../src/modules/assistant/domain/external-mcp-client.port";
import { AssistantProfile } from "../src/modules/assistant/domain/profile/assistant-profile";
import type { LlmProviderRepository } from "../src/modules/assistant/domain/provider/llm-provider.repository";
import { DrizzleAssistantRepository } from "../src/modules/assistant/infrastructure/drizzle-assistant.repository";
import type { AuditFacade } from "../src/modules/audit";
import type { CatalogFacade } from "../src/modules/catalog";
import type { FeedFacade } from "../src/modules/feed";
import type { AuthPrincipal, IdentityFacade, UserSummary } from "../src/modules/identity";
import { BookmarksService } from "../src/modules/messaging/application/bookmarks/bookmarks.service";
import { MessagesService } from "../src/modules/messaging/application/messages/messages.service";
import type { MessagingQuery } from "../src/modules/messaging/application/messaging.query";
import { BotDeletedRoomCleanupHook } from "../src/modules/messaging/application/rooms/bot-deleted-room-cleanup.hook";
import type { BotTurnOrchestrator } from "../src/modules/messaging/application/runtime/bot-turn.orchestrator";
import { MessagingPresenter } from "../src/modules/messaging/application/runtime/messaging-presenter";
import type { ChatApprovalRepository } from "../src/modules/messaging/domain/approval/chat-approval.repository";
import type { ChatMessageBookmarkRepository } from "../src/modules/messaging/domain/bookmark/chat-message-bookmark.repository";
import { ChatMessage } from "../src/modules/messaging/domain/message/chat-message";
import type { ChatMessageRepository } from "../src/modules/messaging/domain/message/chat-message.repository";
import type { RealtimeBrokerPort } from "../src/modules/messaging/domain/ports/realtime-broker.port";
import { ChatRoom } from "../src/modules/messaging/domain/room/chat-room";
import { ChatRoomMember } from "../src/modules/messaging/domain/room/chat-room-member";
import type { ChatRoomRepository } from "../src/modules/messaging/domain/room/chat-room.repository";
import { DrizzleChatRoomRepository } from "../src/modules/messaging/infrastructure/drizzle-chat-room.repository";
import { InMemoryRealtimeBroker } from "../src/modules/messaging/infrastructure/in-memory-realtime.broker";
import type { NotificationsFacade } from "../src/modules/notifications";
import type { OntologyFacade } from "../src/modules/ontology";
import type { StorageFacade } from "../src/modules/storage";

const NOW = new Date("2026-12-29T08:00:00.000Z");
const DELETED_AT = new Date("2026-12-29T07:30:00.000Z");
const dialect = new PgDialect();

const passThroughTx: TxManager = {
  inReadTx: (fn) => fn(),
  inWriteTx: (fn) => fn(),
  current: () => ({}) as never,
};

const ownerPrincipal: AuthPrincipal = {
  userId: "00000000-0000-4000-8000-000000000001",
  email: "owner@example.org",
  displayName: "관리자",
  role: "owner",
  authType: "session",
  scopes: [],
  allowedProjectIds: null,
};

function makeBotSummary(overrides: Partial<BotSummary> & { id: string; name: string }): BotSummary {
  return {
    scope: "org",
    ownerUserId: ownerPrincipal.userId,
    description: "테스트 에이전트",
    avatarShape: "cat",
    avatarColor: "emerald",
    avatarUrl: null,
    handle: "@sample-bot",
    engine: "builtin",
    acpEndpoint: "",
    thinkingLevel: "보통",
    invokeScope: "전체",
    coreConnections: { knowledge: true, feed: false, memory: true },
    disabledEquipmentKeys: [],
    isDefault: false,
    deletedAt: null,
    ...overrides,
  };
}

function makeUserSummary(id: string, displayName: string): UserSummary {
  return {
    id,
    email: `${id}@example.org`,
    displayName,
    role: "member",
    avatarMember: "blue",
    avatarBgColor: "#e0e7ff",
    avatarStyle: "3d",
    avatarUrl: null,
    avatarDominantColor: null,
  };
}

function toSqlQuery(expr: SQL | undefined): { sql: string; params: unknown[] } {
  if (!expr) return { sql: "", params: [] };
  const query = dialect.sqlToQuery(expr);
  return { sql: query.sql, params: query.params };
}

function toSqlText(expr: SQL | undefined): string {
  return toSqlQuery(expr).sql;
}

describe("삭제된 에이전트 채널 멤버 정리 · 발신자 표기 보정 · 삭제 감사 로그", () => {
  it("AssistantService.deleteBot은 감사 로그를 기록하고 감사 실패 시에도 삭제 훅을 계속 호출한다", async () => {
    const botId = "00000000-0000-4000-8000-000000000101";
    const profile = AssistantProfile.createBot({
      id: botId,
      scope: "org",
      ownerUserId: ownerPrincipal.userId,
      name: "테스트봇",
      handle: "@test-bot",
      now: NOW,
    });
    const profiles = new Map<string, AssistantProfile>([[botId, profile]]);
    const repo = {
      findProfileById: async (id: string) => {
        const found = profiles.get(id);
        return found && found.deletedAt === null ? found : null;
      },
      saveProfile: async (p: AssistantProfile) => {
        profiles.set(p.id, p);
      },
    } as unknown as AssistantRepository;

    const record = vi.fn(async () => undefined);
    const audit: AuditFacade = { record };
    const registry = new BotLifecycleRegistry();
    const onBotDeleted = vi.fn(async () => undefined);
    registry.register({ onBotDeleted });

    const clock = new FixedClock(NOW);
    const service = new AssistantService(
      repo,
      {} as AssistantQuery,
      { listActive: async () => [] } as unknown as LlmProviderRepository,
      {} as AgentRuntimePort,
      {} as ExternalMcpClientPort,
      new AssistantToolBuilder(
        {} as OntologyFacade,
        {} as CatalogFacade,
        {} as FeedFacade,
        repo,
        passThroughTx,
        clock,
      ),
      {} as OntologyFacade,
      {} as CatalogFacade,
      {} as FeedFacade,
      passThroughTx,
      clock,
      undefined,
      undefined,
      registry,
      audit,
    );

    await service.deleteBot(ownerPrincipal, botId);

    expect(profile.deletedAt).toEqual(NOW);
    expect(record).toHaveBeenCalledWith({
      actorUserId: ownerPrincipal.userId,
      action: "assistant.bot.deleted",
      targetType: "assistant_profile",
      targetId: botId,
      metadata: {
        name: "테스트봇",
        handle: "@test-bot",
        scope: "org",
      },
    });
    expect(onBotDeleted).toHaveBeenCalledWith({
      botId,
      deletedByUserId: ownerPrincipal.userId,
    });

    const secondBotId = "00000000-0000-4000-8000-000000000102";
    const secondProfile = AssistantProfile.createBot({
      id: secondBotId,
      scope: "org",
      ownerUserId: ownerPrincipal.userId,
      name: "임시봇",
      now: NOW,
    });
    profiles.set(secondBotId, secondProfile);
    record.mockRejectedValueOnce(new Error("audit unavailable"));

    await service.deleteBot(ownerPrincipal, secondBotId);

    expect(secondProfile.deletedAt).toEqual(NOW);
    expect(onBotDeleted).toHaveBeenCalledWith({
      botId: secondBotId,
      deletedByUserId: ownerPrincipal.userId,
    });
  });

  it("DrizzleAssistantRepository.findProfilesByIds는 includeDeleted 옵션에 따라 deleted_at 조건을 전환한다", async () => {
    const capturedWheres: string[] = [];
    const activeRow = {
      id: "00000000-0000-4000-8000-000000000201",
      scope: "org" as const,
      ownerUserId: ownerPrincipal.userId,
      name: "활성봇",
      description: "",
      avatarShape: "asterisk",
      avatarColor: "#7C5CE7",
      avatarStyle: "3d" as const,
      avatarUrl: null,
      avatarDominantColor: null,
      handle: "@active-bot",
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
    const deletedRow = {
      ...activeRow,
      id: "00000000-0000-4000-8000-000000000202",
      name: "이전봇",
      handle: "@legacy-bot",
      deletedAt: DELETED_AT,
    };

    const fakeDb = {
      select: () => ({
        from: () => ({
          where: async (clause: SQL) => {
            const sqlText = toSqlText(clause);
            capturedWheres.push(sqlText);
            return sqlText.includes("deleted_at") ? [activeRow] : [activeRow, deletedRow];
          },
        }),
      }),
    };
    const tx: TxManager = {
      inReadTx: (fn) => fn(),
      inWriteTx: (fn) => fn(),
      current: () => fakeDb as never,
    };

    const repo = new DrizzleAssistantRepository(tx);
    const activeOnly = await repo.findProfilesByIds([activeRow.id, deletedRow.id]);
    const withDeleted = await repo.findProfilesByIds([activeRow.id, deletedRow.id], {
      includeDeleted: true,
    });

    expect(activeOnly.map((p) => p.id)).toEqual([activeRow.id]);
    expect(withDeleted.map((p) => p.id)).toEqual([activeRow.id, deletedRow.id]);
    expect(capturedWheres[0]).toContain("deleted_at");
    expect(capturedWheres[1]).not.toContain("deleted_at");
  });

  it("DrizzleChatRoomRepository.listActiveMembers는 assistant_profiles를 LEFT JOIN해 소프트 삭제된 봇을 제외한다", async () => {
    const memberRow = {
      id: "00000000-0000-4000-8000-000000000301",
      roomId: "00000000-0000-4000-8000-000000000300",
      memberType: "user" as const,
      userId: ownerPrincipal.userId,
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

    let joined = false;
    let joinCond = "";
    let whereCond = "";
    const fakeDb = {
      select: () => ({
        from: () => ({
          leftJoin: (_table: unknown, onClause: SQL) => {
            joined = true;
            joinCond = toSqlText(onClause);
            return {
              where: (clause: SQL) => {
                whereCond = toSqlText(clause);
                return {
                  orderBy: async () => [{ member: memberRow }],
                };
              },
            };
          },
        }),
      }),
    };
    const tx: TxManager = {
      inReadTx: (fn) => fn(),
      inWriteTx: (fn) => fn(),
      current: () => fakeDb as never,
    };

    const repo = new DrizzleChatRoomRepository(tx);
    const result = await repo.listActiveMembers(memberRow.roomId);

    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe(memberRow.id);
    expect(joined).toBe(true);
    expect(joinCond).toContain("member_type");
    expect(joinCond).toContain("bot_id");
    expect(whereCond).toContain("deleted_at");
    expect(whereCond).toContain("is null");
    expect(whereCond).toContain("is not null");
  });

  it("DrizzleChatRoomRepository.markBotLeftGroupRooms는 그룹/채널의 삭제 봇 멤버에 left_at을 설정하고 활성 사용자 ID를 반환한다", async () => {
    const botId = "00000000-0000-4000-8000-000000000401";
    const roomA = "00000000-0000-4000-8000-000000000411";
    const roomB = "00000000-0000-4000-8000-000000000412";
    const userA = "00000000-0000-4000-8000-000000000421";
    const userB = "00000000-0000-4000-8000-000000000422";

    const updateSet = vi.fn();
    let selectCall = 0;
    const selectQueries: Array<{ sql: string; params: unknown[] }> = [];

    const fakeDb = {
      select: () => ({
        from: () => {
          selectCall += 1;
          if (selectCall === 1) {
            return {
              innerJoin: () => ({
                where: async (clause: SQL) => {
                  selectQueries.push(toSqlQuery(clause));
                  return [
                    { memberId: "m-bot-a", roomId: roomA },
                    { memberId: "m-bot-b", roomId: roomB },
                  ];
                },
              }),
            };
          }
          return {
            where: async (clause: SQL) => {
              selectQueries.push(toSqlQuery(clause));
              return [
                { roomId: roomA, userId: userA },
                { roomId: roomA, userId: userB },
                { roomId: roomB, userId: userB },
              ];
            },
          };
        },
      }),
      update: () => ({
        set: (payload: { leftAt: Date }) => {
          updateSet(payload);
          return {
            where: async () => undefined,
          };
        },
      }),
    };
    const tx: TxManager = {
      inReadTx: (fn) => fn(),
      inWriteTx: (fn) => fn(),
      current: () => fakeDb as never,
    };

    const repo = new DrizzleChatRoomRepository(tx);
    const affected = await repo.markBotLeftGroupRooms(botId, NOW);

    expect(selectQueries[0]?.sql).toContain('"chat_rooms"."kind" <> $1');
    expect(selectQueries[0]?.params).toEqual(["bot_dm", "bot", botId]);
    expect(selectQueries[0]?.sql).toContain('"chat_room_members"."left_at" is null');
    expect(updateSet).toHaveBeenCalledWith({ leftAt: NOW });
    expect(affected).toEqual([
      { roomId: roomA, memberUserIds: [userA, userB] },
      { roomId: roomB, memberUserIds: [userB] },
    ]);

    selectCall = 0;
    const emptyUpdate = vi.fn();
    const emptyDb = {
      select: () => ({
        from: () => ({
          innerJoin: () => ({
            where: async () => [],
          }),
        }),
      }),
      update: () => {
        emptyUpdate();
        return { set: () => ({ where: async () => undefined }) };
      },
    };
    const emptyRepo = new DrizzleChatRoomRepository({
      inReadTx: (fn) => fn(),
      inWriteTx: (fn) => fn(),
      current: () => emptyDb as never,
    });
    expect(await emptyRepo.markBotLeftGroupRooms(botId, NOW)).toEqual([]);
    expect(emptyUpdate).not.toHaveBeenCalled();
  });

  it("BotDeletedRoomCleanupHook은 bot_dm 삭제와 그룹/채널 퇴장 처리 후 각각의 room.updated 이벤트를 발행한다", async () => {
    const botId = "00000000-0000-4000-8000-000000000501";
    const dmRoomId = "00000000-0000-4000-8000-000000000511";
    const groupRoomId = "00000000-0000-4000-8000-000000000512";
    const userA = ownerPrincipal.userId;
    const userB = "00000000-0000-4000-8000-000000000002";

    const deleteBotDmRoomsByBotId = vi.fn(async () => [
      { roomId: dmRoomId, memberUserIds: [userA] },
    ]);
    const markBotLeftGroupRooms = vi.fn(async () => [
      { roomId: groupRoomId, memberUserIds: [userA, userB] },
    ]);
    const roomRepo = {
      deleteBotDmRoomsByBotId,
      markBotLeftGroupRooms,
    } as unknown as ChatRoomRepository;

    const broker = new InMemoryRealtimeBroker();
    const eventsA: unknown[] = [];
    const eventsB: unknown[] = [];
    broker.registerConnection({
      connectionId: "conn-a",
      userId: userA,
      sendJson: (payload) => eventsA.push(payload),
      close: () => undefined,
    });
    broker.registerConnection({
      connectionId: "conn-b",
      userId: userB,
      sendJson: (payload) => eventsB.push(payload),
      close: () => undefined,
    });

    const hook = new BotDeletedRoomCleanupHook(roomRepo, broker, passThroughTx, new FixedClock(NOW));
    await hook.onBotDeleted({ botId, deletedByUserId: userA });

    expect(deleteBotDmRoomsByBotId).toHaveBeenCalledWith(botId);
    expect(markBotLeftGroupRooms).toHaveBeenCalledWith(botId, NOW);
    expect(eventsA).toEqual([
      { type: "room.updated", roomId: dmRoomId, deleted: true },
      { type: "room.updated", roomId: groupRoomId },
    ]);
    expect(eventsB).toEqual([{ type: "room.updated", roomId: groupRoomId }]);
  });

  it("MessagingPresenter는 소프트 삭제·하드 삭제·누락 봇의 발신자·멤버·방 제목을 일관되게 표시한다", async () => {
    const activeBot = makeBotSummary({ id: "bot-active", name: "활성봇" });
    const softDeletedBot = makeBotSummary({
      id: "bot-soft",
      name: "이전봇",
      deletedAt: DELETED_AT.toISOString(),
    });
    const findBotsByIds = vi.fn(
      async (_ids: ReadonlyArray<string>, opts?: { includeDeleted?: boolean }) => {
        const map = new Map<string, BotSummary>([[activeBot.id, activeBot]]);
        if (opts?.includeDeleted) {
          map.set(softDeletedBot.id, softDeletedBot);
        }
        return map;
      },
    );

    const identity = {
      findUsersByIds: async () =>
        new Map<string, UserSummary>([[ownerPrincipal.userId, makeUserSummary(ownerPrincipal.userId, "김개발")]]),
    } as unknown as IdentityFacade;
    const assistant = { findBotsByIds } as unknown as AssistantFacade;

    const presenter = new MessagingPresenter(identity, assistant);
    const resolvedWithDeleted = await presenter.resolveActors({
      userIds: [ownerPrincipal.userId],
      botIds: [activeBot.id, softDeletedBot.id],
      includeDeletedBots: true,
    });
    expect(findBotsByIds).toHaveBeenLastCalledWith([activeBot.id, softDeletedBot.id], {
      includeDeleted: true,
    });

    await presenter.resolveActors({
      userIds: [],
      botIds: [activeBot.id],
    });
    expect(findBotsByIds).toHaveBeenLastCalledWith([activeBot.id]);

    const msgHardDeleted = ChatMessage.create({
      id: "msg-hard",
      roomId: "room-1",
      seq: 1,
      senderType: "bot",
      senderBotId: null,
      bodyText: "하드 삭제된 봇의 과거 메시지",
      now: NOW,
    });
    const msgSoftDeleted = ChatMessage.create({
      id: "msg-soft",
      roomId: "room-1",
      seq: 2,
      senderType: "bot",
      senderBotId: softDeletedBot.id,
      bodyText: "소프트 삭제된 봇의 과거 메시지",
      now: NOW,
    });
    const msgMissingBot = ChatMessage.create({
      id: "msg-missing",
      roomId: "room-1",
      seq: 3,
      senderType: "bot",
      senderBotId: "bot-gone",
      replyToMessageId: msgHardDeleted.id,
      bodyText: "ID만 남은 삭제 봇 메시지",
      now: NOW,
    });
    const msgActiveBot = ChatMessage.create({
      id: "msg-active",
      roomId: "room-1",
      seq: 4,
      senderType: "bot",
      senderBotId: activeBot.id,
      replyToMessageId: msgSoftDeleted.id,
      bodyText: "활성 봇 메시지",
      now: NOW,
    });

    const views = presenter.toMessageViews({
      messages: [msgHardDeleted, msgSoftDeleted, msgMissingBot, msgActiveBot],
      viewerUserId: ownerPrincipal.userId,
      users: resolvedWithDeleted.users,
      bots: resolvedWithDeleted.bots,
      attachmentsByMessageId: new Map(),
      reactionsByMessageId: new Map(),
      approvalsByMessageId: new Map(),
      replyTargetsById: new Map([
        [msgHardDeleted.id, msgHardDeleted],
        [msgSoftDeleted.id, msgSoftDeleted],
      ]),
    });

    expect(views[0]?.senderName).toBe("삭제된 에이전트");
    expect(views[1]?.senderName).toBe("이전봇 (삭제됨)");
    expect(views[2]?.senderName).toBe("삭제된 에이전트");
    expect(views[2]?.replyTo?.senderName).toBe("삭제된 에이전트");
    expect(views[3]?.senderName).toBe("활성봇");
    expect(views[3]?.replyTo?.senderName).toBe("이전봇 (삭제됨)");

    const memberViews = presenter.toMemberViews(
      [
        ChatRoomMember.createBot({ id: "m-soft", roomId: "room-1", botId: softDeletedBot.id, now: NOW }),
        ChatRoomMember.createBot({ id: "m-gone", roomId: "room-1", botId: "bot-gone", now: NOW }),
      ],
      resolvedWithDeleted.users,
      resolvedWithDeleted.bots,
    );
    expect(memberViews[0]?.displayName).toBe("이전봇 (삭제됨)");
    expect(memberViews[1]?.displayName).toBe("삭제된 에이전트");

    const orphanBotDm = ChatRoom.reconstitute({
      ...ChatRoom.createBotDm({
        id: "room-dm-gone",
        userId: ownerPrincipal.userId,
        botId: "bot-gone",
        botName: "",
        now: NOW,
      }),
      name: "",
    });
    const summary = presenter.toRoomSummaryView({
      room: orphanBotDm,
      membership: ChatRoomMember.createUser({
        id: "m-user",
        roomId: orphanBotDm.id,
        userId: ownerPrincipal.userId,
        role: "owner",
        now: NOW,
      }),
      activeMembers: [],
      viewerUserId: ownerPrincipal.userId,
      users: resolvedWithDeleted.users,
      bots: resolvedWithDeleted.bots,
    });
    expect(summary.title).toBe("삭제된 에이전트");
  });

  it("BookmarksService와 MessagesService.listMessages는 삭제된 봇 조회 및 발신자 표기를 일관되게 처리한다", async () => {
    const softDeletedBot = makeBotSummary({
      id: "bot-soft",
      name: "이전봇",
      deletedAt: DELETED_AT.toISOString(),
    });
    const findBotsByIds = vi.fn(
      async (_ids: ReadonlyArray<string>, opts?: { includeDeleted?: boolean }) =>
        opts?.includeDeleted
          ? new Map<string, BotSummary>([[softDeletedBot.id, softDeletedBot]])
          : new Map<string, BotSummary>(),
    );

    const groupRoom = ChatRoom.createGroup({
      id: "room-group",
      name: "공지",
      createdByUserId: ownerPrincipal.userId,
      now: NOW,
    });
    const hardDeletedMsg = ChatMessage.create({
      id: "msg-bm-hard",
      roomId: groupRoom.id,
      seq: 1,
      senderType: "bot",
      senderBotId: null,
      bodyText: "예전 공지 요약",
      now: NOW,
    });
    const softDeletedMsg = ChatMessage.create({
      id: "msg-bm-soft",
      roomId: groupRoom.id,
      seq: 2,
      senderType: "bot",
      senderBotId: softDeletedBot.id,
      bodyText: "지난 회의 메모",
      now: NOW,
    });

    const bookmarkRepo = {
      listByUser: async () => [
        {
          messageId: hardDeletedMsg.id,
          roomId: groupRoom.id,
          roomKind: "group" as const,
          roomName: "공지",
          primaryBotId: null,
          senderType: "bot" as const,
          senderUserId: null,
          senderBotId: null,
          bodyText: hardDeletedMsg.bodyText,
          savedAt: NOW,
        },
        {
          messageId: softDeletedMsg.id,
          roomId: groupRoom.id,
          roomKind: "group" as const,
          roomName: "공지",
          primaryBotId: null,
          senderType: "bot" as const,
          senderUserId: null,
          senderBotId: softDeletedBot.id,
          bodyText: softDeletedMsg.bodyText,
          savedAt: NOW,
        },
      ],
      upsert: async () => undefined,
      remove: async () => undefined,
    } as unknown as ChatMessageBookmarkRepository;

    const messageRepo = {
      findMessageById: async (id: string) =>
        id === hardDeletedMsg.id ? hardDeletedMsg : softDeletedMsg,
    } as unknown as ChatMessageRepository;
    const roomRepo = {
      findById: async () => groupRoom,
      findActiveUserMember: async () =>
        ChatRoomMember.createUser({
          id: "m-owner",
          roomId: groupRoom.id,
          userId: ownerPrincipal.userId,
          role: "owner",
          now: NOW,
        }),
    } as unknown as ChatRoomRepository;
    const identity = {
      findUsersByIds: async () => new Map<string, UserSummary>(),
    } as unknown as IdentityFacade;
    const assistant = { findBotsByIds } as unknown as AssistantFacade;

    const bookmarksService = new BookmarksService(
      bookmarkRepo,
      messageRepo,
      roomRepo,
      identity,
      assistant,
      passThroughTx,
      new FixedClock(NOW),
    );

    const listed = await bookmarksService.listBookmarks(ownerPrincipal);
    expect(findBotsByIds).toHaveBeenCalledWith([softDeletedBot.id], { includeDeleted: true });
    expect(listed.map((item) => item.senderName)).toEqual([
      "삭제된 에이전트",
      "이전봇 (삭제됨)",
    ]);

    const addedHard = await bookmarksService.addBookmark(ownerPrincipal, hardDeletedMsg.id);
    expect(addedHard.senderName).toBe("삭제된 에이전트");

    const addedSoft = await bookmarksService.addBookmark(ownerPrincipal, softDeletedMsg.id);
    expect(addedSoft.senderName).toBe("이전봇 (삭제됨)");

    const presenter = new MessagingPresenter(identity, assistant);
    const messagingQuery = {
      listRoomMessages: async () => ({
        messages: [hardDeletedMsg, softDeletedMsg],
        hasMoreBefore: false,
        attachmentsByMessageId: new Map(),
        reactionsByMessageId: new Map(),
        replyTargetsById: new Map(),
      }),
    } as unknown as MessagingQuery;

    const messagesService = new MessagesService(
      roomRepo,
      messageRepo,
      { listByRoom: async () => [] } as unknown as ChatApprovalRepository,
      messagingQuery,
      {} as StorageFacade,
      {} as RealtimeBrokerPort,
      {} as NotificationsFacade,
      {} as BotTurnOrchestrator,
      presenter,
      passThroughTx,
      new FixedClock(NOW),
    );

    const page = await messagesService.listMessages(ownerPrincipal, groupRoom.id, { limit: 20 });
    expect(page.items.map((item) => item.senderName)).toEqual([
      "삭제된 에이전트",
      "이전봇 (삭제됨)",
    ]);
  });
});
