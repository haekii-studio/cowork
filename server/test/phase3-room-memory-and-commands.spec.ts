import { describe, expect, it } from "vitest";
import { getEnv } from "../src/shared/config/env";
import { FixedClock } from "../src/shared/domain/clock";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { encryptSecret } from "../src/shared/security/secret-box";
import type { AssistantQuery } from "../src/modules/assistant/application/assistant.query";
import { AssistantToolBuilder } from "../src/modules/assistant/application/chat/assistant-tool.builder";
import { AssistantService } from "../src/modules/assistant/application/chat/assistant.service";
import type {
  AgentRuntimePort,
  AgentStreamEvent,
  AgentTurnRequest,
} from "../src/modules/assistant/domain/agent-runtime.port";
import type { AssistantRepository } from "../src/modules/assistant/domain/assistant.repository";
import type { ExternalMcpClientPort } from "../src/modules/assistant/domain/external-mcp-client.port";
import { AssistantMemory } from "../src/modules/assistant/domain/memory/assistant-memory";
import { AssistantProfile } from "../src/modules/assistant/domain/profile/assistant-profile";
import { LlmProvider } from "../src/modules/assistant/domain/provider/llm-provider";
import type { LlmProviderRepository } from "../src/modules/assistant/domain/provider/llm-provider.repository";
import type { CatalogFacade } from "../src/modules/catalog";
import type { FeedFacade } from "../src/modules/feed";
import { RoomCommandPolicy } from "../src/modules/messaging/domain/message/room-command.policy";
import type { OntologyFacade } from "../src/modules/ontology";

const NOW = new Date("2026-12-26T05:00:00.000Z");

describe("Phase 3 (A): 팀 채팅방 /명령 · @핸들 트리거 및 방 공유 기억 격리", () => {
  describe("RoomCommandPolicy", () => {
    const bots = [
      { id: "bot-personal", name: "Fellow 에이전트", handle: "@fellow-agent", scope: "personal" as const },
      { id: "bot-hq", name: "본부 비서", handle: "@hq", scope: "org" as const },
      { id: "bot-ops", name: "운영 도우미", handle: "@ops", scope: "org" as const },
    ];

    it("내장 슬래시 명령(/요약, /온톨로지, /스킬, /기억, /일정, /도움)을 파싱하고 일반 경로는 무시한다", () => {
      expect(RoomCommandPolicy.parse("/요약 최근 논의")?.command).toBe("요약");
      expect(RoomCommandPolicy.parse("/요약 최근 논의")?.isBuiltin).toBe(true);
      expect(RoomCommandPolicy.parse("/온톨로지 배포 정책")?.directive).toContain("ontology_search");
      expect(RoomCommandPolicy.parse("/기억 목요일 배포")?.directive).toContain("개인 기억은 절대");
      expect(RoomCommandPolicy.parse("/일정")?.isBuiltin).toBe(true);
      expect(RoomCommandPolicy.parse("/도움")?.isBuiltin).toBe(true);
      expect(RoomCommandPolicy.parse("/skill review")?.command).toBe("skill");
      expect(RoomCommandPolicy.parse("// 주석")).toBeNull();
      expect(RoomCommandPolicy.parse("/api/v1/health")).toBeNull();
      expect(RoomCommandPolicy.parse("안녕하세요")).toBeNull();
    });

    it("@hq 핸들을 대소문자 무시로 매칭하고 이메일 주소(user@hq.com)는 오탐하지 않는다", () => {
      const triggered = RoomCommandPolicy.resolveGroupBotTriggers({
        bodyText: "@HQ 이번 주 변경점 정리해 주세요",
        mentions: [],
        bots,
        primaryBotId: null,
        defaultBotIds: [],
      });
      expect(triggered).toEqual([
        { botId: "bot-hq", triggerType: "mention", commandDirective: null },
      ]);

      const emailOnly = RoomCommandPolicy.resolveGroupBotTriggers({
        bodyText: "문의는 user@hq.com 으로 보내주세요",
        mentions: [],
        bots,
        primaryBotId: null,
        defaultBotIds: [],
      });
      expect(emailOnly).toEqual([]);
    });

    it("/<handle> 직접 호출과 기본 슬래시 명령의 우선순위 대상 봇을 정확히 선택한다", () => {
      const directHandle = RoomCommandPolicy.resolveGroupBotTriggers({
        bodyText: "/ops 장애 현황 알려줘",
        mentions: [],
        bots,
        primaryBotId: "bot-personal",
        defaultBotIds: [],
      });
      expect(directHandle).toHaveLength(1);
      expect(directHandle[0]?.botId).toBe("bot-ops");
      expect(directHandle[0]?.triggerType).toBe("command");

      const hqFallback = RoomCommandPolicy.resolveGroupBotTriggers({
        bodyText: "/요약",
        mentions: [],
        bots,
        primaryBotId: null,
        defaultBotIds: [],
      });
      expect(hqFallback).toHaveLength(1);
      expect(hqFallback[0]?.botId).toBe("bot-hq");
      expect(hqFallback[0]?.triggerType).toBe("command");
      expect(hqFallback[0]?.commandDirective).toContain("요약");

      const explicitPrimary = RoomCommandPolicy.resolveGroupBotTriggers({
        bodyText: "/요약",
        mentions: [],
        bots,
        primaryBotId: "bot-ops",
        defaultBotIds: [],
      });
      expect(explicitPrimary[0]?.botId).toBe("bot-ops");
    });

    it("단톡방에서 에이전트 메시지에 답장 시 @멘션 없이도 해당 에이전트를 호출하고 타 봇 멘션 시엔 멘션 봇만 호출한다", () => {
      const replyToBot = RoomCommandPolicy.resolveGroupBotTriggers({
        bodyText: "방금 설명한 내용 다시 예시 들어줘",
        mentions: [],
        bots,
        primaryBotId: null,
        defaultBotIds: [],
        replyToBotId: "bot-ops",
      });
      expect(replyToBot).toEqual([
        { botId: "bot-ops", triggerType: "mention", commandDirective: null },
      ]);

      const replyWithOtherMention = RoomCommandPolicy.resolveGroupBotTriggers({
        bodyText: "@hq 이 답변 검토해 줘",
        mentions: [],
        bots,
        primaryBotId: null,
        defaultBotIds: [],
        replyToBotId: "bot-ops",
      });
      expect(replyWithOtherMention).toEqual([
        { botId: "bot-hq", triggerType: "mention", commandDirective: null },
      ]);

      const replyToMissingBot = RoomCommandPolicy.resolveGroupBotTriggers({
        bodyText: "고마워",
        mentions: [],
        bots,
        primaryBotId: null,
        defaultBotIds: [],
        replyToBotId: "bot-not-in-room",
      });
      expect(replyToMissingBot).toEqual([]);
    });
  });

  describe("방 공유 기억과 개인 기억의 완전 격리", () => {
    it("그룹 채팅방 호출 시 개인 기억은 비노출되고 방 공유 기억만 읽고 쓴다", async () => {
      const userId = "00000000-0000-4000-8000-000000000a01";
      const roomId = "00000000-0000-4000-8000-000000000f01";
      const personalBot = AssistantProfile.createPersonal({
        id: "00000000-0000-4000-8000-000000000b01",
        ownerUserId: userId,
        now: NOW,
      });
      const hqBot = AssistantProfile.createBot({
        id: "00000000-0000-4000-8000-000000000b02",
        scope: "org",
        ownerUserId: userId,
        name: "본부 비서",
        handle: "@hq",
        now: NOW,
      });

      const memories = new Map<string, AssistantMemory>();
      const personalSecret = AssistantMemory.createPersonal({
        id: "00000000-0000-4000-8000-000000000c01",
        ownerUserId: userId,
        profileId: personalBot.id,
        category: "preference",
        content: "개인비밀-금요일-조퇴예정",
        now: NOW,
      });
      const roomFact = AssistantMemory.createRoomShared({
        id: "00000000-0000-4000-8000-000000000c02",
        roomId,
        profileId: hqBot.id,
        ownerUserId: userId,
        category: "fact",
        content: "팀공유-배포는-목요일오후4시",
        now: NOW,
      });
      memories.set(personalSecret.id, personalSecret);
      memories.set(roomFact.id, roomFact);

      expect(roomFact.canBeAccessedBy(userId, "owner")).toBe(false);
      expect(roomFact.isRoomMemoryOf(roomId)).toBe(true);
      expect(roomFact.isRoomMemoryOf("other-room")).toBe(false);

      const env = getEnv();
      const provider = LlmProvider.create({
        id: "00000000-0000-4000-8000-000000000901",
        name: "Test OpenAI",
        providerType: "openai",
        defaultModel: "gpt-4o-mini",
        apiKeyEncrypted: encryptSecret("dummy-key-12345678", env.FELLOW_SECRET_KEY ?? env.SESSION_SECRET),
        apiKeyHint: "dumm...5678",
        isDefault: true,
        enabled: true,
        createdBy: null,
        now: NOW,
      });

      const tx: TxManager = {
        inWriteTx: (fn) => fn(),
        inReadTx: (fn) => fn(),
        current: () => ({}) as never,
      };

      const repo: AssistantRepository = {
        findPersonalProfileByOwner: async () => personalBot,
        findProfileById: async (id) => (id === hqBot.id ? hqBot : id === personalBot.id ? personalBot : null),
        findProfilesByIds: async (ids) =>
          ids
            .map((id) => (id === hqBot.id ? hqBot : id === personalBot.id ? personalBot : null))
            .filter((p): p is AssistantProfile => Boolean(p)),
        listAccessibleProfiles: async () => [personalBot, hqBot],
        listOrgProfiles: async () => [hqBot],
        saveProfile: async () => undefined,
        listEquipments: async () => [],
        listEquipmentsByCanonicalKey: async () => [],
        listEquipmentsByProfileIds: async () => new Map(),
        upsertEquipment: async () => undefined,
        removeEquipment: async () => false,
        findMemoryById: async (id) => memories.get(id) ?? null,
        listPersonalMemories: async (ownerId, limit) =>
          Array.from(memories.values())
            .filter((m) => m.roomId === null && m.canBeAccessedBy(ownerId))
            .slice(0, limit),
        listMemoriesByProfile: async (params) =>
          Array.from(memories.values())
            .filter((m) => {
              if (m.deletedAt !== null || m.roomId !== null || m.scope === "team") return false;
              if (params.scope === "org") return m.scope === "org" && m.profileId === params.profileId;
              return m.scope === "personal" && m.ownerUserId === params.ownerUserId;
            })
            .slice(0, params.limit),
        countMemoriesByProfiles: async (params) => {
          const map = new Map<string, number>();
          for (const profile of params.profiles) {
            const count = Array.from(memories.values()).filter((m) => {
              if (m.deletedAt !== null || m.roomId !== null || m.scope === "team") return false;
              if (profile.scope === "org") return m.scope === "org" && m.profileId === profile.id;
              return m.scope === "personal" && m.ownerUserId === params.ownerUserId;
            }).length;
            map.set(profile.id, count);
          }
          return map;
        },
        searchPersonalMemories: async (ownerId, _q, limit) =>
          Array.from(memories.values())
            .filter((m) => m.roomId === null && m.canBeAccessedBy(ownerId))
            .slice(0, limit),
        searchMemoriesByProfile: async (params) =>
          Array.from(memories.values())
            .filter((m) => {
              if (m.deletedAt !== null || m.roomId !== null || m.scope === "team") return false;
              if (params.scope === "org") return m.scope === "org" && m.profileId === params.profileId;
              return m.scope === "personal" && m.ownerUserId === params.ownerUserId;
            })
            .slice(0, params.limit),
        listRoomMemories: async (targetRoomId, limit) =>
          Array.from(memories.values())
            .filter((m) => m.isRoomMemoryOf(targetRoomId))
            .slice(0, limit),
        searchRoomMemories: async (targetRoomId, query, limit) => {
          const q = query.trim().toLowerCase();
          return Array.from(memories.values())
            .filter((m) => m.isRoomMemoryOf(targetRoomId) && (!q || m.content.toLowerCase().includes(q)))
            .slice(0, limit);
        },
        saveMemory: async (m) => {
          memories.set(m.id, m);
        },
        findThreadById: async () => null,
        saveThread: async () => undefined,
        listThreadMessages: async () => [],
        getNextMessageSeq: async () => 1,
        appendMessage: async () => undefined,
        findApprovalById: async () => null,
        saveApproval: async () => undefined,
        countPendingApprovals: async () => 0,
      };

      const capturedRequests: AgentTurnRequest[] = [];
      let searchToolResult: unknown = null;
      const runtime: AgentRuntimePort = {
        async *streamTurn(req): AsyncIterable<AgentStreamEvent> {
          capturedRequests.push(req);
          const searchTool = req.tools.find((t) => t.name === "memory_search");
          const saveTool = req.tools.find((t) => t.name === "memory_save");
          if (searchTool) {
            searchToolResult = await searchTool.execute({ q: "" });
          }
          if (req.instructions.includes("대화방 공유 기억") && saveTool) {
            await saveTool.execute({ category: "fact", content: "방에서-새로-합의한-결정" });
          }
          yield { type: "text-delta", text: "확인했어요." };
          yield { type: "finish", finishReason: "stop" };
        },
      };

      const mcpClient: ExternalMcpClientPort = {
        connect: async () => ({ tools: [], warnings: [], close: async () => undefined }),
      };
      const ontology = { searchEntities: async () => ({ items: [], nextCursor: null }) } as unknown as OntologyFacade;
      const catalog = {} as CatalogFacade;
      const feed = {} as FeedFacade;
      const providerRepo = { listActive: async () => [provider] } as unknown as LlmProviderRepository;
      const query = {} as AssistantQuery;
      const clock = new FixedClock(NOW);
      const toolBuilder = new AssistantToolBuilder(ontology, catalog, feed, repo, tx, clock);
      const service = new AssistantService(
        repo,
        query,
        providerRepo,
        runtime,
        mcpClient,
        toolBuilder,
        ontology,
        catalog,
        feed,
        tx,
        clock,
      );

      // 1) 그룹 방 실행: 방 공유 기억만 보이고 개인 기억은 절대 노출되지 않는다
      await service.runBotTurnForMessaging({
        botId: hqBot.id,
        roomId,
        roomKind: "group",
        actor: { userId, email: "alice@example.org", displayName: "Alice", role: "member" },
        messages: [{ role: "user", content: "/기억 배포 일정 확인해줘" }],
      });

      const groupReq = capturedRequests[0]!;
      expect(groupReq.instructions).toContain("팀공유-배포는-목요일오후4시");
      expect(groupReq.instructions).not.toContain("개인비밀-금요일-조퇴예정");
      expect(JSON.stringify(searchToolResult)).toContain("팀공유-배포는-목요일오후4시");
      expect(JSON.stringify(searchToolResult)).not.toContain("개인비밀-금요일-조퇴예정");

      const savedRoomMemory = Array.from(memories.values()).find(
        (m) => m.content === "방에서-새로-합의한-결정",
      );
      expect(savedRoomMemory?.scope).toBe("team");
      expect(savedRoomMemory?.roomId).toBe(roomId);

      // 2) 개인 1:1 봇 방 실행: 개인 기억만 보이고 방 공유 기억은 노출되지 않는다
      await service.runBotTurnForMessaging({
        botId: personalBot.id,
        roomId: "00000000-0000-4000-8000-000000000f99",
        roomKind: "bot_dm",
        actor: { userId, email: "alice@example.org", displayName: "Alice", role: "member" },
        messages: [{ role: "user", content: "내 기억 확인해줘" }],
      });

      const dmReq = capturedRequests[1]!;
      expect(dmReq.instructions).toContain("개인비밀-금요일-조퇴예정");
      expect(dmReq.instructions).not.toContain("팀공유-배포는-목요일오후4시");
      expect(dmReq.instructions).not.toContain("방에서-새로-합의한-결정");
    });
  });
});
