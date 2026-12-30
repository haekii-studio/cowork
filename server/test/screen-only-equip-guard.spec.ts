import { describe, expect, it, vi } from "vitest";
import { getEnv } from "../src/shared/config/env";
import { BusinessException } from "../src/shared/error/business-exception";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { encryptSecret } from "../src/shared/security/secret-box";
import { AssistantToolBuilder } from "../src/modules/assistant/application/chat/assistant-tool.builder";
import { AssistantService } from "../src/modules/assistant/application/chat/assistant.service";
import type { AssistantQuery } from "../src/modules/assistant/application/assistant.query";
import { PluginBindingService } from "../src/modules/assistant/application/plugin-binding/plugin-binding.service";
import type { AgentRuntimePort } from "../src/modules/assistant/domain/agent-runtime.port";
import type {
  AssistantRepository,
  StoredAssistantEquipment,
} from "../src/modules/assistant/domain/assistant.repository";
import type { ExternalMcpClientPort } from "../src/modules/assistant/domain/external-mcp-client.port";
import { AssistantProfile } from "../src/modules/assistant/domain/profile/assistant-profile";
import { LlmProvider } from "../src/modules/assistant/domain/provider/llm-provider";
import type { LlmProviderRepository } from "../src/modules/assistant/domain/provider/llm-provider.repository";
import { LlmModelDiscoveryClient } from "../src/modules/assistant/infrastructure/llm-model-discovery.client";
import type { CatalogFacade, ResolvedPluginInfo } from "../src/modules/catalog";
import type { FeedFacade } from "../src/modules/feed";
import type { AuthPrincipal } from "../src/modules/identity";
import type { OntologyFacade } from "../src/modules/ontology";

describe("ADR-0020: 기능 0개 플러그인 422 차단·역량 기반 자격 분리·inputTokenLimit 수집", () => {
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

  function createHarness(plugins: Record<string, ResolvedPluginInfo>) {
    const env = getEnv();
    const provider = LlmProvider.create({
      id: "00000000-0000-4000-8000-000000000901",
      name: "Anthropic",
      providerType: "anthropic",
      defaultModel: "claude-sonnet-4-5",
      apiKeyEncrypted: encryptSecret(
        "dummy-key-1234567890",
        env.COWORK_SECRET_KEY ?? env.SESSION_SECRET,
      ),
      apiKeyHint: "dumm...7890",
      isDefault: true,
      enabled: true,
      createdBy: adminPrincipal.userId,
      now: fixedNow,
    });

    const bot = AssistantProfile.createBot({
      id: "00000000-0000-4000-8000-000000000201",
      scope: "org",
      ownerUserId: adminPrincipal.userId,
      name: "디자인 봇",
      now: fixedNow,
    });

    const equipments: StoredAssistantEquipment[] = [];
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
      findThreadById: async () => null,
      saveThread: async () => undefined,
      listThreadMessages: async () => [],
      getNextMessageSeq: async () => 1,
      appendMessage: async () => undefined,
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

    const catalog = {
      resolvePluginBySlug: vi.fn(async (slug: string) => plugins[slug] ?? null),
      getSkillDetail: vi.fn(async () => null),
      getMcpByKey: vi.fn(async () => null),
    } as unknown as CatalogFacade;

    const ontology = {
      getPinnedSummary: vi.fn(async () => ({
        asOf: fixedNow.toISOString(),
        markdown: "",
        items: [],
        totalPinnedCount: 0,
        truncated: false,
      })),
    } as unknown as OntologyFacade;

    const toolBuilder = new AssistantToolBuilder(
      ontology,
      catalog,
      {} as FeedFacade,
      repo,
      tx,
      clock,
    );

    const assistantService = new AssistantService(
      repo,
      {} as AssistantQuery,
      providerRepo,
      {} as AgentRuntimePort,
      {} as ExternalMcpClientPort,
      toolBuilder,
      ontology,
      catalog,
      {} as FeedFacade,
      tx,
      clock,
    );

    const bindingService = new PluginBindingService(repo, catalog, tx, clock);

    return { assistantService, bindingService, bot, equipments };
  }

  it("스킬·MCP가 모두 0개인 플러그인은 equipBotItem과 updatePluginAgentBinding(enabled=true)에서 422로 거부되며 화면 전용 용어를 쓰지 않는다", async () => {
    const h = createHarness({
      "no-func-app": {
        id: "app-empty",
        slug: "no-func-app",
        itemType: "app",
        canonicalKey: "app.no-func-app",
        title: "UI 앱",
        launchUrl: "https://screen.example.org/",
        mcpUrl: null,
        capabilities: ["ui"],
        hasSkill: false,
        skills: [],
        mcpServers: [],
        agentConnectable: false,
        installed: true,
      },
    });

    await expect(
      h.assistantService.equipBotItem(adminPrincipal, h.bot.id, {
        itemType: "app",
        slug: "no-func-app",
      }),
    ).rejects.toMatchObject({
      constructor: BusinessException,
      errorCode: { code: "ASSISTANT_EQUIPMENT_UNSUPPORTED", httpStatus: 422 },
      message:
        "등록된 스킬이나 원격 MCP가 없어 에이전트에 연결할 수 없습니다. 구성 요소에서 스킬이나 MCP를 추가해 보세요.",
    });

    await expect(
      h.bindingService.updatePluginAgentBinding("no-func-app", h.bot.id, {
        itemType: "app",
        enabled: true,
      }),
    ).rejects.toMatchObject({
      constructor: BusinessException,
      errorCode: { code: "ASSISTANT_EQUIPMENT_UNSUPPORTED", httpStatus: 422 },
      message:
        "등록된 스킬이나 원격 MCP가 없어 에이전트에 연결할 수 없습니다. 구성 요소에서 스킬이나 MCP를 추가해 보세요.",
    });

    // 레거시 바인딩의 비활성 해제(enabled=false)는 허용된다.
    const disabled = await h.bindingService.updatePluginAgentBinding("no-func-app", h.bot.id, {
      itemType: "app",
      enabled: false,
    });
    expect(disabled.enabled).toBe(false);
  });

  it("workspace 전용 스킬만 있어도 연결은 허용되고, 혼합 requires 패키지는 자격 충족 스킬만 선로드·예산 합산되며 MCP 추가 시 자동 활성화된다", async () => {
    const h = createHarness({
      "mixed-pack": {
        id: "pkg-mixed",
        slug: "mixed-pack",
        itemType: "bundle",
        canonicalKey: "bundle.mixed-pack",
        title: "혼합 패키지",
        description: "지식 + 로컬 + MCP 스킬 혼합",
        mcpUrl: null,
        capabilities: ["skill"],
        hasSkill: true,
        skills: [
          {
            slug: "erd-to-ddd",
            title: "ERD 설계",
            description: "순수 지식 스킬",
            runtime: "universal",
            requires: ["none"],
            deliveryHint: "skill",
            descriptionTokenEstimate: 20,
            bodyTokenEstimate: 200,
            fileCount: 0,
          },
          {
            slug: "vibe",
            title: "바이브 코딩",
            description: "로컬 파일·셸·Git 필요",
            runtime: "workspace",
            requires: ["filesystem", "shell", "git"],
            deliveryHint: "skill",
            descriptionTokenEstimate: 30,
            bodyTokenEstimate: 300,
            fileCount: 0,
          },
          {
            slug: "cloudflare-site-connect",
            title: "클라우드플레어 연결",
            description: "Cloudflare MCP 필요",
            runtime: "workspace",
            requires: ["mcp:cloudflare"],
            deliveryHint: "skill",
            descriptionTokenEstimate: 40,
            bodyTokenEstimate: 400,
            fileCount: 0,
          },
        ],
        mcpServers: [],
        agentConnectable: true,
        installed: true,
      },
      cloudflare: {
        id: "mcp-cf",
        slug: "cloudflare",
        itemType: "mcp",
        canonicalKey: "mcp.cloudflare",
        title: "Cloudflare MCP",
        mcpUrl: "https://cf-mcp.example.org/mcp",
        capabilities: ["mcp"],
        hasSkill: false,
        skills: [],
        mcpServers: [
          {
            serverKey: "cloudflare",
            title: "Cloudflare MCP",
            transport: "http",
            mcpUrl: "https://cf-mcp.example.org/mcp",
            headers: {},
            cachedToolCount: 2,
            cachedToolsTokenEstimate: 100,
            cachedTools: [],
            toolsSyncedAt: fixedNow.toISOString(),
          },
        ],
        agentConnectable: true,
        installed: true,
      },
    });

    await h.assistantService.equipBotItem(adminPrincipal, h.bot.id, {
      itemType: "bundle",
      slug: "mixed-pack",
    });

    const bindingsBefore = await h.bindingService.listPluginAgents(adminPrincipal, "mixed-pack", "bundle");
    expect(bindingsBefore.agentConnectable).toBe(true);
    expect(bindingsBefore.hasSkill).toBe(true);
    expect(bindingsBefore.hasMcp).toBe(false);
    expect(bindingsBefore.agents[0]).toMatchObject({
      agentCapabilities: ["cowork-core"],
      eligibleSkillCount: 1,
      totalSkillCount: 3,
      ineligibleSkills: [
        {
          slug: "vibe",
          title: "바이브 코딩",
          requires: ["filesystem", "git", "shell"],
          missing: ["filesystem", "git", "shell"],
        },
        {
          slug: "cloudflare-site-connect",
          title: "클라우드플레어 연결",
          requires: ["mcp:cloudflare"],
          missing: ["mcp:cloudflare"],
        },
      ],
    });

    const runBefore = await (
      h.assistantService as unknown as {
        resolveEquipmentsForRun: (
          items: ReadonlyArray<StoredAssistantEquipment>,
          principal: AuthPrincipal,
        ) => Promise<{ equippedSkills: Array<{ slug: string }> }>;
      }
    ).resolveEquipmentsForRun(h.equipments, adminPrincipal);
    expect(runBefore.equippedSkills.map((s) => s.slug)).toEqual(["erd-to-ddd"]);

    const budgetBefore = await h.assistantService.getBotContextBudget(adminPrincipal, h.bot.id);
    expect(budgetBefore.groups.skills.totalTokens).toBe(20);

    // Cloudflare 원격 MCP를 연결하면 재연결 없이 cloudflare-site-connect가 자동 활성화된다.
    await h.assistantService.equipBotItem(adminPrincipal, h.bot.id, {
      itemType: "mcp",
      slug: "cloudflare",
    });

    const bindingsAfter = await h.bindingService.listPluginAgents(adminPrincipal, "mixed-pack", "bundle");
    expect(bindingsAfter.agents[0]).toMatchObject({
      agentCapabilities: ["cowork-core", "mcp:cloudflare"],
      eligibleSkillCount: 2,
      totalSkillCount: 3,
    });
    expect(bindingsAfter.agents[0]?.ineligibleSkills.map((s) => s.slug)).toEqual(["vibe"]);

    const runAfter = await (
      h.assistantService as unknown as {
        resolveEquipmentsForRun: (
          items: ReadonlyArray<StoredAssistantEquipment>,
          principal: AuthPrincipal,
        ) => Promise<{ equippedSkills: Array<{ slug: string }> }>;
      }
    ).resolveEquipmentsForRun(h.equipments, adminPrincipal);
    expect(runAfter.equippedSkills.map((s) => s.slug)).toEqual([
      "erd-to-ddd",
      "cloudflare-site-connect",
    ]);

    const budgetAfter = await h.assistantService.getBotContextBudget(adminPrincipal, h.bot.id);
    expect(budgetAfter.groups.skills.totalTokens).toBe(60);
    expect(budgetAfter.groups.mcpTools.totalTokens).toBe(100);
  });

  it("화면 + 스킬 조합 플러그인은 정상 연결되고, launchUrl 메타를 스킬 요약에 담아 반환한다", async () => {
    const h = createHarness({
      "ui-and-skill": {
        id: "app-combo",
        slug: "ui-and-skill",
        itemType: "app",
        canonicalKey: "app.ui-and-skill",
        title: "디자인 시스템",
        description: "토큰과 UI 가이드",
        launchUrl: "https://ui.example.org/",
        mcpUrl: null,
        capabilities: ["ui", "skill"],
        hasSkill: true,
        skills: [
          {
            slug: "design-tokens",
            title: "디자인 토큰",
            description: "토큰 사용 기준",
            runtime: "universal",
            requires: ["none"],
            deliveryHint: "skill",
            descriptionTokenEstimate: 18,
            bodyTokenEstimate: 400,
            fileCount: 2,
          },
        ],
        mcpServers: [],
        agentConnectable: true,
        installed: true,
      },
    });

    const equipped = await h.assistantService.equipBotItem(adminPrincipal, h.bot.id, {
      itemType: "app",
      slug: "ui-and-skill",
      permissionMode: "read_only",
    });
    expect(equipped.equipments).toHaveLength(1);
    expect(equipped.equipments[0]).toMatchObject({
      canonicalKey: "app.ui-and-skill",
      permissionMode: "read_only",
      enabled: true,
    });

    const resolved = await (
      h.assistantService as unknown as {
        resolveEquipmentsForRun: (
          items: ReadonlyArray<StoredAssistantEquipment>,
          principal: AuthPrincipal,
        ) => Promise<{
          equippedSkills: Array<{
            pluginSlug?: string;
            slug: string;
            launchUrl?: string | null;
          }>;
          equippedApps: unknown[];
        }>;
      }
    ).resolveEquipmentsForRun(h.equipments, adminPrincipal);

    expect(resolved.equippedApps).toEqual([]);
    expect(resolved.equippedSkills).toHaveLength(1);
    expect(resolved.equippedSkills[0]).toMatchObject({
      pluginSlug: "ui-and-skill",
      slug: "design-tokens",
      launchUrl: "https://ui.example.org/",
    });
  });

  it("LlmModelDiscoveryClient는 Google inputTokenLimit을 contextWindowTokens로 수집하고 미제공 모델은 생략한다", async () => {
    const client = new LlmModelDiscoveryClient();
    const models = await client.discoverModels({
      providerType: "google",
      apiKey: "test-key",
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            models: [
              {
                name: "models/gemini-2.5-pro",
                displayName: "Gemini 2.5 Pro",
                supportedGenerationMethods: ["generateContent"],
                inputTokenLimit: 1_048_576,
              },
              {
                name: "models/gemini-2.0-flash",
                displayName: "Gemini 2.0 Flash",
                supportedGenerationMethods: ["generateContent"],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )) as unknown as typeof fetch,
    });

    expect(models.find((m) => m.id === "gemini-2.5-pro")?.contextWindowTokens).toBe(1_048_576);
    expect("contextWindowTokens" in models.find((m) => m.id === "gemini-2.0-flash")!).toBe(false);

    client.setCached("prov-1", models, fixedNow.getTime());
    expect(client.findCachedContextWindow("prov-1", "gemini-2.5-pro", fixedNow.getTime())).toBe(
      1_048_576,
    );
    expect(client.findCachedContextWindow("prov-1", "gemini-2.0-flash", fixedNow.getTime())).toBeNull();
  });
});
