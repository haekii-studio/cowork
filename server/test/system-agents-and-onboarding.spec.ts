import { describe, expect, it, vi } from "vitest";
import { DomainRuleViolation } from "../src/shared/domain/domain-rule-violation";
import { FixedClock } from "../src/shared/domain/clock";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import type { AssistantQuery } from "../src/modules/assistant/application/assistant.query";
import { AssistantToolBuilder } from "../src/modules/assistant/application/chat/assistant-tool.builder";
import { AssistantService } from "../src/modules/assistant/application/chat/assistant.service";
import type { AssistantFacade, BotSummary } from "../src/modules/assistant";
import type { AgentRuntimePort } from "../src/modules/assistant/domain/agent-runtime.port";
import type { AssistantRepository } from "../src/modules/assistant/domain/assistant.repository";
import type { ExternalMcpClientPort } from "../src/modules/assistant/domain/external-mcp-client.port";
import { ContextBudgetPolicy } from "../src/modules/assistant/domain/context-budget.policy";
import { AssistantProfile } from "../src/modules/assistant/domain/profile/assistant-profile";
import { SystemAgentsPolicy } from "../src/modules/assistant/domain/profile/system-agents.policy";
import type { LlmProviderRepository } from "../src/modules/assistant/domain/provider/llm-provider.repository";
import type { CatalogFacade } from "../src/modules/catalog";
import type { FeedFacade } from "../src/modules/feed";
import {
  UserOnboardingRegistry,
  type AuthPrincipal,
  type IdentityFacade,
  type UserOnboardingEvent,
} from "../src/modules/identity";
import { OnboardingDmHook } from "../src/modules/messaging/application/onboarding/onboarding-dm.hook";
import { BotTurnOrchestrator } from "../src/modules/messaging/application/runtime/bot-turn.orchestrator";
import type { MessagingPresenter } from "../src/modules/messaging/application/runtime/messaging-presenter";
import { ProactiveBotDmDispatcher } from "../src/modules/messaging/application/runtime/proactive-bot-dm.dispatcher";
import type { ChatApprovalRepository } from "../src/modules/messaging/domain/approval/chat-approval.repository";
import type { ChatMessage } from "../src/modules/messaging/domain/message/chat-message";
import type { ChatMessageRepository } from "../src/modules/messaging/domain/message/chat-message.repository";
import { OnboardingMessagePolicy } from "../src/modules/messaging/domain/onboarding/onboarding-message.policy";
import type { ChatRoom } from "../src/modules/messaging/domain/room/chat-room";
import type { ChatRoomMember } from "../src/modules/messaging/domain/room/chat-room-member";
import type { ChatRoomRepository } from "../src/modules/messaging/domain/room/chat-room.repository";
import { BotSchedule } from "../src/modules/messaging/domain/schedule/bot-schedule";
import type { BotScheduleRepository } from "../src/modules/messaging/domain/schedule/bot-schedule.repository";
import { WeeklyKnowledgeAuditPolicy } from "../src/modules/messaging/domain/schedule/weekly-knowledge-audit.policy";
import { BotScheduleRunner } from "../src/modules/messaging/infrastructure/bot-schedule.runner";
import { InMemoryRealtimeBroker } from "../src/modules/messaging/infrastructure/in-memory-realtime.broker";
import type { NotificationsFacade } from "../src/modules/notifications";
import type { OntologyFacade } from "../src/modules/ontology";

const NOW = new Date("2026-12-29T04:00:00.000Z");

const tx: TxManager = {
  inReadTx: (fn) => fn(),
  inWriteTx: (fn) => fn(),
  current: () => ({}) as never,
};

function createMessagingMemoryStore() {
  const rooms = new Map<string, ChatRoom>();
  const members = new Map<string, ChatRoomMember>();
  const messages = new Map<string, ChatMessage>();
  const schedules = new Map<string, BotSchedule>();
  const seqByRoom = new Map<string, number>();

  const roomRepo: ChatRoomRepository = {
    findById: async (id) => rooms.get(id) ?? null,
    findByDirectKey: async (key) =>
      Array.from(rooms.values()).find((r) => r.directKey === key && r.archivedAt === null) ?? null,
    saveRoom: async (room) => {
      rooms.set(room.id, room);
    },
    deleteRoom: async (roomId) => {
      rooms.delete(roomId);
      for (const [id, m] of members) if (m.roomId === roomId) members.delete(id);
      for (const [id, msg] of messages) if (msg.roomId === roomId) messages.delete(id);
      for (const [id, s] of schedules) if (s.roomId === roomId) schedules.delete(id);
    },
    deleteBotDmRoomsByBotId: async (botId) => {
      const removed: Array<{ roomId: string; memberUserIds: string[] }> = [];
      for (const [roomId, room] of rooms) {
        if (room.kind !== "bot_dm") continue;
        const hasBotMember = Array.from(members.values()).some(
          (m) => m.roomId === roomId && m.memberType === "bot" && m.botId === botId,
        );
        if (room.primaryBotId !== botId && !hasBotMember) continue;
        const userIds = Array.from(members.values())
          .filter((m) => m.roomId === roomId && m.memberType === "user" && m.isActive() && m.userId)
          .map((m) => m.userId!);
        rooms.delete(roomId);
        for (const [id, m] of members) if (m.roomId === roomId) members.delete(id);
        for (const [id, msg] of messages) if (msg.roomId === roomId) messages.delete(id);
        for (const [id, s] of schedules) if (s.roomId === roomId) schedules.delete(id);
        removed.push({ roomId, memberUserIds: userIds });
      }
      return removed;
    },
    allocateNextSeq: async (roomId) => {
      const next = (seqByRoom.get(roomId) ?? 0) + 1;
      seqByRoom.set(roomId, next);
      return next;
    },
    listActiveMembers: async (roomId) =>
      Array.from(members.values()).filter((m) => m.roomId === roomId && m.isActive()),
    findActiveUserMember: async (roomId, userId) =>
      Array.from(members.values()).find(
        (m) =>
          m.roomId === roomId && m.memberType === "user" && m.userId === userId && m.isActive(),
      ) ?? null,
    findActiveBotMember: async (roomId, botId) =>
      Array.from(members.values()).find(
        (m) => m.roomId === roomId && m.memberType === "bot" && m.botId === botId && m.isActive(),
      ) ?? null,
    findMemberById: async (id) => members.get(id) ?? null,
    listActiveUserIdsInRoom: async (roomId) =>
      Array.from(members.values())
        .filter((m) => m.roomId === roomId && m.memberType === "user" && m.isActive() && m.userId)
        .map((m) => m.userId!),
    saveMember: async (m) => {
      members.set(m.id, m);
    },
    saveMembers: async (list) => {
      for (const m of list) members.set(m.id, m);
    },
  };

  const messageRepo: ChatMessageRepository = {
    findMessageById: async (id) => messages.get(id) ?? null,
    findMessageByClientId: async (roomId, clientMsgId) =>
      Array.from(messages.values()).find(
        (m) => m.roomId === roomId && m.clientMsgId === clientMsgId,
      ) ?? null,
    listRecentForBotContext: async ({ roomId, afterSeq, limit }) =>
      Array.from(messages.values())
        .filter((m) => m.roomId === roomId && m.seq > afterSeq && m.deletedAt === null)
        .sort((a, b) => a.seq - b.seq)
        .slice(-limit),
    saveMessage: async (msg) => {
      messages.set(msg.id, msg);
    },
    findAttachmentById: async () => null,
    findAttachmentsByIds: async () => [],
    listAttachmentsByMessageId: async () => [],
    saveAttachment: async () => undefined,
    bindAttachmentsToMessage: async () => undefined,
    toggleReaction: async () => false,
    listReactionsForMessage: async () => [],
    saveBotRun: async () => undefined,
  };

  const scheduleRepo: BotScheduleRepository = {
    findById: async (id) => schedules.get(id) ?? null,
    listByRoom: async (roomId) =>
      Array.from(schedules.values()).filter((s) => s.roomId === roomId && s.deletedAt === null),
    claimDueSchedules: async () => [],
    save: async (s) => {
      schedules.set(s.id, s);
    },
  };

  return { rooms, members, messages, schedules, roomRepo, messageRepo, scheduleRepo };
}

function makeSystemBots(ownerUserId: string): {
  systemHelper: BotSummary;
  builderHelper: BotSummary;
} {
  return {
    systemHelper: {
      id: SystemAgentsPolicy.IDS.systemHelper,
      scope: "org",
      ownerUserId,
      name: SystemAgentsPolicy.NAMES.systemHelper,
      description: "시스템 도우미",
      avatarShape: "cat",
      avatarColor: "emerald",
      avatarUrl: null,
      handle: SystemAgentsPolicy.HANDLES.systemHelper,
      engine: "builtin",
      acpEndpoint: "",
      thinkingLevel: "보통",
      invokeScope: "전체",
      coreConnections: { knowledge: true, feed: true, memory: true },
      disabledEquipmentKeys: [],
      isDefault: true,
      isSystemAgent: true,
    },
    builderHelper: {
      id: SystemAgentsPolicy.IDS.builderHelper,
      scope: "org",
      ownerUserId,
      name: SystemAgentsPolicy.NAMES.builderHelper,
      description: "빌더 도우미",
      avatarShape: "asterisk",
      avatarColor: "#4F46E5",
      avatarUrl: null,
      handle: SystemAgentsPolicy.HANDLES.builderHelper,
      engine: "builtin",
      acpEndpoint: "",
      thinkingLevel: "보통",
      invokeScope: "전체",
      coreConnections: { knowledge: true, feed: false, memory: true },
      disabledEquipmentKeys: [],
      isDefault: true,
      isSystemAgent: true,
    },
  };
}

describe("ADR-0016 Phase 2: 기본 에이전트 2종 · 온보딩 DM · 빌더 위임 · 주간 점검 정책", () => {
  it("기본 에이전트 2종은 중복 없이 멱등 보장되며 일반 삭제가 차단된다", async () => {
    const ownerPrincipal: AuthPrincipal = {
      userId: "00000000-0000-4000-8000-000000000001",
      email: "owner@example.org",
      displayName: "소유자",
      role: "owner",
      authType: "session",
      scopes: [],
      allowedProjectIds: null,
    };

    const profiles = new Map<string, AssistantProfile>();
    const repo = {
      findProfileById: async (id: string) => {
        const p = profiles.get(id);
        return p && p.deletedAt === null ? p : null;
      },
      listAccessibleProfiles: async (uid: string) =>
        Array.from(profiles.values()).filter((p) => p.canBeReadBy(uid)),
      listOrgProfiles: async () =>
        Array.from(profiles.values()).filter((p) => p.scope === "org" && p.deletedAt === null),
      saveProfile: async (p: AssistantProfile) => {
        profiles.set(p.id, p);
      },
      ensureSystemProfileIfMissing: async (p: AssistantProfile) => {
        const existing = profiles.get(p.id);
        if (existing && existing.deletedAt === null) {
          return { profile: existing, created: false };
        }
        profiles.set(p.id, p);
        return { profile: p, created: true };
      },
      listEquipments: async () => [],
      listEquipmentsByProfileIds: async () => new Map(),
      countMemoriesByProfiles: async () => new Map(),
      countPendingApprovals: async () => 0,
    } as unknown as AssistantRepository;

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
        tx,
        clock,
      ),
      {} as OntologyFacade,
      {} as CatalogFacade,
      {} as FeedFacade,
      tx,
      clock,
      {
        listAdminUserIds: async () => [ownerPrincipal.userId],
        listActiveUsers: async () => [],
      } as unknown as IdentityFacade,
    );

    const first = await service.ensureSystemAgents();
    const second = await service.ensureSystemAgents();
    expect(first?.systemHelper.name).toBe("시스템 도우미");
    expect(first?.builderHelper.name).toBe("빌더 도우미");
    expect(second?.systemHelper.id).toBe(first?.systemHelper.id);
    expect(second?.builderHelper.id).toBe(first?.builderHelper.id);
    expect(profiles.size).toBe(2);

    const bots = await service.listBots(ownerPrincipal);
    expect(bots).toHaveLength(2);
    expect(bots.every((b) => b.canDelete === false)).toBe(true);

    await expect(
      service.deleteBot(ownerPrincipal, SystemAgentsPolicy.IDS.systemHelper),
    ).rejects.toThrow(DomainRuleViolation);
    await expect(
      service.deleteBot(ownerPrincipal, SystemAgentsPolicy.IDS.builderHelper),
    ).rejects.toThrow(DomainRuleViolation);
  });

  it("빌더 도우미 기본 지침은 폐지된 스냅샷 publish 대신 ADR-0021 Git 호스팅 동기화를 안내한다", () => {
    expect(SystemAgentsPolicy.BUILDER_HELPER_INSTRUCTIONS).toContain("/builder/sources");
    expect(SystemAgentsPolicy.BUILDER_HELPER_INSTRUCTIONS).toContain(".cowork-plugin/");
    expect(SystemAgentsPolicy.BUILDER_HELPER_INSTRUCTIONS).not.toContain("스냅샷을 publish");
    expect(SystemAgentsPolicy.BUILDER_HELPER_INSTRUCTIONS).not.toContain("업로드(publish)");
  });

  it("소유자와 일반 멤버 첫 진입 시 시스템 도우미 온보딩 DM을 1회만 멱등 발송하고 소유자에게 주간 점검 스케줄을 등록한다", async () => {
    const store = createMessagingMemoryStore();
    const ownerId = "00000000-0000-4000-8000-000000000011";
    const memberId = "00000000-0000-4000-8000-000000000022";
    const systemBots = makeSystemBots(ownerId);

    const assistant = {
      ensureSystemAgents: vi.fn(async () => systemBots),
      findBotsByIds: async () =>
        new Map([
          [systemBots.systemHelper.id, systemBots.systemHelper],
          [systemBots.builderHelper.id, systemBots.builderHelper],
        ]),
    } as unknown as AssistantFacade;

    const identity = {
      findUsersByIds: async () => new Map(),
    } as unknown as IdentityFacade;

    const presenter = {
      resolveActors: async () => ({
        users: new Map(),
        bots: new Map([
          [systemBots.systemHelper.id, systemBots.systemHelper],
          [systemBots.builderHelper.id, systemBots.builderHelper],
        ]),
      }),
      toMessageViews: ({ messages }: { messages: ReadonlyArray<ChatMessage> }) =>
        messages.map((m) => ({ id: m.id, bodyText: m.bodyText })),
    } as unknown as MessagingPresenter;

    const dispatcher = new ProactiveBotDmDispatcher(
      store.roomRepo,
      store.messageRepo,
      new InMemoryRealtimeBroker(),
      presenter,
      tx,
      new FixedClock(NOW),
    );
    const hook = new OnboardingDmHook(
      assistant,
      dispatcher,
      store.scheduleRepo,
      tx,
      new FixedClock(NOW),
    );
    const registry = new UserOnboardingRegistry();
    registry.register(hook);

    const ownerEvent: UserOnboardingEvent = {
      userId: ownerId,
      email: "owner@example.org",
      displayName: "대표",
      role: "owner",
      roleNames: ["소유자"],
      permissions: ["settings.manage", "knowledge.write", "agents.manage", "apps.approve"],
      trigger: "initial_setup",
    };

    await registry.notify(ownerEvent);
    await registry.notify({ ...ownerEvent, trigger: "login" });

    const ownerRoom = Array.from(store.rooms.values()).find(
      (r) => r.primaryBotId === systemBots.systemHelper.id && r.createdByUserId === ownerId,
    );
    expect(ownerRoom).toBeDefined();
    const ownerMsgs = Array.from(store.messages.values()).filter((m) => m.roomId === ownerRoom!.id);
    expect(ownerMsgs).toHaveLength(1);
    expect(ownerMsgs[0]!.messageKind).toBe("proactive");
    expect(ownerMsgs[0]!.clientMsgId).toBe(OnboardingMessagePolicy.onboardingClientMsgId(ownerId));
    expect(ownerMsgs[0]!.bodyText).toContain("Git 호스팅 주소");
    expect(ownerMsgs[0]!.bodyText).toContain("지식베이스");
    expect(ownerMsgs[0]!.bodyText).toContain("@시스템 도우미");
    expect(ownerMsgs[0]!.bodyText).toContain("빌더 도우미");

    // 소유자에게 주간 지식베이스 점검 기본 스케줄이 1개만 멱등 등록되어야 한다.
    const ownerSchedules = Array.from(store.schedules.values()).filter(
      (s) => s.roomId === ownerRoom!.id,
    );
    expect(ownerSchedules).toHaveLength(1);
    expect(WeeklyKnowledgeAuditPolicy.isWeeklyAuditSchedule(ownerSchedules[0]!)).toBe(true);

    // 일반 멤버 초대 수락 및 재로그인 시 1회만 발송되며, 주간 점검 스케줄은 생성되지 않는다.
    const memberEvent: UserOnboardingEvent = {
      userId: memberId,
      email: "member@example.org",
      displayName: "신규멤버",
      role: "member",
      roleNames: ["멤버"],
      permissions: ["agents.use", "apps.use", "knowledge.read", "knowledge.propose"],
      trigger: "invitation_accepted",
    };
    await registry.notify(memberEvent);
    await registry.notify({ ...memberEvent, trigger: "login" });

    const memberRoom = Array.from(store.rooms.values()).find(
      (r) => r.primaryBotId === systemBots.systemHelper.id && r.createdByUserId === memberId,
    );
    expect(memberRoom).toBeDefined();
    const memberMsgs = Array.from(store.messages.values()).filter(
      (m) => m.roomId === memberRoom!.id,
    );
    expect(memberMsgs).toHaveLength(1);
    expect(memberMsgs[0]!.bodyText).toContain("환영해요");
    expect(memberMsgs[0]!.bodyText).toContain("지식베이스 변경 제안");
    expect(memberMsgs[0]!.bodyText).not.toContain("온톨로지");
    expect(
      Array.from(store.schedules.values()).filter((s) => s.roomId === memberRoom!.id),
    ).toHaveLength(0);

    // 빌더 도우미 DM은 선제 생성되지 않아 소음이 없어야 한다.
    expect(
      Array.from(store.rooms.values()).filter((r) => r.primaryBotId === systemBots.builderHelper.id),
    ).toHaveLength(0);

    void identity;
  });

  it("시스템 도우미가 handoff_to_builder_agent를 호출하면 빌더 도우미 DM에 첫 인사와 온보딩 프롬프트를 게시하고 링크를 반환한다", async () => {
    const store = createMessagingMemoryStore();
    const userId = "00000000-0000-4000-8000-000000000033";
    const systemBots = makeSystemBots(userId);

    const broker = new InMemoryRealtimeBroker();
    const events: unknown[] = [];
    broker.registerConnection({
      connectionId: "c1",
      userId,
      sendJson: (payload) => events.push(payload),
      close: () => undefined,
    });

    const presenter = {
      resolveActors: async () => ({
        users: new Map(),
        bots: new Map([
          [systemBots.systemHelper.id, systemBots.systemHelper],
          [systemBots.builderHelper.id, systemBots.builderHelper],
        ]),
      }),
      toMessageViews: ({ messages }: { messages: ReadonlyArray<ChatMessage> }) =>
        messages.map((m) => ({ id: m.id, bodyText: m.bodyText })),
    } as unknown as MessagingPresenter;

    const dispatcher = new ProactiveBotDmDispatcher(
      store.roomRepo,
      store.messageRepo,
      broker,
      presenter,
      tx,
      new FixedClock(NOW),
    );

    const sysRoomId = await dispatcher.ensureBotDmRoom({
      userId,
      bot: systemBots.systemHelper,
    });

    let returnedLink = "";
    const assistant = {
      ensureSystemAgents: async () => systemBots,
      findReadableBot: async (id: string) =>
        id === systemBots.systemHelper.id
          ? systemBots.systemHelper
          : id === systemBots.builderHelper.id
            ? systemBots.builderHelper
            : null,
      runBotTurn: async (input: {
        extraTools?: ReadonlyArray<{
          name: string;
          execute: (args: Record<string, unknown>) => Promise<unknown>;
        }>;
      }) => {
        const handoffTool = input.extraTools?.find((t) => t.name === "handoff_to_builder_agent");
        expect(handoffTool).toBeDefined();
        const res = (await handoffTool!.execute({
          contextSummary: "Antigravity로 사내 플러그인을 연결하고 싶습니다.",
          preferredTool: "Antigravity",
        })) as { handedOff: boolean; dmLink: string; roomId: string };
        expect(res.handedOff).toBe(true);
        returnedLink = res.dmLink;
        return {
          text: `빌더 도우미가 먼저 안내 메시지를 보냈어요: ${res.dmLink}`,
          toolCalls: [],
          modelUsed: "openai/gpt-4o-mini",
          inputTokens: 10,
          outputTokens: 10,
          estimatedCostUsd: 0,
        };
      },
    } as unknown as AssistantFacade;

    const orchestrator = new BotTurnOrchestrator(
      store.roomRepo,
      store.messageRepo,
      {} as ChatApprovalRepository,
      store.scheduleRepo,
      assistant,
      { send: async () => undefined } as unknown as NotificationsFacade,
      broker,
      presenter,
      tx,
      new FixedClock(NOW),
      undefined,
      undefined,
      dispatcher,
    );

    orchestrator.triggerReplyInBackground({
      roomId: sysRoomId,
      botId: systemBots.systemHelper.id,
      actor: {
        id: userId,
        email: "builder@example.org",
        displayName: "빌더",
        role: "member",
      },
      triggerType: "dm",
      triggerMessageId: "trigger-1",
    });

    await new Promise((resolve) => setTimeout(resolve, 40));

    expect(returnedLink).toMatch(/^\/messages\/[0-9a-f-]{36}$/);
    const builderRoomId = returnedLink.replace("/messages/", "");
    const builderMsgs = Array.from(store.messages.values()).filter(
      (m) => m.roomId === builderRoomId,
    );
    expect(builderMsgs).toHaveLength(1);
    expect(builderMsgs[0]!.senderBotId).toBe(systemBots.builderHelper.id);
    expect(builderMsgs[0]!.messageKind).toBe("proactive");
    expect(builderMsgs[0]!.bodyText).toContain("빌더 도우미");
    expect(builderMsgs[0]!.bodyText).toContain("/builder/docs/local-agents");
    expect(builderMsgs[0]!.bodyText).toContain(".mcp.json");
    expect(builderMsgs[0]!.bodyText).toContain("Antigravity");

    // 시스템 도우미 외의 에이전트에는 handoff_to_builder_agent 도구가 노출되지 않는다.
    let builderSawHandoff = false;
    const checkBuilderOrchestrator = new BotTurnOrchestrator(
      store.roomRepo,
      store.messageRepo,
      {} as ChatApprovalRepository,
      store.scheduleRepo,
      {
        ...assistant,
        runBotTurn: async (input: { extraTools?: ReadonlyArray<{ name: string }> }) => {
          builderSawHandoff = Boolean(
            input.extraTools?.some((t) => t.name === "handoff_to_builder_agent"),
          );
          return {
            text: "ok",
            toolCalls: [],
            modelUsed: "openai/gpt-4o-mini",
            inputTokens: 1,
            outputTokens: 1,
            estimatedCostUsd: 0,
          };
        },
      } as unknown as AssistantFacade,
      { send: async () => undefined } as unknown as NotificationsFacade,
      broker,
      presenter,
      tx,
      new FixedClock(NOW),
      undefined,
      undefined,
      dispatcher,
    );
    checkBuilderOrchestrator.triggerReplyInBackground({
      roomId: builderRoomId,
      botId: systemBots.builderHelper.id,
      actor: {
        id: userId,
        email: "builder@example.org",
        displayName: "빌더",
        role: "member",
      },
      triggerType: "dm",
      triggerMessageId: "trigger-2",
    });
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(builderSawHandoff).toBe(false);
  });

  it("핵심(pinned) 요약 지도가 시스템 컨텍스트에 주입되고 knowledge.write 직접 지시만 즉시 반영된다", async () => {
    const withPinned = ContextBudgetPolicy.buildInstructions({
      assistantName: "시스템 도우미",
      userDisplayName: "대표",
      userRole: "owner",
      customInstructions: "",
      pinnedKnowledgeMarkdown: "- product.cowork: Cowork (제품) → hosting: infra.domain.app",
      equippedSkills: [],
      equippedMcpSummaries: [],
      memories: [],
      relevantOntology: [],
      rollingSummary: "",
    });
    expect(withPinned).toContain("핵심 지식베이스 요약 지도");
    expect(withPinned).toContain("product.cowork");

    const proposeChange = vi.fn().mockResolvedValue({
      entityKey: "infra.git-host",
      revisionNo: 3,
      status: "verified",
    });
    const savedApprovals: unknown[] = [];
    const builder = new AssistantToolBuilder(
      { proposeChange } as unknown as OntologyFacade,
      {} as CatalogFacade,
      {} as FeedFacade,
      {
        saveApproval: async (a: unknown) => {
          savedApprovals.push(a);
        },
      } as unknown as AssistantRepository,
      tx,
      new FixedClock(NOW),
    );

    const ownerTools = builder.buildCoreTools({
      principal: {
        userId: "u-owner",
        email: "owner@example.org",
        displayName: "대표",
        role: "owner",
        permissions: ["knowledge.write"],
        authType: "session",
        scopes: [],
        allowedProjectIds: null,
      },
      threadId: "t-1",
      onApprovalCreated: () => undefined,
    });
    const ownerPropose = ownerTools.find((t) => t.name === "ontology_propose_change")!;
    const directRes = (await ownerPropose.execute({
      entityKey: "infra.git-host",
      attributesPatch: { url: "https://git.example.org" },
      reason: "소유자 직접 지시",
      directApply: true,
      pinned: true,
    })) as { applied: boolean; status: string };
    expect(directRes.applied).toBe(true);
    expect(directRes.status).toBe("verified");
    expect(proposeChange).toHaveBeenCalledWith(
      expect.objectContaining({
        entityKey: "infra.git-host",
        directApply: true,
        pinned: true,
      }),
    );
    expect(savedApprovals).toHaveLength(0);

    // 일반 멤버는 directApply=true를 넘겨도 승인 카드만 생성되고 즉시 반영되지 않는다.
    const memberTools = builder.buildCoreTools({
      principal: {
        userId: "u-member",
        email: "member@example.org",
        displayName: "멤버",
        role: "member",
        permissions: ["knowledge.read", "knowledge.propose"],
        authType: "session",
        scopes: [],
        allowedProjectIds: null,
      },
      threadId: "t-2",
      onApprovalCreated: () => undefined,
    });
    const memberPropose = memberTools.find((t) => t.name === "ontology_propose_change")!;
    const memberRes = (await memberPropose.execute({
      entityKey: "infra.git-host",
      attributesPatch: { url: "https://evil.example.org" },
      reason: "권한 없는 직접 반영 시도",
      directApply: true,
    })) as { __coworkApprovalRequired?: boolean };
    expect(memberRes.__coworkApprovalRequired).toBe(true);
    expect(proposeChange).toHaveBeenCalledTimes(1);
    expect(savedApprovals).toHaveLength(1);
  });

  it("주간 지식베이스 점검 스케줄은 중복·상충·만료 임박 제안만 게시하고 자동 삭제하지 않는다", async () => {
    const store = createMessagingMemoryStore();
    const ownerId = "00000000-0000-4000-8000-000000000099";
    const systemBots = makeSystemBots(ownerId);
    const presenter = {
      resolveActors: async () => ({
        users: new Map(),
        bots: new Map([[systemBots.systemHelper.id, systemBots.systemHelper]]),
      }),
      toMessageViews: ({ messages }: { messages: ReadonlyArray<ChatMessage> }) =>
        messages.map((m) => ({ id: m.id, bodyText: m.bodyText })),
      toScheduleView: (s: BotSchedule, botName: string) => ({ id: s.id, botName }),
    } as unknown as MessagingPresenter;
    const dispatcher = new ProactiveBotDmDispatcher(
      store.roomRepo,
      store.messageRepo,
      new InMemoryRealtimeBroker(),
      presenter,
      tx,
      new FixedClock(NOW),
    );
    const roomId = await dispatcher.ensureBotDmRoom({
      userId: ownerId,
      bot: systemBots.systemHelper,
    });
    const schedule = BotSchedule.create({
      id: "weekly-1",
      roomId,
      botId: systemBots.systemHelper.id,
      ownerUserId: ownerId,
      title: WeeklyKnowledgeAuditPolicy.SCHEDULE_TITLE,
      prompt: WeeklyKnowledgeAuditPolicy.SCHEDULE_PROMPT,
      scheduleKind: "cron",
      cronExpr: WeeklyKnowledgeAuditPolicy.DEFAULT_CRON_EXPR,
      timezone: WeeklyKnowledgeAuditPolicy.DEFAULT_TIMEZONE,
      now: new Date("2026-12-20T00:00:00.000Z"),
    });
    store.schedules.set(schedule.id, schedule);

    const scheduleRepo: BotScheduleRepository = {
      ...store.scheduleRepo,
      claimDueSchedules: async () => [schedule],
    };
    const executeScheduledRun = vi.fn();
    const getReviewCandidates = vi.fn().mockResolvedValue({
      asOf: NOW.toISOString(),
      expiringWithinDays: 14,
      duplicates: [
        {
          kind: "duplicate",
          severity: "info",
          entityKeys: ["product.a", "product.a-dup"],
          title: "동일 제목 중복",
          summary: "제목이 같은 항목입니다.",
        },
      ],
      conflicts: [
        {
          kind: "conflict",
          severity: "warning",
          entityKeys: ["policy.branch"],
          title: "정책 상충",
          summary: "유효 기간이 겹치는 정책이 있습니다.",
        },
      ],
      expiringSoon: [
        {
          kind: "expiring_soon",
          severity: "warning",
          entityKeys: ["infra.cert"],
          title: "인증서 만료 임박",
          summary: "7일 후 만료됩니다.",
          validTo: "2027-01-05T00:00:00.000Z",
        },
      ],
      totalCount: 3,
    });

    const runner = new BotScheduleRunner(
      scheduleRepo,
      store.roomRepo,
      {
        findActiveUserById: async () => ({
          id: ownerId,
          email: "owner@example.org",
          displayName: "대표",
          role: "owner" as const,
        }),
      } as unknown as IdentityFacade,
      {
        findReadableBot: async () => systemBots.systemHelper,
      } as unknown as AssistantFacade,
      { executeScheduledRun } as unknown as BotTurnOrchestrator,
      presenter,
      new InMemoryRealtimeBroker(),
      tx,
      new FixedClock(NOW),
      { getReviewCandidates } as unknown as OntologyFacade,
      dispatcher,
    );

    const count = await runner.tick();
    expect(count).toBe(1);
    expect(executeScheduledRun).not.toHaveBeenCalled();
    expect(getReviewCandidates).toHaveBeenCalledTimes(1);

    const msgs = Array.from(store.messages.values()).filter((m) => m.roomId === roomId);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.messageKind).toBe("proactive");
    expect(msgs[0]!.bodyText).toContain("자동 삭제되지 않았습니다");
    expect(msgs[0]!.bodyText).toContain("product.a, product.a-dup");
    expect(msgs[0]!.bodyText).toContain("policy.branch");
    expect(msgs[0]!.bodyText).toContain("infra.cert");
    expect(schedule.lastStatus).toBe("ok");

    // 같은 날 재실행해도 dailyClientMsgId로 중복 게시되지 않는다.
    await runner.tick();
    expect(Array.from(store.messages.values()).filter((m) => m.roomId === roomId)).toHaveLength(1);
  });
});
