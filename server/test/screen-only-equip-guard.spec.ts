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

describe("ADR-0018 Slice 2: 화면 전용 플러그인 연결 422 차단 및 inputTokenLimit 수집", () => {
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

  it("화면 전용 플러그인은 equipBotItem과 updatePluginAgentBinding(enabled=true)에서 422 EQUIPMENT_UNSUPPORTED로 거부된다", async () => {
    const h = createHarness({
      "screen-only": {
        id: "app-screen",
        slug: "screen-only",
        itemType: "app",
        canonicalKey: "app.screen-only",
        title: "화면 전용 앱",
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
        slug: "screen-only",
      }),
    ).rejects.toMatchObject({
      constructor: BusinessException,
      errorCode: { code: "ASSISTANT_EQUIPMENT_UNSUPPORTED", httpStatus: 422 },
    });

    await expect(
      h.bindingService.updatePluginAgentBinding("screen-only", h.bot.id, {
        itemType: "app",
        enabled: true,
      }),
    ).rejects.toMatchObject({
      constructor: BusinessException,
      errorCode: { code: "ASSISTANT_EQUIPMENT_UNSUPPORTED", httpStatus: 422 },
    });

    // 레거시 바인딩의 비활성 해제(enabled=false)는 허용된다.
    const disabled = await h.bindingService.updatePluginAgentBinding("screen-only", h.bot.id, {
      itemType: "app",
      enabled: false,
    });
    expect(disabled.enabled).toBe(false);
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
