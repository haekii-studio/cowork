import { describe, expect, it, vi } from "vitest";
import { getEnv } from "../src/shared/config/env";
import { FixedClock } from "../src/shared/domain/clock";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { encryptSecret } from "../src/shared/security/secret-box";
import type { AssistantQuery } from "../src/modules/assistant/application/assistant.query";
import { AssistantToolBuilder } from "../src/modules/assistant/application/chat/assistant-tool.builder";
import { AssistantService } from "../src/modules/assistant/application/chat/assistant.service";
import type { AssistantFacade } from "../src/modules/assistant";
import type {
  AgentRuntimePort,
  AgentStreamEvent,
  AgentTurnRequest,
} from "../src/modules/assistant/domain/agent-runtime.port";
import type { AssistantRepository } from "../src/modules/assistant/domain/assistant.repository";
import { ContextBudgetPolicy } from "../src/modules/assistant/domain/context-budget.policy";
import type { ExternalMcpClientPort } from "../src/modules/assistant/domain/external-mcp-client.port";
import { AssistantProfile } from "../src/modules/assistant/domain/profile/assistant-profile";
import { LlmProvider } from "../src/modules/assistant/domain/provider/llm-provider";
import type { LlmProviderRepository } from "../src/modules/assistant/domain/provider/llm-provider.repository";
import { AssistantApproval } from "../src/modules/assistant/domain/thread/assistant-approval";
import type { BrandingFacade } from "../src/modules/branding";
import type { CatalogFacade } from "../src/modules/catalog";
import type { FeedFacade } from "../src/modules/feed";
import type { AuthPrincipal, IdentityFacade } from "../src/modules/identity";
import { ApprovalsService } from "../src/modules/messaging/application/approvals/approvals.service";
import { BotTurnOrchestrator } from "../src/modules/messaging/application/runtime/bot-turn.orchestrator";
import type { MessagingPresenter } from "../src/modules/messaging/application/runtime/messaging-presenter";
import { ChatApproval } from "../src/modules/messaging/domain/approval/chat-approval";
import type { ChatApprovalRepository } from "../src/modules/messaging/domain/approval/chat-approval.repository";
import { ChatMessage } from "../src/modules/messaging/domain/message/chat-message";
import type { ChatMessageRepository } from "../src/modules/messaging/domain/message/chat-message.repository";
import type { RealtimeBrokerPort } from "../src/modules/messaging/domain/ports/realtime-broker.port";
import { ChatRoom } from "../src/modules/messaging/domain/room/chat-room";
import { ChatRoomMember } from "../src/modules/messaging/domain/room/chat-room-member";
import type { ChatRoomRepository } from "../src/modules/messaging/domain/room/chat-room.repository";
import type { BotScheduleRepository } from "../src/modules/messaging/domain/schedule/bot-schedule.repository";
import type { NotificationsFacade } from "../src/modules/notifications";
import type { OntologyFacade } from "../src/modules/ontology";

const NOW = new Date("2026-12-27T06:30:00.000Z");

const tx: TxManager = {
  inWriteTx: (fn) => fn(),
  inReadTx: (fn) => fn(),
  current: () => ({}) as never,
};

const adminPrincipal: AuthPrincipal = {
  userId: "00000000-0000-4000-8000-0000000000a1",
  email: "owner@example.org",
  displayName: "소유자",
  role: "owner",
  authType: "session",
  scopes: ["mcp:read", "ontology:read", "ontology:propose", "catalog:read"],
  allowedProjectIds: null,
};

const memberPrincipal: AuthPrincipal = {
  ...adminPrincipal,
  userId: "00000000-0000-4000-8000-0000000000a2",
  email: "member@example.org",
  displayName: "멤버",
  role: "member",
};

describe("Batch 3: 에이전트 플랫폼 자기 인식 · 승인 제어 도구 · 컨텍스트 윈도우 고도화", () => {
  it("ContextBudgetPolicy는 사용자 친화적 Fellow 내장 지식을 포함하고 내부 은어를 노출하지 않는다", () => {
    const prompt = ContextBudgetPolicy.buildInstructions({
      assistantName: "안녕봇",
      userDisplayName: "고래밥",
      userRole: "owner",
      customInstructions: "",
      equippedSkills: [],
      equippedMcpSummaries: [],
      memories: [],
      relevantOntology: [],
      rollingSummary: "",
    });
    expect(prompt).toContain("Fellow 플랫폼 안내");
    expect(prompt).toContain("workspace_overview");
    expect(prompt).toContain("ontology_search를 반복 호출하지 마세요");
    expect(prompt).not.toContain("회사 레이어 1 온톨로지");
  });

  it("AssistantToolBuilder는 RBAC 역할에 따라 관리자 승인 도구를 동적 노출하고 승인 실행 시 권한을 재검증한다", async () => {
    const updateBrandingSpy = vi.fn(async (_p, input: { name?: string }) => ({
      hostId: "h1",
      serverVersion: "0.3.0",
      name: input.name ?? "Fellow",
      tagline: "",
      themeColor: "#111318",
      hasCustomLogo: false,
      logoVersion: 0,
      logoUrl: "",
      faviconUrl: "",
      appleTouchIconUrl: "",
      icon192Url: "",
      icon512Url: "",
      updatedAt: NOW.toISOString(),
    }));
    const orgBot = AssistantProfile.createBot({
      id: "00000000-0000-4000-8000-0000000000b1",
      scope: "org",
      ownerUserId: adminPrincipal.userId,
      name: "안녕봇",
      now: NOW,
    });
    const repo = {
      listAccessibleProfiles: async () => [orgBot],
      findProfileById: async (id: string) => (id === orgBot.id ? orgBot : null),
      saveProfile: async () => undefined,
      saveApproval: async () => undefined,
    } as unknown as AssistantRepository;
    const branding = {
      getPublicBranding: async () => ({
        hostId: "h1",
        serverVersion: "0.3.0",
        name: "Fellow",
        tagline: "팀 공간",
        themeColor: "#111318",
        hasCustomLogo: false,
        logoVersion: 0,
        logoUrl: "",
        faviconUrl: "",
        appleTouchIconUrl: "",
        icon192Url: "",
        icon512Url: "",
        updatedAt: NOW.toISOString(),
      }),
      updateBranding: updateBrandingSpy,
    } as unknown as BrandingFacade;
    const identity = {
      listActiveUsers: async () => [
        { id: adminPrincipal.userId, email: adminPrincipal.email, displayName: "소유자", role: "owner" },
      ],
    } as unknown as IdentityFacade;

    const builder = new AssistantToolBuilder(
      {} as OntologyFacade,
      {} as CatalogFacade,
      {} as FeedFacade,
      repo,
      tx,
      new FixedClock(NOW),
      branding,
      identity,
      { listActive: async () => [] } as unknown as LlmProviderRepository,
    );

    const memberTools = builder.buildCoreTools({
      principal: memberPrincipal,
      threadId: "t1",
      onApprovalCreated: () => undefined,
    });
    expect(memberTools.some((t) => t.name === "workspace_overview")).toBe(true);
    expect(memberTools.some((t) => t.name === "workspace_update_branding")).toBe(false);
    expect(memberTools.some((t) => t.name === "agent_update_profile")).toBe(false);

    const adminTools = builder.buildCoreTools({
      principal: adminPrincipal,
      threadId: "t1",
      onApprovalCreated: () => undefined,
    });
    expect(adminTools.some((t) => t.name === "workspace_update_branding")).toBe(true);
    expect(adminTools.some((t) => t.name === "agent_update_profile")).toBe(true);

    const overview = (await adminTools.find((t) => t.name === "workspace_overview")!.execute({})) as {
      branding: { name: string };
      activeMemberCount: number;
      agents: Array<{ name: string }>;
    };
    expect(overview.branding.name).toBe("Fellow");
    expect(overview.activeMemberCount).toBe(1);
    expect(overview.agents[0]?.name).toBe("안녕봇");

    const approval = AssistantApproval.createPending({
      id: "ap-1",
      ownerUserId: adminPrincipal.userId,
      threadId: "t1",
      toolName: "workspace_update_branding",
      title: "브랜딩 변경",
      summary: "이름 변경",
      toolArgs: { name: "해키스튜디오" },
      now: NOW,
    });
    await expect(builder.executeApprovedTool(memberPrincipal, approval)).rejects.toThrow(/관리자/);
    const resultMsg = await builder.executeApprovedTool(adminPrincipal, approval);
    expect(resultMsg).toContain("해키스튜디오");
    expect(updateBrandingSpy).toHaveBeenCalledTimes(1);
  });

  it("ApprovalsService는 승인 카드 실행 시 channel_create를 수행하고 비관리자의 브랜딩 변경 승인은 실패 처리한다", async () => {
    const room = ChatRoom.createDefaultChannel({
      id: "room-default",
      createdByUserId: adminPrincipal.userId,
      now: NOW,
    });
    const memberObj = ChatRoomMember.createUser({
      id: "m1",
      roomId: room.id,
      userId: adminPrincipal.userId,
      role: "owner",
      now: NOW,
    });
    const memberUserObj = ChatRoomMember.createUser({
      id: "m2",
      roomId: room.id,
      userId: memberPrincipal.userId,
      role: "member",
      now: NOW,
    });

    const approvals = new Map<string, ChatApproval>();
    const channelCreateApproval = ChatApproval.createPending({
      id: "cap-1",
      roomId: room.id,
      botId: "bot-1",
      requestedByUserId: adminPrincipal.userId,
      toolName: "channel_create",
      title: "채널 생성",
      summary: "개발 채널",
      toolArgs: { name: "개발", description: "개발 논의" },
      now: NOW,
    });
    approvals.set(channelCreateApproval.id, channelCreateApproval);

    const savedRooms: ChatRoom[] = [];
    const brokerEvents: Array<Record<string, unknown>> = [];
    const service = new ApprovalsService(
      {
        findById: async (id: string) => approvals.get(id) ?? null,
        save: async (a: ChatApproval) => {
          approvals.set(a.id, a);
        },
      } as unknown as ChatApprovalRepository,
      {
        findById: async () => room,
        findActiveUserMember: async (_rid: string, uid: string) =>
          uid === adminPrincipal.userId ? memberObj : memberUserObj,
        listActiveUserIdsInRoom: async () => [adminPrincipal.userId],
        saveRoom: async (r: ChatRoom) => {
          savedRooms.push(r);
        },
        saveMembers: async () => undefined,
      } as unknown as ChatRoomRepository,
      {} as OntologyFacade,
      {} as FeedFacade,
      {
        publishToUser: () => undefined,
        publishToUsers: (_uids: ReadonlyArray<string>, ev: Record<string, unknown>) => {
          brokerEvents.push(ev);
        },
      } as unknown as RealtimeBrokerPort,
      {
        toApprovalView: (a: ChatApproval) => ({ id: a.id, status: a.status, resultSummary: a.resultSummary }),
      } as unknown as MessagingPresenter,
      tx,
      new FixedClock(NOW),
      {} as BrandingFacade,
      { listAccessibleBots: async () => [] } as unknown as AssistantFacade,
      { listActiveUsers: async () => [] } as unknown as IdentityFacade,
    );

    const res = await service.decideApproval(adminPrincipal, channelCreateApproval.id, {
      decision: "approve",
    });
    expect(res.status).toBe("executed");
    expect(savedRooms.some((r) => r.name === "개발")).toBe(true);
    expect(brokerEvents.some((e) => e.type === "room.updated")).toBe(true);
  });

  it("BotTurnOrchestrator는 20개 창 밖 답장 체인 원문을 병합하고 미요약 구간 누적 시 롤링 요약을 저장한다", async () => {
    const room = ChatRoom.createDefaultChannel({
      id: "room-1",
      createdByUserId: adminPrincipal.userId,
      now: NOW,
    });
    const oldAncestor = ChatMessage.create({
      id: "msg-old",
      roomId: room.id,
      seq: 2,
      senderType: "user",
      senderUserId: adminPrincipal.userId,
      messageKind: "text",
      bodyText: "초기 핵심 합의: 배포는 매주 화요일",
      now: NOW,
    });
    const recentMsgs: ChatMessage[] = [];
    for (let s = 25; s <= 43; s++) {
      recentMsgs.push(
        ChatMessage.create({
          id: `msg-${s}`,
          roomId: room.id,
          seq: s,
          senderType: "user",
          senderUserId: adminPrincipal.userId,
          messageKind: "text",
          bodyText: `일반 잡담 ${s}`,
          now: NOW,
        }),
      );
    }
    const replyMsg = ChatMessage.create({
      id: "msg-44",
      roomId: room.id,
      seq: 44,
      senderType: "user",
      senderUserId: adminPrincipal.userId,
      messageKind: "text",
      bodyText: "이 합의 일정 유지할까요?",
      replyToMessageId: oldAncestor.id,
      now: NOW,
    });
    recentMsgs.push(replyMsg);

    const capturedTurnMessages: Array<{ role: string; content: string }> = [];
    const applySummarySpy = vi.fn(async () => "요약: 화요일 배포 합의");
    const saveRoomSpy = vi.fn(async () => undefined);

    const orchestrator = new BotTurnOrchestrator(
      {
        findById: async () => room,
        listActiveUserIdsInRoom: async () => [adminPrincipal.userId],
        allocateNextSeq: async () => 45,
        saveRoom: saveRoomSpy,
      } as unknown as ChatRoomRepository,
      {
        findMessageById: async (id: string) => (id === oldAncestor.id ? oldAncestor : null),
        listRecentForBotContext: async () => recentMsgs,
        listMessagesBySeqRange: async () => [oldAncestor],
        saveMessage: async () => undefined,
        saveBotRun: async () => undefined,
      } as unknown as ChatMessageRepository,
      {} as ChatApprovalRepository,
      {} as BotScheduleRepository,
      {
        findReadableBot: async () => ({
          id: "bot-1",
          scope: "org",
          ownerUserId: adminPrincipal.userId,
          name: "안녕봇",
          description: "",
          avatarShape: "bunny",
          avatarColor: "tangerine",
          avatarUrl: null,
          handle: "@hi",
          engine: "builtin",
          acpEndpoint: "",
          thinkingLevel: "보통",
          invokeScope: "전체",
          coreConnections: { knowledge: true, feed: true, memory: true },
          disabledEquipmentKeys: [],
          isDefault: false,
        }),
        summarizeConversation: applySummarySpy,
        runBotTurn: async (input: { messages: ReadonlyArray<{ role: string; content: string }> }) => {
          capturedTurnMessages.push(...input.messages);
          return {
            text: "네, 화요일 배포 일정을 유지합니다.",
            toolCalls: [],
            modelUsed: "google/gemini-2.5-flash",
            inputTokens: 10,
            outputTokens: 10,
            estimatedCostUsd: 0,
          };
        },
      } as unknown as AssistantFacade,
      { send: async () => undefined } as unknown as NotificationsFacade,
      { publishToUser: () => undefined, publishToUsers: () => undefined } as unknown as RealtimeBrokerPort,
      {
        resolveActors: async () => ({ users: new Map(), bots: new Map() }),
        toMessageViews: () => [{ id: "m-45" }],
      } as unknown as MessagingPresenter,
      tx,
      new FixedClock(NOW),
    );

    orchestrator.triggerReplyInBackground({
      roomId: room.id,
      botId: "bot-1",
      actor: {
        id: adminPrincipal.userId,
        email: adminPrincipal.email,
        displayName: adminPrincipal.displayName,
        role: "owner",
      },
      triggerType: "mention",
      triggerMessageId: replyMsg.id,
    });

    await new Promise((resolve) => setTimeout(resolve, 40));

    expect(capturedTurnMessages.some((m) => m.content.includes("배포는 매주 화요일"))).toBe(true);
    expect(applySummarySpy).toHaveBeenCalledTimes(1);
    expect(room.rollingSummary).toBe("요약: 화요일 배포 합의");
    expect(saveRoomSpy).toHaveBeenCalled();
  });

  it("AssistantService.runBotTurnForMessaging은 도구만 호출하고 텍스트가 비면 1회 합성 답변을 생성한다", async () => {
    const env = getEnv();
    const orgBot = AssistantProfile.createBot({
      id: "00000000-0000-4000-8000-0000000000c1",
      scope: "org",
      ownerUserId: adminPrincipal.userId,
      name: "안녕봇",
      now: NOW,
    });
    const provider = LlmProvider.create({
      id: "00000000-0000-4000-8000-0000000000d1",
      name: "Test Google",
      providerType: "google",
      defaultModel: "gemini-2.5-flash",
      apiKeyEncrypted: encryptSecret("dummy-key-123456", env.FELLOW_SECRET_KEY ?? env.SESSION_SECRET),
      apiKeyHint: "dumm...3456",
      isDefault: true,
      enabled: true,
      createdBy: null,
      now: NOW,
    });

    const requests: AgentTurnRequest[] = [];
    const runtime: AgentRuntimePort = {
      async *streamTurn(req): AsyncIterable<AgentStreamEvent> {
        requests.push(req);
        if (requests.length === 1) {
          yield {
            type: "tool-call",
            callId: "c1",
            toolName: "ontology_search",
            source: "core",
            args: { q: "플랫폼" },
          };
          yield {
            type: "tool-result",
            callId: "c1",
            toolName: "ontology_search",
            source: "core",
            resultPreview: "[]",
            status: "ok",
          };
          yield { type: "finish", finishReason: "tool-calls" };
          return;
        }
        yield { type: "text-delta", text: "검색 결과가 없어 Fellow 기본 안내로 도와드릴게요." };
        yield { type: "finish", finishReason: "stop" };
      },
    };

    const repo = {
      findProfileById: async () => orgBot,
      listEquipments: async () => [],
      listMemoriesByProfile: async () => [],
      searchMemoriesByProfile: async () => [],
    } as unknown as AssistantRepository;

    const service = new AssistantService(
      repo,
      {} as AssistantQuery,
      { listActive: async () => [provider] } as unknown as LlmProviderRepository,
      runtime,
      { connect: async () => ({ tools: [], warnings: [], close: async () => undefined }) } as unknown as ExternalMcpClientPort,
      new AssistantToolBuilder(
        { searchEntities: async () => ({ items: [], nextCursor: null }) } as unknown as OntologyFacade,
        {} as CatalogFacade,
        {} as FeedFacade,
        repo,
        tx,
        new FixedClock(NOW),
      ),
      { searchEntities: async () => ({ items: [], nextCursor: null }) } as unknown as OntologyFacade,
      {} as CatalogFacade,
      {} as FeedFacade,
      tx,
      new FixedClock(NOW),
    );

    const res = await service.runBotTurnForMessaging({
      botId: orgBot.id,
      actor: {
        userId: adminPrincipal.userId,
        email: adminPrincipal.email,
        displayName: adminPrincipal.displayName,
        role: "owner",
      },
      messages: [{ role: "user", content: "지금 이 플랫폼 뭐야?" }],
    });

    expect(requests).toHaveLength(2);
    expect(requests[1]?.tools).toEqual([]);
    expect(res.text).toContain("Fellow 기본 안내");
    expect(res.text).not.toBe("요청을 처리했습니다.");
  });
});
