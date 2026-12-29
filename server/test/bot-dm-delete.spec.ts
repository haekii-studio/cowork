import { describe, expect, it, vi } from "vitest";
import { FixedClock } from "../src/shared/domain/clock";
import { BusinessException } from "../src/shared/error/business-exception";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { BotLifecycleRegistry } from "../src/modules/assistant";
import type { AssistantQuery } from "../src/modules/assistant/application/assistant.query";
import { AssistantToolBuilder } from "../src/modules/assistant/application/chat/assistant-tool.builder";
import { AssistantService } from "../src/modules/assistant/application/chat/assistant.service";
import type { AssistantFacade, BotSummary } from "../src/modules/assistant";
import type { AgentRuntimePort } from "../src/modules/assistant/domain/agent-runtime.port";
import type { AssistantRepository } from "../src/modules/assistant/domain/assistant.repository";
import type { ExternalMcpClientPort } from "../src/modules/assistant/domain/external-mcp-client.port";
import { AssistantProfile } from "../src/modules/assistant/domain/profile/assistant-profile";
import type { LlmProviderRepository } from "../src/modules/assistant/domain/provider/llm-provider.repository";
import type { CatalogFacade } from "../src/modules/catalog";
import type { FeedFacade } from "../src/modules/feed";
import type { AuthPrincipal, IdentityFacade } from "../src/modules/identity";
import { MessagingErrorCode } from "../src/modules/messaging/application/messaging.error-code";
import type { MessagingQuery } from "../src/modules/messaging/application/messaging.query";
import { BotDeletedRoomCleanupHook } from "../src/modules/messaging/application/rooms/bot-deleted-room-cleanup.hook";
import { RoomsService } from "../src/modules/messaging/application/rooms/rooms.service";
import type { MessagingPresenter } from "../src/modules/messaging/application/runtime/messaging-presenter";
import type { ChatApprovalRepository } from "../src/modules/messaging/domain/approval/chat-approval.repository";
import type { ChatMessageRepository } from "../src/modules/messaging/domain/message/chat-message.repository";
import { ChatRoom } from "../src/modules/messaging/domain/room/chat-room";
import { ChatRoomMember } from "../src/modules/messaging/domain/room/chat-room-member";
import type { ChatRoomRepository } from "../src/modules/messaging/domain/room/chat-room.repository";
import { InMemoryRealtimeBroker } from "../src/modules/messaging/infrastructure/in-memory-realtime.broker";
import type { OntologyFacade } from "../src/modules/ontology";

const NOW = new Date("2026-12-29T06:00:00.000Z");

const tx: TxManager = {
  inReadTx: (fn) => fn(),
  inWriteTx: (fn) => fn(),
  current: () => ({}) as never,
};

const ownerPrincipal: AuthPrincipal = {
  userId: "00000000-0000-4000-8000-000000000001",
  email: "owner@example.org",
  displayName: "소유자",
  role: "owner",
  authType: "session",
  scopes: [],
  allowedProjectIds: null,
};

function makeBotSummary(id: string, name: string): BotSummary {
  return {
    id,
    scope: "org",
    ownerUserId: ownerPrincipal.userId,
    name,
    description: "테스트 봇",
    avatarShape: "cat",
    avatarColor: "emerald",
    avatarUrl: null,
    handle: `@${name}`,
    engine: "builtin",
    acpEndpoint: "",
    thinkingLevel: "보통",
    invokeScope: "전체",
    coreConnections: { knowledge: true, feed: false, memory: true },
    disabledEquipmentKeys: [],
    isDefault: false,
  };
}

describe("에이전트 삭제 연동 및 bot_dm 완전 삭제", () => {
  it("에이전트 삭제 시 BotLifecycleRegistry 훅이 모든 멤버의 1:1 bot_dm 방을 영구 삭제하고 deleted 이벤트를 발행한다", async () => {
    const botId = "00000000-0000-4000-8000-000000000101";
    const dmRoomId = "00000000-0000-4000-8000-000000000201";
    const memberA = ownerPrincipal.userId;
    const memberB = "00000000-0000-4000-8000-000000000002";

    const profile = AssistantProfile.createBot({
      id: botId,
      scope: "org",
      ownerUserId: ownerPrincipal.userId,
      name: "안녕봇",
      description: "임시 테스트 봇",
      now: NOW,
    });
    const profiles = new Map<string, AssistantProfile>([[botId, profile]]);

    const deleteBotDmRoomsByBotId = vi.fn(async () => [
      { roomId: dmRoomId, memberUserIds: [memberA, memberB] },
    ]);
    const roomRepo = {
      deleteBotDmRoomsByBotId,
    } as unknown as ChatRoomRepository;

    const broker = new InMemoryRealtimeBroker();
    const eventsA: unknown[] = [];
    const eventsB: unknown[] = [];
    broker.registerConnection({
      connectionId: "conn-a",
      userId: memberA,
      sendJson: (payload) => eventsA.push(payload),
      close: () => undefined,
    });
    broker.registerConnection({
      connectionId: "conn-b",
      userId: memberB,
      sendJson: (payload) => eventsB.push(payload),
      close: () => undefined,
    });

    const registry = new BotLifecycleRegistry();
    const cleanupHook = new BotDeletedRoomCleanupHook(roomRepo, broker, tx);
    registry.register(cleanupHook);

    const repo = {
      findProfileById: async (id: string) => {
        const p = profiles.get(id);
        return p && p.deletedAt === null ? p : null;
      },
      saveProfile: async (p: AssistantProfile) => {
        profiles.set(p.id, p);
      },
    } as unknown as AssistantRepository;

    const clock = new FixedClock(NOW);
    const assistantService = new AssistantService(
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
        tx,
        clock,
      ),
      {} as OntologyFacade,
      {} as CatalogFacade,
      {} as FeedFacade,
      tx,
      clock,
      undefined,
      undefined,
      registry,
    );

    await assistantService.deleteBot(ownerPrincipal, botId);

    expect(profile.deletedAt).not.toBeNull();
    expect(deleteBotDmRoomsByBotId).toHaveBeenCalledWith(botId);
    expect(eventsA).toEqual([{ type: "room.updated", roomId: dmRoomId, deleted: true }]);
    expect(eventsB).toEqual([{ type: "room.updated", roomId: dmRoomId, deleted: true }]);
  });

  it("RoomsService.deleteRoom은 bot_dm만 완전 삭제하고 group/dm은 차단하며 고아 bot_dm은 목록/상세에서 숨긴다", async () => {
    const aliveBotId = "00000000-0000-4000-8000-000000000301";
    const deletedBotId = "00000000-0000-4000-8000-000000000302";

    const generalRoom = ChatRoom.createDefaultChannel({
      id: "room-general",
      createdByUserId: ownerPrincipal.userId,
      now: NOW,
    });
    const aliveBotRoom = ChatRoom.createBotDm({
      id: "room-alive-bot",
      userId: ownerPrincipal.userId,
      botId: aliveBotId,
      botName: "활성봇",
      now: NOW,
    });
    const orphanBotRoom = ChatRoom.createBotDm({
      id: "room-orphan-bot",
      userId: ownerPrincipal.userId,
      botId: deletedBotId,
      botName: "안녕봇",
      now: NOW,
    });
    const dmRoom = ChatRoom.createDm({
      id: "room-human-dm",
      userAId: ownerPrincipal.userId,
      userBId: "00000000-0000-4000-8000-000000000099",
      createdByUserId: ownerPrincipal.userId,
      now: NOW,
    });

    const rooms = new Map<string, ChatRoom>([
      [generalRoom.id, generalRoom],
      [aliveBotRoom.id, aliveBotRoom],
      [orphanBotRoom.id, orphanBotRoom],
      [dmRoom.id, dmRoom],
    ]);
    const members = new Map<string, ChatRoomMember>();
    const addUser = (roomId: string, userId: string) => {
      const m = ChatRoomMember.createUser({
        id: `${roomId}-${userId}`,
        roomId,
        userId,
        role: "owner",
        now: NOW,
      });
      members.set(m.id, m);
      return m;
    };
    const addBot = (roomId: string, botId: string) => {
      const m = ChatRoomMember.createBot({
        id: `${roomId}-${botId}`,
        roomId,
        botId,
        now: NOW,
      });
      members.set(m.id, m);
      return m;
    };

    const mGeneral = addUser(generalRoom.id, ownerPrincipal.userId);
    const mAliveUser = addUser(aliveBotRoom.id, ownerPrincipal.userId);
    const mAliveBot = addBot(aliveBotRoom.id, aliveBotId);
    const mOrphanUser = addUser(orphanBotRoom.id, ownerPrincipal.userId);
    const mOrphanBot = addBot(orphanBotRoom.id, deletedBotId);
    addUser(dmRoom.id, ownerPrincipal.userId);

    const roomRepo = {
      findById: async (id: string) => rooms.get(id) ?? null,
      findByDirectKey: async (key: string) =>
        Array.from(rooms.values()).find((r) => r.directKey === key) ?? null,
      findActiveUserMember: async (roomId: string, userId: string) =>
        Array.from(members.values()).find(
          (m) =>
            m.roomId === roomId && m.memberType === "user" && m.userId === userId && m.isActive(),
        ) ?? null,
      listActiveMembers: async (roomId: string) =>
        Array.from(members.values()).filter((m) => m.roomId === roomId && m.isActive()),
      listActiveUserIdsInRoom: async (roomId: string) =>
        Array.from(members.values())
          .filter((m) => m.roomId === roomId && m.memberType === "user" && m.isActive() && m.userId)
          .map((m) => m.userId!),
      deleteRoom: async (roomId: string) => {
        rooms.delete(roomId);
      },
      deleteBotDmRoomsByBotId: async () => [],
    } as unknown as ChatRoomRepository;

    const query = {
      listRoomsForUser: async () => [
        { room: generalRoom, membership: mGeneral, activeMembers: [mGeneral] },
        { room: aliveBotRoom, membership: mAliveUser, activeMembers: [mAliveUser, mAliveBot] },
        { room: orphanBotRoom, membership: mOrphanUser, activeMembers: [mOrphanUser, mOrphanBot] },
      ],
      countActiveSchedulesByRoom: async () => 0,
    } as unknown as MessagingQuery;

    const aliveBotSummary = makeBotSummary(aliveBotId, "활성봇");
    const presenter = {
      resolveActors: async () => ({
        users: new Map(),
        bots: new Map([[aliveBotId, aliveBotSummary]]),
      }),
      toRoomSummaryView: ({ room }: { room: ChatRoom }) => ({ id: room.id, title: room.name }),
      toMemberViews: () => [],
      toApprovalView: () => ({}),
    } as unknown as MessagingPresenter;

    const broker = new InMemoryRealtimeBroker();
    const events: unknown[] = [];
    broker.registerConnection({
      connectionId: "c1",
      userId: ownerPrincipal.userId,
      sendJson: (payload) => events.push(payload),
      close: () => undefined,
    });

    const service = new RoomsService(
      roomRepo,
      {} as ChatMessageRepository,
      { listByRoom: async () => [] } as unknown as ChatApprovalRepository,
      query,
      {} as IdentityFacade,
      {} as AssistantFacade,
      broker,
      presenter,
      tx,
      new FixedClock(NOW),
    );

    const visibleRooms = await service.listRooms(ownerPrincipal);
    expect(visibleRooms.map((r) => r.id)).toEqual([generalRoom.id, aliveBotRoom.id]);

    await expect(service.getRoomDetail(ownerPrincipal, orphanBotRoom.id)).rejects.toMatchObject({
      errorCode: MessagingErrorCode.ROOM_NOT_FOUND,
    });

    await expect(service.deleteRoom(ownerPrincipal, generalRoom.id)).rejects.toBeInstanceOf(
      BusinessException,
    );
    await expect(service.deleteRoom(ownerPrincipal, generalRoom.id)).rejects.toMatchObject({
      errorCode: MessagingErrorCode.ROOM_FORBIDDEN,
    });
    await expect(service.deleteRoom(ownerPrincipal, dmRoom.id)).rejects.toMatchObject({
      errorCode: MessagingErrorCode.ROOM_FORBIDDEN,
    });

    await service.deleteRoom(ownerPrincipal, aliveBotRoom.id);
    expect(rooms.has(aliveBotRoom.id)).toBe(false);
    expect(events).toEqual([{ type: "room.updated", roomId: aliveBotRoom.id, deleted: true }]);
  });
});
