import { describe, expect, it, vi } from "vitest";
import { getEnv } from "../src/shared/config/env";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { encryptSecret } from "../src/shared/security/secret-box";
import { AssistantToolBuilder } from "../src/modules/assistant/application/chat/assistant-tool.builder";
import { AssistantService } from "../src/modules/assistant/application/chat/assistant.service";
import type { AssistantQuery } from "../src/modules/assistant/application/assistant.query";
import type {
  AgentRuntimePort,
  AgentStreamEvent,
  AgentTurnRequest,
} from "../src/modules/assistant/domain/agent-runtime.port";
import type {
  AssistantRepository,
  StoredAssistantEquipment,
  StoredAssistantMessage,
} from "../src/modules/assistant/domain/assistant.repository";
import type { ExternalMcpClientPort } from "../src/modules/assistant/domain/external-mcp-client.port";
import { AssistantProfile } from "../src/modules/assistant/domain/profile/assistant-profile";
import { LlmProvider } from "../src/modules/assistant/domain/provider/llm-provider";
import type { LlmProviderRepository } from "../src/modules/assistant/domain/provider/llm-provider.repository";
import type { AssistantThread } from "../src/modules/assistant/domain/thread/assistant-thread";
import { LlmModelDiscoveryClient } from "../src/modules/assistant/infrastructure/llm-model-discovery.client";
import type { CatalogFacade, ResolvedPluginInfo } from "../src/modules/catalog";
import type { FeedFacade } from "../src/modules/feed";
import type { AuthPrincipal } from "../src/modules/identity";
import type { OntologyFacade } from "../src/modules/ontology";

describe("ADR-0018 Slice 2: 멀티 스킬 온디맨드 로딩 · 동적 예산 API · 24h Lazy Stale · Tool Search", () => {
  const fixedNow = new Date("2026-12-30T10:00:00.000Z");
  const clock = { now: () => fixedNow };
  const tx: TxManager = {
    inReadTx: (fn) => fn(),
    inWriteTx: (fn) => fn(),
    current: () => ({}) as never,
  };

  const adminPrincipal: AuthPrincipal = {
    userId: "00000000-0000-4000-8000-000000000001",
    email: "admin@example.org",
    displayName: "Admin",
    role: "admin",
    permissions: ["agents.manage", "apps.approve"],
    authType: "session",
    scopes: [],
    allowedProjectIds: null,
  };

  function createHarness(options: {
    modelId?: string;
    discoveredContextWindow?: number | null;
    plugins: Record<string, ResolvedPluginInfo>;
    mcpTools?: Array<{
      name: string;
      rawName: string;
      targetCanonicalKey: string;
      description: string;
      inputJsonSchema?: Record<string, unknown>;
      execute?: (args: Record<string, unknown>) => Promise<unknown>;
    }>;
    updateCacheImpl?: CatalogFacade["updatePluginMcpToolsCache"];
    onStreamTurn?: (req: AgentTurnRequest) => Promise<void> | void;
  }) {
    const env = getEnv();
    const provider = LlmProvider.create({
      id: "00000000-0000-4000-8000-000000000901",
      name: "Test Provider",
      providerType: options.modelId?.startsWith("gemini") ? "google" : "anthropic",
      defaultModel: options.modelId ?? "claude-sonnet-4-5",
      apiKeyEncrypted: encryptSecret(
        "dummy-api-key-123456",
        env.COWORK_SECRET_KEY ?? env.SESSION_SECRET,
      ),
      apiKeyHint: "dumm...3456",
      isDefault: true,
      enabled: true,
      createdBy: adminPrincipal.userId,
      now: fixedNow,
    });

    const bot = AssistantProfile.createBot({
      id: "00000000-0000-4000-8000-000000000101",
      scope: "org",
      ownerUserId: adminPrincipal.userId,
      name: "개발 도우미",
      systemInstructions: "항상 간결한 한국어 단문으로 답변합니다.",
      preferredProviderId: provider.id,
      preferredModel: options.modelId ?? "claude-sonnet-4-5",
      now: fixedNow,
    });

    const equipments: StoredAssistantEquipment[] = [];
    const threads = new Map<string, AssistantThread>();
    const messages = new Map<string, StoredAssistantMessage[]>();

    const repo: AssistantRepository = {
      findPersonalProfileByOwner: async () => null,
      findProfileById: async (id) => (id === bot.id ? bot : null),
      findProfilesByIds: async (ids) => (ids.includes(bot.id) ? [bot] : []),
      listAccessibleProfiles: async () => [bot],
      listOrgProfiles: async () => [bot],
      saveProfile: async () => undefined,
      listEquipments: async () => [...equipments],
      listEquipmentsByCanonicalKey: async (key) => equipments.filter((e) => e.canonicalKey === key),
      listEquipmentsByProfileIds: async () => new Map([[bot.id, [...equipments]]]),
      upsertEquipment: async (params) => {
        const idx = equipments.findIndex((e) => e.canonicalKey === params.canonicalKey);
        const rec: StoredAssistantEquipment = {
          id: params.id,
          profileId: params.profileId,
          itemType: params.itemType,
          canonicalKey: params.canonicalKey,
          enabled: params.enabled ?? true,
          permissionMode: params.permissionMode ?? "ask_write",
          createdAt: params.now,
          updatedAt: params.now,
        };
        if (idx >= 0) equipments[idx] = rec;
        else equipments.push(rec);
      },
      removeEquipment: async () => false,
      findMemoryById: async () => null,
      listPersonalMemories: async () => [],
      listMemoriesByProfile: async () => [],
      countMemoriesByProfiles: async () => new Map([[bot.id, 0]]),
      searchPersonalMemories: async () => [],
      searchMemoriesByProfile: async () => [],
      listRoomMemories: async () => [],
      searchRoomMemories: async () => [],
      saveMemory: async () => undefined,
      findThreadById: async (id) => threads.get(id) ?? null,
      saveThread: async (t) => {
        threads.set(t.id, t);
      },
      listThreadMessages: async (id) => messages.get(id) ?? [],
      getNextMessageSeq: async (id) => (messages.get(id)?.length ?? 0) + 1,
      appendMessage: async (msg) => {
        const list = messages.get(msg.threadId) ?? [];
        list.push(msg);
        messages.set(msg.threadId, list);
      },
      findApprovalById: async () => null,
      saveApproval: async () => undefined,
      countPendingApprovals: async () => 0,
    };

    const providerRepo: LlmProviderRepository = {
      findById: async (id) => (id === provider.id ? provider : null),
      findDefaultActive: async () => provider,
      listActive: async () => [provider],
      clearDefaultExcept: async () => undefined,
      save: async () => undefined,
    };

    const updateCacheSpy = vi.fn(options.updateCacheImpl ?? (async () => null));
    const getPluginSkillDetailSpy = vi.fn(async (pluginSlug: string, skillSlug: string) => ({
      pluginSlug,
      pluginCanonicalKey: `bundle.${pluginSlug}`,
      slug: skillSlug,
      title: `스킬 ${skillSlug}`,
      description: `${skillSlug} 설명`,
      runtime: "universal" as const,
      requires: ["none"],
      deliveryHint: "skill" as const,
      descriptionTokenEstimate: 12,
      bodyTokenEstimate: 200,
      fileCount: 1,
      contentBody: `# ${skillSlug} 본문 상세`,
      contentHash: "hash-1",
      files: [
        {
          relPath: "references/guide.md",
          contentHash: "hash-ref",
          blobSha256: null,
          mimeType: "text/markdown; charset=utf-8",
          sizeBytes: 20,
          isBinary: false,
          executable: false,
          lineCount: 2,
          downloadUrl: `/api/v1/plugins/${pluginSlug}/skills/${skillSlug}/file/raw?path=references/guide.md`,
          updatedAt: fixedNow.toISOString(),
        },
      ],
      updatedAt: fixedNow.toISOString(),
    }));
    const getPluginSkillFileSpy = vi.fn(
      async (pluginSlug: string, skillSlug: string, relPath: string) => ({
        relPath,
        content: `${pluginSlug}/${skillSlug}/${relPath} 파일 내용`,
        contentHash: "hash-ref",
        blobSha256: null,
        mimeType: "text/markdown; charset=utf-8",
        sizeBytes: 40,
        isBinary: false,
        executable: false,
        lineCount: 1,
        downloadUrl: `/api/v1/plugins/${pluginSlug}/skills/${skillSlug}/file/raw?path=${encodeURIComponent(relPath)}`,
        updatedAt: fixedNow.toISOString(),
      }),
    );
    const getSkillDetailSpy = vi.fn(async (slug: string) => ({
      id: "legacy-id",
      itemType: "skill" as const,
      slug,
      canonicalKey: `skill.${slug}`,
      title: "레거시 스킬",
      description: "단일 스킬",
      visibility: "public" as const,
      origin: "local" as const,
      sourceOrigin: "org" as const,
      sourceRepoId: null,
      sourcePath: null,
      audience: "dev" as const,
      runtime: "universal" as const,
      autonomy: null,
      tier: null,
      status: "verified" as const,
      version: "1.0.0",
      iconUrl: null,
      homepageUrl: null,
      screenshots: [],
      tags: [],
      feedSourceId: null,
      activation: {},
      spec: {},
      contentBody: "# 레거시 본문",
      refs: [],
      files: [],
      bundleMembers: [],
      createdAt: fixedNow.toISOString(),
      updatedAt: fixedNow.toISOString(),
    }));

    const catalog = {
      resolvePluginBySlug: vi.fn(async (slug: string) => options.plugins[slug] ?? null),
      getPluginSkillDetail: getPluginSkillDetailSpy,
      getPluginSkillFile: getPluginSkillFileSpy,
      getSkillDetail: getSkillDetailSpy,
      getSkillFile: vi.fn(async () => null),
      getMcpByKey: vi.fn(async () => null),
      updatePluginMcpToolsCache: updateCacheSpy,
    } as unknown as CatalogFacade;

    const ontology = {
      getPinnedSummary: vi.fn(async () => ({
        asOf: fixedNow.toISOString(),
        markdown: "## 고정 지식\n- 핵심 아키텍처 기준",
        items: [],
        totalPinnedCount: 1,
        truncated: false,
      })),
      searchEntities: vi.fn(async () => ({ items: [], nextCursor: null })),
    } as unknown as OntologyFacade;

    const mcpClient: ExternalMcpClientPort = {
      connect: vi.fn(async () => ({
        tools: (options.mcpTools ?? []).map((t) => ({
          name: t.name,
          rawName: t.rawName,
          targetCanonicalKey: t.targetCanonicalKey,
          description: t.description,
          source: "mcp" as const,
          inputJsonSchema: t.inputJsonSchema ?? { type: "object", properties: {} },
          execute: t.execute ?? (async (args: Record<string, unknown>) => ({ ok: true, args })),
        })),
        warnings: [],
        close: async () => undefined,
      })),
    };

    const runtime: AgentRuntimePort = {
      async *streamTurn(request: AgentTurnRequest): AsyncIterable<AgentStreamEvent> {
        await options.onStreamTurn?.(request);
        yield { type: "text-delta", text: "응답 완료" };
        yield { type: "finish", finishReason: "stop", usage: { inputTokens: 100, outputTokens: 20 } };
      },
    };

    const modelDiscovery = new LlmModelDiscoveryClient();
    if (options.discoveredContextWindow) {
      modelDiscovery.setCached(
        provider.id,
        [
          {
            id: options.modelId ?? "claude-sonnet-4-5",
            label: "Discovered Model",
            contextWindowTokens: options.discoveredContextWindow,
          },
        ],
        fixedNow.getTime(),
      );
    }

    const toolBuilder = new AssistantToolBuilder(
      ontology,
      catalog,
      {} as FeedFacade,
      repo,
      tx,
      clock,
    );
    const service = new AssistantService(
      repo,
      {} as AssistantQuery,
      providerRepo,
      runtime,
      mcpClient,
      toolBuilder,
      ontology,
      catalog,
      {} as FeedFacade,
      tx,
      clock,
      undefined,
      undefined,
      undefined,
      undefined,
      modelDiscovery,
    );

    return {
      service,
      bot,
      equipments,
      updateCacheSpy,
      getPluginSkillDetailSpy,
      getPluginSkillFileSpy,
      getSkillDetailSpy,
      toolBuilder,
    };
  }

  it("13개 스킬 패키지 1개 장착 시 전체 description만 선로드하고 SKILL.md 본문은 온디맨드로 조회한다", async () => {
    const skills = Array.from({ length: 13 }, (_, idx) => ({
      slug: `skill-${idx + 1}`,
      title: `스킬 ${idx + 1}`,
      description: `역할 ${idx + 1} 안내 설명`,
      runtime: "universal" as const,
      requires: ["none"],
      deliveryHint: idx < 2 ? ("agents_routed" as const) : ("skill" as const),
      descriptionTokenEstimate: 20,
      bodyTokenEstimate: 500,
      fileCount: 1,
    }));

    let capturedRequest: AgentTurnRequest | null = null;
    const h = createHarness({
      modelId: "claude-sonnet-4-5",
      plugins: {
        "dev-suite": {
          id: "pkg-dev",
          slug: "dev-suite",
          itemType: "bundle",
          canonicalKey: "bundle.dev-suite",
          title: "개발 스위트",
          description: "13개 스킬 패키지",
          mcpUrl: null,
          skills,
          mcpServers: [],
          agentConnectable: true,
          installed: true,
        },
      },
      onStreamTurn: (req) => {
        capturedRequest = req;
      },
    });

    await h.service.equipBotItem(adminPrincipal, h.bot.id, {
      itemType: "bundle",
      slug: "dev-suite",
      permissionMode: "read_only",
    });

    const thread = await h.service.createThread(adminPrincipal, { profileId: h.bot.id });
    const prepared = await h.service.prepareStreamContext(adminPrincipal, thread.id);
    await h.service.streamTurn(adminPrincipal, prepared, "코드 리뷰 규칙 알려줘", {
      onEvent: () => undefined,
    });

    expect(capturedRequest).not.toBeNull();
    const instructions = capturedRequest!.instructions;
    for (let i = 1; i <= 13; i++) {
      expect(instructions).toContain(`slug: skill-${i}`);
      expect(instructions).toContain("pluginSlug: dev-suite");
      expect(instructions).toContain(`역할 ${i} 안내 설명`);
    }
    expect(instructions).not.toContain("본문 상세");

    const getSkillTool = capturedRequest!.tools.find((t) => t.name === "catalog_get_skill")!;
    const detail = (await getSkillTool.execute({
      pluginSlug: "dev-suite",
      skillSlug: "skill-3",
    })) as { contentBody: string; files: string[] };
    expect(detail.contentBody).toBe("# skill-3 본문 상세");
    expect(detail.files).toEqual(["references/guide.md"]);
    expect(h.getPluginSkillDetailSpy).toHaveBeenCalledWith("dev-suite", "skill-3", adminPrincipal);

    const refFile = (await getSkillTool.execute({
      pluginSlug: "dev-suite",
      skillSlug: "skill-3",
      relPath: "references/guide.md",
    })) as { content: string };
    expect(refFile.content).toBe("dev-suite/skill-3/references/guide.md 파일 내용");
    expect(h.getPluginSkillFileSpy).toHaveBeenCalledWith(
      "dev-suite",
      "skill-3",
      "references/guide.md",
      adminPrincipal,
    );

    const legacy = (await getSkillTool.execute({ slug: "legacy-solo" })) as { contentBody: string };
    expect(legacy.contentBody).toBe("# 레거시 본문");
    expect(h.getSkillDetailSpy).toHaveBeenCalledWith("legacy-solo", adminPrincipal);
  });

  it("getBotContextBudget은 선택 모델(200K/1M/discovered) 기준으로 2트랙 예산과 연결 플러그인 요약을 반환한다", async () => {
    const devPlugin: ResolvedPluginInfo = {
      id: "pkg-1",
      slug: "dev-suite",
      itemType: "bundle",
      canonicalKey: "bundle.dev-suite",
      title: "개발 스위트",
      description: "스킬 + MCP 패키지",
      mcpUrl: "https://mcp.example.org/dev",
      capabilities: ["skill", "mcp"],
      hasSkill: true,
      skills: [
        {
          slug: "api-guide",
          title: "API 가이드",
          description: "설계 규칙",
          runtime: "universal",
          requires: ["none"],
          deliveryHint: "agents_routed",
          descriptionTokenEstimate: 120,
          bodyTokenEstimate: 800,
          fileCount: 2,
        },
      ],
      mcpServers: [
        {
          serverKey: "default",
          title: "개발 MCP",
          transport: "http",
          mcpUrl: "https://mcp.example.org/dev",
          headers: {},
          cachedToolCount: 3,
          cachedToolsTokenEstimate: 1_500,
          cachedTools: [],
          toolsSyncedAt: fixedNow.toISOString(),
        },
      ],
      agentConnectable: true,
      installed: true,
    };

    const h200k = createHarness({ modelId: "claude-sonnet-4-5", plugins: { "dev-suite": devPlugin } });
    await h200k.service.equipBotItem(adminPrincipal, h200k.bot.id, {
      itemType: "bundle",
      slug: "dev-suite",
    });
    const budget200k = await h200k.service.getBotContextBudget(adminPrincipal, h200k.bot.id);
    expect(budget200k.contextWindowTokens).toBe(200_000);
    expect(budget200k.contextWindowLabel).toBe("200K");
    expect(budget200k.track1.budgetTokens).toBe(10_000);
    expect(budget200k.track2.budgetTokens).toBe(24_000);
    expect(budget200k.groups.skills.totalTokens).toBe(120);
    expect(budget200k.groups.mcpTools.totalTokens).toBe(1_500);
    expect(budget200k.connectedPlugins[0]).toMatchObject({
      slug: "dev-suite",
      totalPreloadTokens: 1_620,
      mcpToolCount: 3,
      skillCount: 1,
    });

    const h1m = createHarness({ modelId: "gemini-2.5-pro", plugins: { "dev-suite": devPlugin } });
    const budget1m = await h1m.service.getBotContextBudget(adminPrincipal, h1m.bot.id);
    expect(budget1m.contextWindowTokens).toBe(1_000_000);
    expect(budget1m.contextWindowLabel).toBe("1M");
    expect(budget1m.track1.budgetTokens).toBe(20_000);
    expect(budget1m.track2.budgetTokens).toBe(32_000);

    const hDiscovered = createHarness({
      modelId: "custom-model",
      discoveredContextWindow: 300_000,
      plugins: {},
    });
    const budgetDiscovered = await hDiscovered.service.getBotContextBudget(
      adminPrincipal,
      hDiscovered.bot.id,
    );
    expect(budgetDiscovered.contextWindowSource).toBe("discovered");
    expect(budgetDiscovered.contextWindowTokens).toBe(300_000);
    expect(budgetDiscovered.track1.budgetTokens).toBe(15_000);
    expect(budgetDiscovered.track2.budgetTokens).toBe(32_000);
  });

  it("24시간 경과 MCP 캐시는 비동기로 보정하고, 실패 시 대화 응답을 막지 않는다", async () => {
    const staleSyncedAt = new Date(fixedNow.getTime() - 25 * 60 * 60 * 1000).toISOString();
    const h = createHarness({
      modelId: "claude-sonnet-4-5",
      plugins: {
        "stale-mcp": {
          id: "mcp-stale-id",
          slug: "stale-mcp",
          itemType: "mcp",
          canonicalKey: "mcp.stale-mcp",
          title: "오래된 MCP",
          mcpUrl: "https://stale.example.org/mcp",
          mcpServers: [
            {
              serverKey: "default",
              title: "오래된 MCP",
              transport: "http",
              mcpUrl: "https://stale.example.org/mcp",
              headers: {},
              cachedToolCount: 1,
              cachedToolsTokenEstimate: 100,
              cachedTools: [{ name: "list_items", description: "목록", tokenEstimate: 100 }],
              toolsSyncedAt: staleSyncedAt,
            },
          ],
          agentConnectable: true,
          installed: true,
        },
      },
      mcpTools: [
        {
          name: "stale_list_items",
          rawName: "list_items",
          targetCanonicalKey: "mcp.stale-mcp",
          description: "최신 항목 목록",
        },
      ],
      updateCacheImpl: async () => {
        throw new Error("background cache failure");
      },
    });

    await h.service.equipBotItem(adminPrincipal, h.bot.id, {
      itemType: "mcp",
      slug: "stale-mcp",
    });

    const thread = await h.service.createThread(adminPrincipal, { profileId: h.bot.id });
    const prepared = await h.service.prepareStreamContext(adminPrincipal, thread.id);
    const events: string[] = [];
    await h.service.streamTurn(adminPrincipal, prepared, "목록 보여줘", {
      onEvent: (name) => events.push(name),
    });

    await Promise.resolve();
    expect(events).toContain("done");
    expect(h.updateCacheSpy).toHaveBeenCalledTimes(1);
    expect(h.updateCacheSpy).toHaveBeenCalledWith(
      "mcp-stale-id",
      "default",
      expect.objectContaining({
        toolCount: 1,
        syncedAt: fixedNow,
      }),
    );
  });

  it("MCP 도구 토큰이 W×10%를 초과하면 search_plugin_tools · call_plugin_tool 메타 도구로 자동 전환된다", async () => {
    const execSpy = vi.fn(async (args: Record<string, unknown>) => ({ found: args.q }));
    const hugeSchema = {
      type: "object",
      properties: {
        q: { type: "string", description: "x".repeat(55_000) },
      },
    };
    let capturedRequest: AgentTurnRequest | null = null;

    const h = createHarness({
      modelId: "unknown-128k-model", // W = 128,000 -> 10% = 12,800
      plugins: {
        "big-mcp": {
          id: "mcp-big-id",
          slug: "big-mcp",
          itemType: "mcp",
          canonicalKey: "mcp.big-mcp",
          title: "대형 MCP",
          mcpUrl: "https://big.example.org/mcp",
          mcpServers: [
            {
              serverKey: "crm",
              title: "CRM 서버",
              transport: "http",
              mcpUrl: "https://big.example.org/mcp",
              headers: {},
              cachedToolCount: 1,
              cachedToolsTokenEstimate: 14_000,
              cachedTools: [{ name: "find_customer", description: "고객 조회", tokenEstimate: 14_000 }],
              toolsSyncedAt: fixedNow.toISOString(),
            },
          ],
          agentConnectable: true,
          installed: true,
        },
      },
      mcpTools: [
        {
          name: "big_find_customer",
          rawName: "find_customer",
          targetCanonicalKey: "mcp.big-mcp",
          description: "고객을 검색합니다.",
          inputJsonSchema: hugeSchema,
          execute: execSpy,
        },
      ],
      onStreamTurn: (req) => {
        capturedRequest = req;
      },
    });

    await h.service.equipBotItem(adminPrincipal, h.bot.id, {
      itemType: "mcp",
      slug: "big-mcp",
    });

    const thread = await h.service.createThread(adminPrincipal, { profileId: h.bot.id });
    const prepared = await h.service.prepareStreamContext(adminPrincipal, thread.id);
    await h.service.streamTurn(adminPrincipal, prepared, "고객 찾아줘", {
      onEvent: () => undefined,
    });

    expect(capturedRequest).not.toBeNull();
    const toolNames = capturedRequest!.tools.map((t) => t.name);
    expect(toolNames).not.toContain("big_find_customer");
    expect(toolNames).toContain("search_plugin_tools");
    expect(toolNames).toContain("call_plugin_tool");
    expect(capturedRequest!.instructions).toContain("Tool Search");

    const searchTool = capturedRequest!.tools.find((t) => t.name === "search_plugin_tools")!;
    const searchRes = (await searchTool.execute({ query: "고객" })) as {
      matchedCount: number;
      tools: Array<{ serverKey: string; rawName: string }>;
    };
    expect(searchRes.matchedCount).toBe(1);
    expect(searchRes.tools[0]).toMatchObject({ serverKey: "crm", rawName: "find_customer" });

    const callTool = capturedRequest!.tools.find((t) => t.name === "call_plugin_tool")!;
    const callRes = await callTool.execute({
      serverKey: "crm",
      toolName: "find_customer",
      args: { q: "acme" },
    });
    expect(callRes).toEqual({ found: "acme" });
    expect(execSpy).toHaveBeenCalledWith({ q: "acme" });
  });
});
