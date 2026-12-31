import crypto from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { withPublicIdRetry } from "../../../../shared/domain/public-id";
import {
  estimateMcpToolTokens,
  estimateTextTokens,
} from "../../../../shared/domain/token-estimate";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { decryptSecret } from "../../../../shared/security/secret-box";
import { AUDIT_FACADE_TOKEN, type AuditFacade } from "../../../audit";
import {
  CATALOG_FACADE_TOKEN,
  SkillEligibilityPolicy,
  type CatalogFacade,
  type CatalogItemDetail,
  type CatalogRuntime,
  type ResolvedPluginInfo,
} from "../../../catalog";
import { FEED_FACADE_TOKEN, type FeedFacade } from "../../../feed";
import {
  IDENTITY_FACADE_TOKEN,
  type AuthPrincipal,
  type IdentityFacade,
} from "../../../identity";
import {
  NOTIFICATIONS_FACADE_TOKEN,
  type NotificationsFacade,
} from "../../../notifications";
import { ONTOLOGY_FACADE_TOKEN, type OntologyFacade } from "../../../ontology";
import {
  BOT_LIFECYCLE_REGISTRY_TOKEN,
  type AssistantEquipmentType,
  type AssistantMemoryCategory,
  type AssistantPermissionMode,
  type AssistantToolCallRecord,
  type BotSummary,
  type BotTurnInput,
  type BotTurnResult,
  type LlmProviderType,
  type RoomMemorySummary,
  type SystemAgentsBundle,
} from "../../assistant.facade";
import type { BotLifecycleRegistry } from "../../bot-lifecycle.registry";
import {
  AGENT_RUNTIME_PORT,
  type AgentExternalWorkerConfig,
  type AgentLlmConfig,
  type AgentRuntimePort,
  type AgentRuntimeTool,
} from "../../domain/agent-runtime.port";
import { ASSISTANT_REPOSITORY, type AssistantRepository } from "../../domain/assistant.repository";
import {
  ContextBudgetPolicy,
  type EquippedSkillSummary,
} from "../../domain/context-budget.policy";
import {
  EXTERNAL_MCP_CLIENT_PORT,
  type ExternalMcpClientPort,
  type RemoteMcpSession,
  type RemoteMcpTarget,
} from "../../domain/external-mcp-client.port";
import { AssistantMemory } from "../../domain/memory/assistant-memory";
import { AssistantProfile } from "../../domain/profile/assistant-profile";
import { SystemAgentsPolicy } from "../../domain/profile/system-agents.policy";
import {
  LLM_PROVIDER_REPOSITORY,
  type LlmProviderRepository,
} from "../../domain/provider/llm-provider.repository";
import { AssistantApproval } from "../../domain/thread/assistant-approval";
import { AssistantThread } from "../../domain/thread/assistant-thread";
import { UsageCostPolicy } from "../../domain/usage-cost.policy";
import { LlmModelDiscoveryClient } from "../../infrastructure/llm-model-discovery.client";
import { AssistantErrorCode } from "../assistant.error-code";
import { ASSISTANT_QUERY, type AssistantQuery } from "../assistant.query";
import type {
  ActiveLlmStatusView,
  AgentContextBudgetView,
  AssistantApprovalView,
  AssistantEquipmentView,
  AssistantMemoryView,
  AssistantMessageView,
  AssistantProfileView,
  AssistantThreadDetailView,
  AssistantThreadSummaryView,
  BotStatsView,
  ContextBudgetConnectedPluginView,
  ContextBudgetItemView,
  RunRoutineResultView,
} from "../assistant.views";
import { AssistantToolBuilder } from "./assistant-tool.builder";
import type {
  CreateBotRequest,
  CreateMemoryRequest,
  CreateThreadRequest,
  DecideApprovalRequest,
  EquipCatalogItemRequest,
  UpdateAssistantProfileRequest,
} from "./assistant.requests";

@Injectable()
export class AssistantService {
  constructor(
    @Inject(ASSISTANT_REPOSITORY) private readonly repo: AssistantRepository,
    @Inject(ASSISTANT_QUERY) private readonly query: AssistantQuery,
    @Inject(LLM_PROVIDER_REPOSITORY) private readonly providerRepo: LlmProviderRepository,
    @Inject(AGENT_RUNTIME_PORT) private readonly runtime: AgentRuntimePort,
    @Inject(EXTERNAL_MCP_CLIENT_PORT) private readonly mcpClient: ExternalMcpClientPort,
    @Inject(AssistantToolBuilder) private readonly toolBuilder: AssistantToolBuilder,
    @Inject(ONTOLOGY_FACADE_TOKEN) private readonly ontology: OntologyFacade,
    @Inject(CATALOG_FACADE_TOKEN) private readonly catalog: CatalogFacade,
    @Inject(FEED_FACADE_TOKEN) private readonly feed: FeedFacade,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Optional() @Inject(IDENTITY_FACADE_TOKEN) private readonly identity?: IdentityFacade,
    @Optional()
    @Inject(NOTIFICATIONS_FACADE_TOKEN)
    private readonly notifications?: NotificationsFacade,
    @Optional()
    @Inject(BOT_LIFECYCLE_REGISTRY_TOKEN)
    private readonly botLifecycle?: BotLifecycleRegistry,
    @Optional() @Inject(AUDIT_FACADE_TOKEN) private readonly audit?: AuditFacade,
    @Optional()
    @Inject(LlmModelDiscoveryClient)
    private readonly modelDiscovery?: LlmModelDiscoveryClient,
  ) {}

  async listBots(principal: AuthPrincipal): Promise<AssistantProfileView[]> {
    // 서버 에이전트는 관리자가 직접 등록한 조직/팀 에이전트로 일원화하고 personal 봇 자동 생성을 중단합니다.
    const { profiles, providers, pendingCount, equipmentsByProfile, memoryCounts } =
      await this.tx.inReadTx(async () => {
        const accessible = (await this.repo.listAccessibleProfiles(principal.userId)).filter(
          (p) => p.scope !== "personal",
        );
        const activeProviders = await this.providerRepo.listActive();
        const pending = await this.repo.countPendingApprovals(principal.userId);
        const eqMap = await this.repo.listEquipmentsByProfileIds(accessible.map((p) => p.id));
        const memCounts = await this.repo.countMemoriesByProfiles({
          profiles: accessible.map((p) => ({
            id: p.id,
            scope: p.scope,
            includeLegacyUnscoped: false,
          })),
          ownerUserId: principal.userId,
        });
        return {
          profiles: accessible,
          providers: activeProviders,
          pendingCount: pending,
          equipmentsByProfile: eqMap,
          memoryCounts: memCounts,
        };
      });

    const hasBothSystemAgents =
      profiles.some((p) => SystemAgentsPolicy.isSystemHelper(p)) &&
      profiles.some((p) => SystemAgentsPolicy.isBuilderHelper(p));
    let resolvedProfiles = profiles;
    let resolvedEquipments = equipmentsByProfile;
    let resolvedMemoryCounts = memoryCounts;
    if (!hasBothSystemAgents && this.repo.ensureSystemProfileIfMissing) {
      const ensured = await this.ensureSystemAgents(principal.userId);
      if (ensured) {
        const reloaded = await this.tx.inReadTx(async () => {
          const accessible = (await this.repo.listAccessibleProfiles(principal.userId)).filter(
            (p) => p.scope !== "personal",
          );
          const eqMap = await this.repo.listEquipmentsByProfileIds(accessible.map((p) => p.id));
          const memCounts = await this.repo.countMemoriesByProfiles({
            profiles: accessible.map((p) => ({
              id: p.id,
              scope: p.scope,
              includeLegacyUnscoped: false,
            })),
            ownerUserId: principal.userId,
          });
          return { accessible, eqMap, memCounts };
        });
        resolvedProfiles = reloaded.accessible;
        resolvedEquipments = reloaded.eqMap;
        resolvedMemoryCounts = reloaded.memCounts;
      }
    }

    const catalogCache = new Map<string, Promise<CatalogItemDetail | null>>();
    const views: AssistantProfileView[] = [];
    for (const profile of resolvedProfiles) {
      views.push(
        await this.buildProfileView(profile, principal, providers, pendingCount, {
          equipments: resolvedEquipments.get(profile.id) ?? [],
          memoryCount: resolvedMemoryCounts.get(profile.id) ?? 0,
          catalogCache,
        }),
      );
    }
    return views;
  }

  async getBot(principal: AuthPrincipal, botId: string): Promise<AssistantProfileView> {
    const profile = await this.loadReadableBotOrThrow(principal, botId);
    const [providers, pendingCount] = await Promise.all([
      this.tx.inReadTx(() => this.providerRepo.listActive()),
      this.tx.inReadTx(() => this.repo.countPendingApprovals(principal.userId)),
    ]);
    return this.buildProfileView(profile, principal, providers, pendingCount);
  }

  async createBot(principal: AuthPrincipal, body: CreateBotRequest): Promise<AssistantProfileView> {
    if (body.scope === "personal") {
      const existingPersonal = await this.tx.inReadTx(() =>
        this.repo.findPersonalProfileByOwner(principal.userId),
      );
      if (existingPersonal) {
        throw new BusinessException(
          AssistantErrorCode.BOT_FORBIDDEN,
          "기본 에이전트는 사용자당 1개만 사용할 수 있습니다. 기존 기본 에이전트를 설정하거나 워크스페이스 에이전트를 추가해 주세요.",
        );
      }
    }

    if (body.scope === "org" && principal.role !== "owner" && principal.role !== "admin") {
      throw new BusinessException(
        AssistantErrorCode.BOT_FORBIDDEN,
        "워크스페이스 에이전트는 권한이 있는 관리자만 생성할 수 있습니다.",
      );
    }

    if (body.preferredProviderId) {
      const provider = await this.tx.inReadTx(() =>
        this.providerRepo.findById(body.preferredProviderId!),
      );
      if (!provider || !provider.enabled) {
        throw new BusinessException(AssistantErrorCode.PROVIDER_NOT_FOUND);
      }
    }

    const bot = await withPublicIdRetry((publicId) =>
      this.tx.inWriteTx(async () => {
        const created = AssistantProfile.createBot({
          id: crypto.randomUUID(),
          publicId,
          scope: body.scope,
          ownerUserId: principal.userId,
          name: body.name,
          description: body.description,
          avatarShape: body.avatarShape,
          avatarColor: body.avatarColor,
          avatarStyle: body.avatarStyle,
          avatarUrl: body.avatarUrl ?? null,
          avatarDominantColor: body.avatarDominantColor ?? null,
          handle: body.handle ?? null,
          engine: body.engine,
          acpEndpoint: body.acpEndpoint,
          thinkingLevel: body.thinkingLevel,
          invokeScope: body.invokeScope,
          coreConnections: body.coreConnections,
          disabledEquipmentKeys: body.disabledEquipmentKeys,
          systemInstructions: body.systemInstructions,
          preferredProviderId: body.preferredProviderId ?? null,
          preferredModel: body.preferredModel ?? null,
          routines: body.routines ?? [],
          isDefault: false,
          now: this.clock.now(),
        });
        await this.repo.saveProfile(created);
        return created;
      }),
    );

    return this.getBot(principal, bot.id);
  }

  async updateBot(
    principal: AuthPrincipal,
    botId: string,
    body: UpdateAssistantProfileRequest,
  ): Promise<AssistantProfileView> {
    const profile = await this.loadManageableBotOrThrow(principal, botId);
    if (body.preferredProviderId) {
      const provider = await this.tx.inReadTx(() =>
        this.providerRepo.findById(body.preferredProviderId!),
      );
      if (!provider || !provider.enabled) {
        throw new BusinessException(AssistantErrorCode.PROVIDER_NOT_FOUND);
      }
    }

    profile.update({
      name: body.name,
      description: body.description,
      avatarShape: body.avatarShape,
      avatarColor: body.avatarColor,
      avatarStyle: body.avatarStyle,
      avatarUrl: body.avatarUrl,
      avatarDominantColor: body.avatarDominantColor,
      handle: body.handle,
      engine: body.engine,
      acpEndpoint: body.acpEndpoint,
      thinkingLevel: body.thinkingLevel,
      invokeScope: body.invokeScope,
      coreConnections: body.coreConnections,
      disabledEquipmentKeys: body.disabledEquipmentKeys,
      routines: body.routines,
      systemInstructions: body.systemInstructions,
      preferredProviderId: body.preferredProviderId,
      preferredModel: body.preferredModel,
      now: this.clock.now(),
    });

    await this.tx.inWriteTx(async () => {
      await this.repo.saveProfile(profile);
    });

    return this.getBot(principal, profile.id);
  }

  async deleteBot(principal: AuthPrincipal, botId: string): Promise<void> {
    const profile = await this.loadManageableBotOrThrow(principal, botId);
    profile.softDelete(this.clock.now());
    await this.tx.inWriteTx(async () => {
      await this.repo.saveProfile(profile);
    });
    if (this.audit) {
      try {
        await this.audit.record({
          actorUserId: principal.userId,
          action: "assistant.bot.deleted",
          targetType: "assistant_profile",
          targetId: profile.id,
          metadata: {
            name: profile.name,
            handle: profile.handle,
            scope: profile.scope,
          },
        });
      } catch {
        // 감사 로그 기록 실패가 이미 완료된 에이전트 삭제 흐름을 깨뜨리지 않도록 격리합니다.
      }
    }
    await this.botLifecycle?.notifyDeleted({
      botId: profile.id,
      deletedByUserId: principal.userId,
    });
  }

  async getProfile(principal: AuthPrincipal): Promise<AssistantProfileView> {
    const profile = await this.ensurePersonalProfile(principal);
    const [providers, pendingCount] = await Promise.all([
      this.tx.inReadTx(() => this.providerRepo.listActive()),
      this.tx.inReadTx(() => this.repo.countPendingApprovals(principal.userId)),
    ]);
    return this.buildProfileView(profile, principal, providers, pendingCount);
  }

  async updateProfile(
    principal: AuthPrincipal,
    body: UpdateAssistantProfileRequest,
  ): Promise<AssistantProfileView> {
    const profile = await this.ensurePersonalProfile(principal);
    return this.updateBot(principal, profile.id, body);
  }

  async equipItem(
    principal: AuthPrincipal,
    body: EquipCatalogItemRequest,
  ): Promise<AssistantProfileView> {
    const profile = await this.ensurePersonalProfile(principal);
    return this.equipBotItem(principal, profile.id, body);
  }

  async equipBotItem(
    principal: AuthPrincipal,
    botId: string,
    body: EquipCatalogItemRequest,
  ): Promise<AssistantProfileView> {
    const profile = await this.loadManageableBotOrThrow(principal, botId);

    const plugin =
      typeof this.catalog.resolvePluginBySlug === "function"
        ? await this.catalog.resolvePluginBySlug(body.slug, body.itemType)
        : null;

    let targetItemType: AssistantEquipmentType = body.itemType;
    let targetCanonicalKey: string;

    if (plugin) {
      if (!AssistantService.isPluginConnectable(plugin)) {
        throw new BusinessException(
          AssistantErrorCode.EQUIPMENT_UNSUPPORTED,
          AssistantErrorCode.EQUIPMENT_UNSUPPORTED.defaultMessage,
        );
      }
      if (plugin.itemType === "app" && !plugin.installed) {
        throw new BusinessException(
          AssistantErrorCode.EQUIPMENT_UNSUPPORTED,
          "워크스페이스에 설치·승인된 플러그인만 에이전트에 연결할 수 있습니다.",
        );
      }
      if (plugin.itemType === "mcp" && !(plugin.mcpServers && plugin.mcpServers.length > 0)) {
        const mcpDetail =
          typeof this.catalog.getMcpByKey === "function"
            ? await this.catalog.getMcpByKey(plugin.canonicalKey, principal)
            : null;
        if (mcpDetail) {
          const transport = String(mcpDetail.spec.transport ?? "").toLowerCase();
          const url = typeof mcpDetail.spec.url === "string" ? mcpDetail.spec.url.trim() : "";
          if (mcpDetail.status !== "verified" || (transport !== "http" && transport !== "sse") || !url) {
            throw new BusinessException(AssistantErrorCode.EQUIPMENT_UNSUPPORTED);
          }
        }
      }
      targetItemType = plugin.itemType;
      targetCanonicalKey = plugin.canonicalKey;
    } else {
      let detail: CatalogItemDetail | null = null;
      if (body.itemType === "skill") {
        detail = await this.catalog.getSkillDetail(body.slug, principal);
      } else if (body.itemType === "mcp") {
        detail = await this.catalog.getMcpByKey(`mcp.${body.slug}`, principal);
      }

      if (!detail) {
        throw new BusinessException(AssistantErrorCode.EQUIPMENT_NOT_FOUND);
      }

      if (body.itemType === "mcp") {
        const transport = String(detail.spec.transport ?? "").toLowerCase();
        const url = typeof detail.spec.url === "string" ? detail.spec.url.trim() : "";
        if (detail.status !== "verified" || (transport !== "http" && transport !== "sse") || !url) {
          throw new BusinessException(AssistantErrorCode.EQUIPMENT_UNSUPPORTED);
        }
      }
      targetCanonicalKey = detail.canonicalKey;
    }

    await this.tx.inWriteTx(async () => {
      await this.repo.upsertEquipment({
        id: crypto.randomUUID(),
        profileId: profile.id,
        itemType: targetItemType,
        canonicalKey: targetCanonicalKey,
        permissionMode: body.permissionMode ?? "ask_write",
        now: this.clock.now(),
      });
    });

    return this.getBot(principal, profile.id);
  }

  async unequipItem(principal: AuthPrincipal, canonicalKey: string): Promise<AssistantProfileView> {
    const profile = await this.ensurePersonalProfile(principal);
    return this.unequipBotItem(principal, profile.id, canonicalKey);
  }

  async unequipBotItem(
    principal: AuthPrincipal,
    botId: string,
    canonicalKey: string,
  ): Promise<AssistantProfileView> {
    const profile = await this.loadManageableBotOrThrow(principal, botId);
    await this.tx.inWriteTx(async () => {
      await this.repo.removeEquipment(profile.id, canonicalKey.trim());
    });
    return this.getBot(principal, profile.id);
  }

  async listMemories(principal: AuthPrincipal): Promise<AssistantMemoryView[]> {
    const profile = await this.ensurePersonalProfile(principal);
    return this.listBotMemories(principal, profile.id);
  }

  async listBotMemories(principal: AuthPrincipal, botId: string): Promise<AssistantMemoryView[]> {
    const profile = await this.loadReadableBotOrThrow(principal, botId);
    return this.tx.inReadTx(() =>
      this.query.listMemoriesByProfile({
        profileId: profile.id,
        scope: profile.scope,
        ownerUserId: principal.userId,
        includeLegacyUnscoped: profile.scope === "personal" && profile.isDefault,
        limit: 100,
      }),
    );
  }

  async createMemory(
    principal: AuthPrincipal,
    body: CreateMemoryRequest,
  ): Promise<AssistantMemoryView> {
    const profile = await this.ensurePersonalProfile(principal);
    return this.createBotMemory(principal, profile.id, body);
  }

  async createBotMemory(
    principal: AuthPrincipal,
    botId: string,
    body: CreateMemoryRequest,
  ): Promise<AssistantMemoryView> {
    const profile = await this.loadManageableBotOrThrow(principal, botId);
    const memory = AssistantMemory.createForBot({
      id: crypto.randomUUID(),
      scope: profile.scope === "org" ? "org" : "personal",
      profileId: profile.id,
      ownerUserId: principal.userId,
      category: body.category,
      content: body.content,
      importance: body.importance,
      now: this.clock.now(),
    });
    await this.tx.inWriteTx(async () => {
      await this.repo.saveMemory(memory);
    });
    return {
      id: memory.id,
      profileId: memory.profileId,
      category: memory.category,
      content: memory.content,
      importance: memory.importance,
      sourceThreadId: memory.sourceThreadId,
      createdAt: memory.createdAt.toISOString(),
      updatedAt: memory.updatedAt.toISOString(),
    };
  }

  async deleteMemory(principal: AuthPrincipal, memoryId: string): Promise<void> {
    const memory = await this.tx.inReadTx(() => this.repo.findMemoryById(memoryId));
    if (!memory || !memory.canBeAccessedBy(principal.userId, principal.role)) {
      throw new BusinessException(AssistantErrorCode.MEMORY_NOT_FOUND);
    }
    memory.softDelete(this.clock.now());
    await this.tx.inWriteTx(async () => {
      await this.repo.saveMemory(memory);
    });
  }

  async getBotStats(principal: AuthPrincipal, botId: string): Promise<BotStatsView> {
    const profile = await this.loadReadableBotOrThrow(principal, botId);
    return this.tx.inReadTx(() =>
      this.query.getBotStats({
        profileId: profile.id,
        scope: profile.scope,
        ownerUserId: principal.userId,
        includeLegacyUnscoped: profile.scope === "personal" && profile.isDefault,
        now: this.clock.now(),
        windowDays: 30,
      }),
    );
  }

  async getBotContextBudget(
    principal: AuthPrincipal,
    botId: string,
  ): Promise<AgentContextBudgetView> {
    const profile = await this.loadReadableBotOrThrow(principal, botId);
    const [providers, equipments, memories, pinnedKnowledgeMarkdown] = await Promise.all([
      this.tx.inReadTx(() => this.providerRepo.listActive()),
      this.tx.inReadTx(() => this.repo.listEquipments(profile.id)),
      profile.coreConnections.memory !== false
        ? this.tx.inReadTx(() => this.loadRelevantMemories(profile, principal.userId, ""))
        : Promise.resolve([]),
      profile.coreConnections.knowledge !== false
        ? this.loadPinnedKnowledgeMarkdown()
        : Promise.resolve(""),
    ]);

    const activeLlm = this.resolveActiveLlmStatus(profile, providers);
    const windowInfo = this.resolveWindowForModel({
      providerId: activeLlm.providerId,
      modelId: activeLlm.model,
    });

    const instructionItems: ContextBudgetItemView[] = [];
    const customInstrTokens = estimateTextTokens(profile.systemInstructions);
    if (customInstrTokens > 0) {
      instructionItems.push({
        id: "system-instructions",
        label: "응답 지침",
        description: profile.systemInstructions.trim().slice(0, 120),
        tokens: customInstrTokens,
        enabled: true,
      });
    }
    const pinnedTokens =
      profile.coreConnections.knowledge !== false
        ? estimateTextTokens(pinnedKnowledgeMarkdown)
        : 0;
    if (pinnedTokens > 0) {
      instructionItems.push({
        id: "pinned-knowledge",
        label: "고정 지식베이스 요약",
        description: "레이어 1 고정 핵심 지식 요약 지도",
        tokens: pinnedTokens,
        enabled: true,
      });
    }
    const memoriesText = memories.map((m) => `- [${m.category}] ${m.content}`).join("\n");
    const memoryTokens =
      profile.coreConnections.memory !== false ? estimateTextTokens(memoriesText) : 0;
    if (memoryTokens > 0) {
      instructionItems.push({
        id: "memories",
        label: "장기 기억 요약",
        description: `상시 주입 기억 ${memories.length}건`,
        tokens: memoryTokens,
        enabled: true,
      });
    }
    const instructionsTotalTokens = instructionItems.reduce((sum, item) => sum + item.tokens, 0);

    const skillItems: ContextBudgetItemView[] = [];
    const mcpItems: ContextBudgetItemView[] = [];
    const connectedPlugins: ContextBudgetConnectedPluginView[] = [];
    let hasActiveRemoteMcp = false;

    const resolvedPlugins = await Promise.all(
      equipments.map(async (eq) => {
        const slug = eq.canonicalKey.replace(/^(skill|mcp|app|guide|bundle)\./, "");
        const plugin =
          typeof this.catalog.resolvePluginBySlug === "function"
            ? await this.catalog.resolvePluginBySlug(slug, eq.itemType)
            : null;
        return { eq, slug, plugin };
      }),
    );

    const equippedMcpRefs: string[] = [];
    for (const { eq, slug, plugin } of resolvedPlugins) {
      if (!eq.enabled) continue;
      if (plugin) {
        if (plugin.itemType === "app" && !plugin.installed) continue;
        equippedMcpRefs.push(...AssistantService.extractPluginMcpRefs(plugin));
      } else if (eq.itemType === "mcp") {
        equippedMcpRefs.push(slug);
      }
    }
    const baseAgentCaps = SkillEligibilityPolicy.buildAgentCapabilities({ equippedMcpRefs });

    for (const { eq, slug, plugin } of resolvedPlugins) {
      if (plugin) {
        const pluginAgentCaps = SkillEligibilityPolicy.buildAgentCapabilities({
          equippedMcpRefs,
          targetPluginMcpRefs: AssistantService.extractPluginMcpRefs(plugin),
        });
        const allSkills =
          plugin.skills !== undefined
            ? plugin.skills
            : plugin.hasSkill
              ? [
                  {
                    slug: plugin.slug,
                    title: plugin.title,
                    description: plugin.description ?? "",
                    runtime: undefined as CatalogRuntime | undefined,
                    requires: SkillEligibilityPolicy.parseRequiresFromFrontmatter(
                      plugin.contentBody,
                      undefined,
                      plugin.slug,
                    ),
                    descriptionTokenEstimate: estimateTextTokens(
                      `- ${plugin.slug} (${plugin.title}): ${plugin.description ?? ""}`,
                    ),
                  },
                ]
              : [];

        const evalCaps = eq.enabled ? baseAgentCaps : pluginAgentCaps;
        const compatibleSkills = allSkills.filter((s) =>
          AssistantService.isSkillEligibleForCaps(s, evalCaps),
        );

        const mcpServers =
          plugin.mcpServers && plugin.mcpServers.length > 0
            ? plugin.mcpServers
            : plugin.mcpUrl
              ? [
                  {
                    serverKey: "default",
                    title: plugin.title,
                    cachedToolCount: 0,
                    cachedToolsTokenEstimate: 0,
                    toolsSyncedAt: null as string | null,
                  },
                ]
              : [];

        const skillsTokenEstimate = compatibleSkills.reduce(
          (sum, s) => sum + s.descriptionTokenEstimate,
          0,
        );
        const mcpToolsTokenEstimate = mcpServers.reduce(
          (sum, m) => sum + m.cachedToolsTokenEstimate,
          0,
        );
        const mcpToolCount = mcpServers.reduce((sum, m) => sum + m.cachedToolCount, 0);
        const syncedDates = mcpServers
          .map((m) => m.toolsSyncedAt)
          .filter((d): d is string => Boolean(d))
          .sort();
        const toolsSyncedAt = syncedDates.length > 0 ? syncedDates[syncedDates.length - 1]! : null;
        const connectable = AssistantService.isPluginConnectable(plugin);

        connectedPlugins.push({
          id: eq.id,
          canonicalKey: eq.canonicalKey,
          slug: plugin.slug,
          itemType: eq.itemType,
          title: plugin.title,
          description: plugin.description ?? "",
          enabled: eq.enabled,
          permissionMode: eq.permissionMode,
          agentConnectable: connectable,
          skillCount: plugin.skills ? plugin.skills.length : allSkills.length,
          mcpServerCount: mcpServers.length,
          mcpToolCount,
          skillsTokenEstimate,
          mcpToolsTokenEstimate,
          totalPreloadTokens: skillsTokenEstimate + mcpToolsTokenEstimate,
          toolsSyncedAt,
          hasUi: Boolean(plugin.launchUrl || plugin.capabilities?.includes("ui")),
          hasSkill: Boolean(plugin.hasSkill || allSkills.length > 0),
          hasMcp: mcpServers.length > 0,
          updatedAt: eq.updatedAt.toISOString(),
        });

        if (eq.enabled && (plugin.itemType !== "app" || plugin.installed)) {
          for (const skill of compatibleSkills) {
            skillItems.push({
              id: `${plugin.canonicalKey}:skill:${skill.slug}`,
              label: skill.title,
              description: skill.description,
              tokens: skill.descriptionTokenEstimate,
              pluginSlug: plugin.slug,
              pluginTitle: plugin.title,
              skillSlug: skill.slug,
              enabled: true,
            });
          }
          for (const server of mcpServers) {
            hasActiveRemoteMcp = true;
            mcpItems.push({
              id: `${plugin.canonicalKey}:mcp:${server.serverKey}`,
              label: server.title,
              description:
                server.cachedToolCount > 0
                  ? `캐시된 도구 ${server.cachedToolCount}개`
                  : "도구 캐시 동기화 대기",
              tokens: server.cachedToolsTokenEstimate,
              pluginSlug: plugin.slug,
              pluginTitle: plugin.title,
              serverKey: server.serverKey,
              toolCount: server.cachedToolCount,
              enabled: true,
            });
          }
        }
        continue;
      }

      // 레거시 폴백 (resolvePluginBySlug가 null을 반환하는 경우)
      const fallbackDetail =
        eq.itemType === "skill"
          ? await this.catalog.getSkillDetail(slug, principal)
          : eq.itemType === "mcp"
            ? await this.catalog.getMcpByKey(eq.canonicalKey, principal)
            : null;
      const title = fallbackDetail?.title ?? eq.canonicalKey;
      const description = fallbackDetail?.description ?? "";
      const fallbackRequires = SkillEligibilityPolicy.parseRequiresFromFrontmatter(
        fallbackDetail?.contentBody,
        fallbackDetail?.runtime,
        slug,
      );
      const isSkill = eq.itemType === "skill";
      const isEligibleSkill =
        isSkill && SkillEligibilityPolicy.evaluateSkillEligibility(fallbackRequires, baseAgentCaps).eligible;
      const isMcp = eq.itemType === "mcp";
      const skillsTokenEstimate = isEligibleSkill
        ? estimateTextTokens(`- ${slug} (${title}): ${description}`)
        : 0;

      connectedPlugins.push({
        id: eq.id,
        canonicalKey: eq.canonicalKey,
        slug,
        itemType: eq.itemType,
        title,
        description,
        enabled: eq.enabled,
        permissionMode: eq.permissionMode,
        agentConnectable: isSkill || isMcp,
        skillCount: isSkill ? 1 : 0,
        mcpServerCount: isMcp ? 1 : 0,
        mcpToolCount: 0,
        skillsTokenEstimate,
        mcpToolsTokenEstimate: 0,
        totalPreloadTokens: skillsTokenEstimate,
        toolsSyncedAt: null,
        hasUi: false,
        hasSkill: isSkill,
        hasMcp: isMcp,
        updatedAt: eq.updatedAt.toISOString(),
      });

      if (eq.enabled && isEligibleSkill) {
        skillItems.push({
          id: `${eq.canonicalKey}:skill:${slug}`,
          label: title,
          description,
          tokens: skillsTokenEstimate,
          pluginSlug: slug,
          pluginTitle: title,
          skillSlug: slug,
          enabled: true,
        });
      } else if (eq.enabled && isMcp) {
        hasActiveRemoteMcp = true;
        mcpItems.push({
          id: `${eq.canonicalKey}:mcp:default`,
          label: title,
          description: "도구 캐시 동기화 대기",
          tokens: 0,
          pluginSlug: slug,
          pluginTitle: title,
          serverKey: "default",
          toolCount: 0,
          enabled: true,
        });
      }
    }

    const skillsTotalTokens = skillItems.reduce((sum, item) => sum + item.tokens, 0);
    const mcpTotalTokens = mcpItems.reduce((sum, item) => sum + item.tokens, 0);
    const evaluated = ContextBudgetPolicy.evaluateContextBudget({
      windowTokens: windowInfo.tokens,
      track1Tokens: instructionsTotalTokens,
      skillsTokens: skillsTotalTokens,
      mcpToolsTokens: mcpTotalTokens,
      hasRemoteMcp: hasActiveRemoteMcp,
    });

    const contextWindowLabel = ContextBudgetPolicy.formatContextWindowLabel(windowInfo.tokens);
    const modelLabel = windowInfo.modelId
      ? `${windowInfo.modelId} · ${contextWindowLabel} 기준`
      : `기본 모델 · ${contextWindowLabel} 기준`;

    return {
      botId: profile.id,
      modelId: windowInfo.modelId,
      modelLabel,
      contextWindowTokens: windowInfo.tokens,
      contextWindowLabel,
      contextWindowSource: windowInfo.source,
      track1: evaluated.track1,
      track2: evaluated.track2,
      mcpToolSearchThreshold: evaluated.budgets.mcpToolSearchThreshold,
      mcpToolSearchActive: evaluated.mcpToolSearchActive,
      skillDescriptionTruncationActive: evaluated.skillDescriptionTruncationActive,
      groups: {
        instructions: {
          totalTokens: instructionsTotalTokens,
          items: instructionItems,
        },
        skills: {
          totalTokens: skillsTotalTokens,
          items: skillItems,
        },
        mcpTools: {
          totalTokens: mcpTotalTokens,
          items: mcpItems,
        },
      },
      connectedPlugins,
    };
  }

  async runBotRoutine(
    principal: AuthPrincipal,
    botId: string,
    routineId: string,
  ): Promise<RunRoutineResultView> {
    const profile = await this.loadManageableBotOrThrow(principal, botId);
    const routine = profile.routines.find((r) => r.id === routineId);
    if (!routine) {
      throw new BusinessException(AssistantErrorCode.ROUTINE_NOT_FOUND);
    }

    const { llm, externalWorker } = await this.resolveRuntimeConfigOrThrow(profile);
    const [equipments, memories, ontologyMatches, pinnedKnowledgeMarkdown] = await Promise.all([
      this.tx.inReadTx(() => this.repo.listEquipments(profile.id)),
      this.tx.inReadTx(() => this.loadRelevantMemories(profile, principal.userId, routine.prompt)),
      this.loadRelevantOntology(routine.prompt),
      profile.coreConnections.knowledge !== false
        ? this.loadPinnedKnowledgeMarkdown()
        : Promise.resolve(""),
    ]);

    const { equippedSkills, equippedApps, remoteMcpTargets, mcpSummaries, mcpCacheMeta } =
      await this.resolveEquipmentsForRun(equipments, principal);
    const mcpSession = await this.mcpClient.connect(remoteMcpTargets);
    let outputText = "";

    try {
      this.scheduleStaleMcpCacheRefresh(mcpCacheMeta, mcpSession);
      const readOnlyTools = this.toolBuilder
        .buildCoreTools({
          principal,
          threadId: crypto.randomUUID(),
          profileId: profile.id,
          profileScope: profile.scope,
          includeLegacyUnscoped: profile.scope === "personal" && profile.isDefault,
          includeWriteApprovalTools: false,
          onApprovalCreated: () => undefined,
        })
        .filter(
          (t) =>
            t.name !== "ontology_create" &&
            t.name !== "ontology_propose_change" &&
            t.name !== "ontology_supersede" &&
            t.name !== "feed_publish_post",
        );

      const { mergedTools, instructions } = this.applyRuntimeContextProtection({
        profile,
        principal,
        llm,
        customInstructions: profile.systemInstructions,
        pinnedKnowledgeMarkdown,
        equippedSkills,
        equippedApps,
        mcpSummaries,
        mcpCacheMeta,
        mcpSession,
        coreTools: readOnlyTools,
        memories,
        relevantOntology: ontologyMatches,
        rollingSummary: "",
      });

      for await (const event of this.runtime.streamTurn({
        llm,
        externalWorker,
        thinkingLevel: profile.thinkingLevel,
        instructions,
        messages: [{ role: "user", content: routine.prompt }],
        tools: mergedTools,
        maxSteps: 6,
        maxToolOutputChars: ContextBudgetPolicy.MAX_TOOL_OUTPUT_CHARS,
      })) {
        if (event.type === "text-delta") {
          outputText += event.text;
        }
      }
    } finally {
      await mcpSession.close();
    }

    const finalOutput = outputText.trim() || "루틴 점검을 완료했습니다.";
    const ranAt = this.clock.now();
    profile.markRoutineRan(routine.id, ranAt);
    await this.tx.inWriteTx(async () => {
      await this.repo.saveProfile(profile);
    });

    let feedPostId: string | null = null;
    if (routine.postToFeed && (profile.scope === "org" || principal.role !== "member")) {
      const slugHandle = profile.name
        .toLowerCase()
        .replace(/[^a-z0-9가-힣]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 24);
      const created = await this.feed.publishSystemPost({
        authorType: "agent",
        authorName: profile.name,
        authorHandle: `@bot-${slugHandle || "cowork"}`,
        authorAvatarStyle: "aura",
        authorBadge: profile.scope === "org" ? "조직 봇 보고" : "봇 루틴 보고",
        postKind: "agent_report",
        visibility: "org",
        title: `[${profile.name}] ${routine.title}`,
        body: finalOutput,
        tags: ["bot-routine"],
      });
      feedPostId = created.id;
    }

    return {
      routineId: routine.id,
      output: finalOutput,
      feedPostId,
      ranAt: ranAt.toISOString(),
    };
  }

  async listThreads(
    principal: AuthPrincipal,
    botId?: string,
  ): Promise<AssistantThreadSummaryView[]> {
    await this.ensurePersonalProfile(principal);
    if (botId) {
      await this.loadReadableBotOrThrow(principal, botId);
    }
    return this.tx.inReadTx(() => this.query.listThreadsByOwner(principal.userId, 50, botId));
  }

  async createThread(
    principal: AuthPrincipal,
    body: CreateThreadRequest,
  ): Promise<AssistantThreadSummaryView> {
    const profile = body.profileId
      ? await this.loadReadableBotOrThrow(principal, body.profileId)
      : await this.ensurePersonalProfile(principal);
    const now = this.clock.now();
    const thread = AssistantThread.create({
      id: crypto.randomUUID(),
      profileId: profile.id,
      ownerUserId: principal.userId,
      title: body.title,
      now,
    });
    await this.tx.inWriteTx(async () => {
      await this.repo.saveThread(thread);
    });
    return {
      id: thread.id,
      profileId: thread.profileId,
      title: thread.title,
      lastMessageAt: thread.lastMessageAt.toISOString(),
      createdAt: thread.createdAt.toISOString(),
      pendingApprovalCount: 0,
    };
  }

  async getThreadDetail(
    principal: AuthPrincipal,
    threadId: string,
  ): Promise<AssistantThreadDetailView> {
    const detail = await this.tx.inReadTx(() =>
      this.query.getThreadDetailByOwner(threadId, principal.userId),
    );
    if (!detail) {
      throw new BusinessException(AssistantErrorCode.THREAD_NOT_FOUND);
    }
    return detail;
  }

  async deleteThread(principal: AuthPrincipal, threadId: string): Promise<void> {
    const thread = await this.tx.inReadTx(() => this.repo.findThreadById(threadId));
    if (!thread || !thread.isOwnedBy(principal.userId)) {
      throw new BusinessException(AssistantErrorCode.THREAD_NOT_FOUND);
    }
    thread.softDelete(this.clock.now());
    await this.tx.inWriteTx(async () => {
      await this.repo.saveThread(thread);
    });
  }

  async prepareStreamContext(
    principal: AuthPrincipal,
    threadId: string,
  ): Promise<PreparedStreamContext> {
    const thread = await this.tx.inReadTx(() => this.repo.findThreadById(threadId));
    if (!thread || !thread.isOwnedBy(principal.userId)) {
      throw new BusinessException(AssistantErrorCode.THREAD_NOT_FOUND);
    }

    const foundProfile = await this.tx.inReadTx(() => this.repo.findProfileById(thread.profileId));
    const profile =
      foundProfile && foundProfile.canBeReadBy(principal.userId)
        ? foundProfile
        : await this.ensurePersonalProfile(principal);

    const { llm, externalWorker } = await this.resolveRuntimeConfigOrThrow(profile);
    if (this.identity && !externalWorker) {
      const quota = await this.identity.checkAiQuota(principal.userId, "org");
      if (quota.shouldBlock) {
        throw new BusinessException(
          AssistantErrorCode.QUOTA_EXCEEDED,
          `이번 달 회사 공용 AI 토큰 한도(${quota.monthlyTokenLimit?.toLocaleString("ko-KR")} 토큰)를 초과했습니다. 관리자에게 한도 조정을 요청하세요.`,
        );
      }
    }
    return { profile, thread, llm, externalWorker };
  }

  async streamTurn(
    principal: AuthPrincipal,
    prepared: PreparedStreamContext,
    userContent: string,
    options: StreamTurnOptions,
  ): Promise<void> {
    const { profile, thread, llm, externalWorker } = prepared;
    const now = this.clock.now();
    const userMessageId = crypto.randomUUID();

    const userMessage = await this.tx.inWriteTx(async () => {
      const seq = await this.repo.getNextMessageSeq(thread.id);
      const record = {
        id: userMessageId,
        threadId: thread.id,
        seq,
        role: "user" as const,
        content: userContent.trim(),
        toolCalls: [] as AssistantToolCallRecord[],
        modelUsed: null,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        createdAt: now,
      };
      await this.repo.appendMessage(record);
      thread.autoTitleIfDefault(userContent, now);
      thread.recordActivity(now);
      await this.repo.saveThread(thread);
      return record;
    });

    options.onEvent("user-message", AssistantService.toMessageView(userMessage));

    const [allMessages, equipments, memories, ontologyMatches, pinnedKnowledgeMarkdown] =
      await Promise.all([
        this.tx.inReadTx(() => this.repo.listThreadMessages(thread.id)),
        this.tx.inReadTx(() => this.repo.listEquipments(profile.id)),
        this.tx.inReadTx(() => this.loadRelevantMemories(profile, principal.userId, userContent)),
        this.loadRelevantOntology(userContent),
        profile.coreConnections.knowledge !== false
          ? this.loadPinnedKnowledgeMarkdown()
          : Promise.resolve(""),
      ]);

    const window = ContextBudgetPolicy.selectHistoryWindow(
      allMessages,
      thread.rollingSummary,
      thread.summarizedUntilSeq,
    );
    if (window.summaryUpdated) {
      thread.applySummary(window.nextSummary, window.nextSummarizedUntilSeq, this.clock.now());
      await this.tx.inWriteTx(async () => {
        await this.repo.saveThread(thread);
      });
    }

    const { equippedSkills, equippedApps, remoteMcpTargets, mcpSummaries, mcpCacheMeta } =
      await this.resolveEquipmentsForRun(equipments, principal);

    const mcpSession = await this.mcpClient.connect(remoteMcpTargets);
    try {
      this.scheduleStaleMcpCacheRefresh(mcpCacheMeta, mcpSession);
      const createdApprovals: AssistantApproval[] = [];
      const coreTools = this.toolBuilder.buildCoreTools({
        principal,
        threadId: thread.id,
        profileId: profile.id,
        profileScope: profile.scope,
        includeLegacyUnscoped: profile.scope === "personal" && profile.isDefault,
        onApprovalCreated: (approval) => {
          createdApprovals.push(approval);
          options.onEvent("approval-required", AssistantService.toApprovalView(approval));
        },
      });

      const finalMcpSummaries = mcpSummaries.map((item) => {
        const warning = mcpSession.warnings.find((w) => w.canonicalKey === item.canonicalKey);
        return warning ? { ...item, status: `연결 제외 (${warning.reason})` } : item;
      });

      const { mergedTools, instructions } = this.applyRuntimeContextProtection({
        profile,
        principal,
        llm,
        customInstructions: profile.systemInstructions,
        pinnedKnowledgeMarkdown,
        equippedSkills,
        equippedApps,
        mcpSummaries: finalMcpSummaries,
        mcpCacheMeta,
        mcpSession,
        coreTools,
        memories,
        relevantOntology: ontologyMatches,
        rollingSummary: window.nextSummary,
      });

      let fullText = "";
      let reportedInputTokens = 0;
      let reportedOutputTokens = 0;
      const toolCallsById = new Map<string, AssistantToolCallRecord>();

      for await (const event of this.runtime.streamTurn({
        llm,
        externalWorker,
        thinkingLevel: profile.thinkingLevel,
        instructions,
        messages: window.recentMessages,
        tools: mergedTools,
        maxSteps: 6,
        maxToolOutputChars: ContextBudgetPolicy.MAX_TOOL_OUTPUT_CHARS,
        abortSignal: options.abortSignal,
      })) {
        if (event.type === "text-delta") {
          fullText += event.text;
          options.onEvent("text-delta", { text: event.text });
        } else if (event.type === "tool-call") {
          const rec: AssistantToolCallRecord = {
            callId: event.callId,
            toolName: event.toolName,
            source: event.source,
            args: event.args,
            resultPreview: "",
            status: "ok",
          };
          toolCallsById.set(event.callId, rec);
          options.onEvent("tool-call", rec);
        } else if (event.type === "tool-result") {
          const existing = toolCallsById.get(event.callId);
          const updated: AssistantToolCallRecord = {
            callId: event.callId,
            toolName: event.toolName,
            source: event.source,
            args: existing?.args ?? {},
            resultPreview: event.resultPreview,
            status: event.status,
          };
          toolCallsById.set(event.callId, updated);
          options.onEvent("tool-result", updated);
        } else if (event.type === "finish" && event.usage) {
          reportedInputTokens = event.usage.inputTokens;
          reportedOutputTokens = event.usage.outputTokens;
        }
      }

      const finishedAt = this.clock.now();
      const assistantMessageId = crypto.randomUUID();
      const toolCalls = Array.from(toolCallsById.values());
      const contentToSave =
        fullText.trim() ||
        (createdApprovals.length > 0
          ? "요청하신 쓰기 작업의 승인 카드를 생성했습니다. 내용을 확인한 뒤 승인 또는 거절해 주세요."
          : "응답을 완료했습니다.");

      const promptApproxText =
        instructions + "\n" + window.recentMessages.map((m) => m.content).join("\n");
      const inputTokens =
        reportedInputTokens > 0
          ? reportedInputTokens
          : UsageCostPolicy.estimateTokensFromText(promptApproxText);
      const outputTokens =
        reportedOutputTokens > 0
          ? reportedOutputTokens
          : UsageCostPolicy.estimateTokensFromText(contentToSave);
      const modelUsed = externalWorker
        ? `${externalWorker.engine}/acp`
        : `${llm!.providerType}/${llm!.model}`;
      const estimatedCostUsd = externalWorker
        ? 0
        : UsageCostPolicy.estimateCostUsd({
            model: llm!.model,
            inputTokens,
            outputTokens,
          });

      const savedAssistant = await this.tx.inWriteTx(async () => {
        const seq = await this.repo.getNextMessageSeq(thread.id);
        const record = {
          id: assistantMessageId,
          threadId: thread.id,
          seq,
          role: "assistant" as const,
          content: contentToSave,
          toolCalls,
          modelUsed,
          inputTokens,
          outputTokens,
          estimatedCostUsd,
          createdAt: finishedAt,
        };
        await this.repo.appendMessage(record);
        for (const approval of createdApprovals) {
          approval.attachMessage(assistantMessageId);
          await this.repo.saveApproval(approval);
        }
        thread.recordActivity(finishedAt);
        await this.repo.saveThread(thread);
        return record;
      });

      await this.dispatchAiQuotaAlertsIfNeeded(principal.userId, principal.displayName);

      options.onEvent("done", {
        threadTitle: thread.title,
        message: AssistantService.toMessageView(savedAssistant),
        approvals: createdApprovals.map(AssistantService.toApprovalView),
        mcpWarnings: mcpSession.warnings,
      });
    } finally {
      await mcpSession.close();
    }
  }

  async ensurePersonalBotSummary(actor: {
    userId: string;
    displayName: string;
  }): Promise<BotSummary> {
    const profile = await this.ensurePersonalProfile({
      userId: actor.userId,
      email: "",
      displayName: actor.displayName,
      role: "member",
      authType: "session",
      scopes: [],
      allowedProjectIds: null,
    });
    return AssistantService.toBotSummary(profile);
  }

  async ensureSystemAgents(preferredOwnerUserId?: string): Promise<SystemAgentsBundle | null> {
    if (!this.repo.ensureSystemProfileIfMissing) {
      return null;
    }
    let ownerUserId = preferredOwnerUserId?.trim() || "";
    if (!ownerUserId && this.identity) {
      const users =
        typeof this.identity.listActiveUsers === "function"
          ? await this.identity.listActiveUsers()
          : [];
      ownerUserId = users.find((u) => u.role === "owner")?.id ?? "";
      if (!ownerUserId) {
        const adminIds = await this.identity.listAdminUserIds();
        ownerUserId = adminIds[0] ?? users[0]?.id ?? "";
      }
    }
    if (!ownerUserId) {
      return null;
    }

    const now = this.clock.now();
    const systemSpec = SystemAgentsPolicy.createDefaultProfile("systemHelper", ownerUserId, now);
    const builderSpec = SystemAgentsPolicy.createDefaultProfile("builderHelper", ownerUserId, now);

    // 단일 DB 트랜잭션 안에서 pg.Client 동시 쿼리를 피하려고 순차 보장합니다.
    const [systemRes, builderRes] = await this.tx.inWriteTx(async () => {
      const sys = await this.repo.ensureSystemProfileIfMissing!(systemSpec);
      const bld = await this.repo.ensureSystemProfileIfMissing!(builderSpec);
      return [sys, bld] as const;
    });

    return {
      systemHelper: AssistantService.toBotSummary(systemRes.profile),
      builderHelper: AssistantService.toBotSummary(builderRes.profile),
    };
  }

  async listAccessibleBotSummaries(userId: string): Promise<BotSummary[]> {
    let profiles = await this.tx.inReadTx(() => this.repo.listAccessibleProfiles(userId));
    const hasBothSystemAgents =
      profiles.some((p) => SystemAgentsPolicy.isSystemHelper(p)) &&
      profiles.some((p) => SystemAgentsPolicy.isBuilderHelper(p));
    if (!hasBothSystemAgents && this.repo.ensureSystemProfileIfMissing) {
      const ensured = await this.ensureSystemAgents(userId);
      if (ensured) {
        profiles = await this.tx.inReadTx(() => this.repo.listAccessibleProfiles(userId));
      }
    }
    return profiles
      .filter((p) => p.scope !== "personal")
      .map(AssistantService.toBotSummary);
  }

  async findBotSummariesByIds(
    ids: ReadonlyArray<string>,
    options?: { includeDeleted?: boolean },
  ): Promise<Map<string, BotSummary>> {
    const profiles = await this.tx.inReadTx(() => this.repo.findProfilesByIds(ids, options));
    const map = new Map<string, BotSummary>();
    for (const profile of profiles) {
      map.set(profile.id, AssistantService.toBotSummary(profile));
    }
    return map;
  }

  async findReadableBotSummary(botId: string, userId: string): Promise<BotSummary | null> {
    const profile = await this.tx.inReadTx(() => this.repo.findProfileById(botId));
    if (!profile || !profile.canBeReadBy(userId)) return null;
    return AssistantService.toBotSummary(profile);
  }

  async updateBotProfileForApproval(
    actor: { userId: string; email: string; displayName: string; role: "owner" | "admin" | "member" },
    botId: string,
    patch: {
      name?: string;
      description?: string;
      systemInstructions?: string;
      preferredModel?: string | null;
    },
  ): Promise<BotSummary> {
    const principal: AuthPrincipal = {
      userId: actor.userId,
      email: actor.email,
      displayName: actor.displayName,
      role: actor.role,
      authType: "session",
      scopes: [],
      allowedProjectIds: null,
    };
    const profile = await this.loadManageableBotOrThrow(principal, botId);
    profile.update({
      name: patch.name,
      description: patch.description,
      systemInstructions: patch.systemInstructions,
      preferredModel: patch.preferredModel,
      now: this.clock.now(),
    });
    await this.tx.inWriteTx(() => this.repo.saveProfile(profile));
    return AssistantService.toBotSummary(profile);
  }

  async summarizeConversationForMessaging(params: {
    botId: string;
    existingSummary: string;
    messages: ReadonlyArray<{ speaker: string; content: string }>;
    maxChars?: number;
  }): Promise<string> {
    const maxChars = params.maxChars ?? 1200;
    const deterministicFallback = (): string => {
      const lines = params.messages.map((m) => {
        const compact = m.content.replace(/\s+/g, " ").trim().slice(0, 140);
        return `- ${m.speaker}: ${compact}${m.content.length > 140 ? "…" : ""}`;
      });
      const combined = [params.existingSummary.trim(), ...lines].filter(Boolean).join("\n");
      return combined.length > maxChars
        ? `…\n${combined.slice(combined.length - maxChars)}`
        : combined;
    };

    if (params.messages.length === 0) {
      return params.existingSummary.trim();
    }

    const profile = await this.tx.inReadTx(() => this.repo.findProfileById(params.botId));
    if (!profile) {
      return deterministicFallback();
    }

    let llm: AgentLlmConfig | null;
    try {
      const cfg = await this.resolveRuntimeConfigOrThrow(profile);
      llm = cfg.llm;
    } catch {
      return deterministicFallback();
    }
    if (!llm) {
      return deterministicFallback();
    }

    const transcript = params.messages
      .map((m) => `${m.speaker}: ${m.content.replace(/\s+/g, " ").trim().slice(0, 360)}`)
      .join("\n");

    const prompt = [
      params.existingSummary.trim()
        ? `기존 누적 요약:\n${params.existingSummary.trim()}`
        : "",
      `새로 압축할 이전 대화:\n${transcript}`,
      `위 내용을 한국어 불릿으로 간결하게 통합 요약하세요. 합의된 결정 사항, 진행 중인 작업, 중요한 사실·선호를 보존하고 잡담은 버리세요. 반드시 ${maxChars}자 이내로 출력하세요.`,
    ]
      .filter(Boolean)
      .join("\n\n");

    try {
      let summary = "";
      for await (const event of this.runtime.streamTurn({
        llm,
        externalWorker: null,
        instructions: "당신은 대화 압축 요약기입니다. 사실만 간결한 한국어 불릿으로 정리하세요.",
        messages: [{ role: "user", content: prompt }],
        tools: [],
        maxSteps: 1,
      })) {
        if (event.type === "text-delta") {
          summary += event.text;
        }
      }
      const trimmed = summary.trim();
      if (!trimmed) return deterministicFallback();
      return trimmed.length > maxChars ? `${trimmed.slice(0, maxChars)}…` : trimmed;
    } catch {
      return deterministicFallback();
    }
  }

  async runBotTurnForMessaging(input: BotTurnInput): Promise<BotTurnResult> {
    const principal: AuthPrincipal = {
      userId: input.actor.userId,
      email: input.actor.email,
      displayName: input.actor.displayName,
      role: input.actor.role,
      authType: "session",
      scopes: ["mcp:read", "ontology:read", "ontology:propose", "catalog:read"],
      allowedProjectIds: null,
    };

    const profile = await this.tx.inReadTx(() => this.repo.findProfileById(input.botId));
    if (!profile || !profile.canBeReadBy(principal.userId)) {
      throw new BusinessException(AssistantErrorCode.BOT_NOT_FOUND);
    }

    const { llm, externalWorker } = await this.resolveRuntimeConfigOrThrow(profile);
    if (this.identity && !externalWorker) {
      const quota = await this.identity.checkAiQuota(principal.userId, "org");
      if (quota.shouldBlock) {
        throw new BusinessException(
          AssistantErrorCode.QUOTA_EXCEEDED,
          `이번 달 회사 공용 AI 토큰 한도(${quota.monthlyTokenLimit?.toLocaleString("ko-KR")} 토큰)를 초과했습니다. 관리자에게 한도 조정을 요청하세요.`,
        );
      }
    }
    const lastUserMessage =
      [...input.messages].reverse().find((m) => m.role === "user")?.content ?? "";

    const isGroupRoom = input.roomKind === "group" && Boolean(input.roomId);
    const memoryEnabled = profile.coreConnections.memory !== false;
    const memoryMode: "personal" | "room" | "org" = isGroupRoom
      ? "room"
      : profile.scope === "org"
        ? "org"
        : "personal";

    const [equipments, memories, ontologyMatches, pinnedKnowledgeMarkdown] = await Promise.all([
      this.tx.inReadTx(() => this.repo.listEquipments(profile.id)),
      memoryEnabled
        ? this.tx.inReadTx(() =>
            isGroupRoom
              ? this.loadRelevantRoomMemories(input.roomId!, lastUserMessage)
              : this.loadRelevantMemories(profile, principal.userId, lastUserMessage),
          )
        : Promise.resolve([]),
      this.loadRelevantOntology(lastUserMessage),
      profile.coreConnections.knowledge !== false
        ? this.loadPinnedKnowledgeMarkdown()
        : Promise.resolve(""),
    ]);

    const { equippedSkills, equippedApps, remoteMcpTargets, mcpSummaries, mcpCacheMeta } =
      await this.resolveEquipmentsForRun(equipments, principal);
    const mcpSession = await this.mcpClient.connect(remoteMcpTargets);

    try {
      this.scheduleStaleMcpCacheRefresh(mcpCacheMeta, mcpSession);
      const coreTools = this.toolBuilder.buildCoreTools({
        principal,
        threadId: crypto.randomUUID(),
        profileId: profile.id,
        profileScope: profile.scope,
        includeLegacyUnscoped: !isGroupRoom && profile.scope === "personal" && profile.isDefault,
        roomMemoryRoomId: isGroupRoom ? input.roomId! : null,
        includeWriteApprovalTools: input.allowWriteApprovals !== false,
        createExternalApproval: input.onApprovalProposal,
        onApprovalCreated: () => undefined,
      });

      const extraRuntimeTools: AgentRuntimeTool[] = (input.extraTools ?? []).map((t) => ({
        name: t.name,
        description: t.description,
        source: "core" as const,
        inputJsonSchema: t.inputJsonSchema,
        execute: t.execute,
      }));

      const finalMcpSummaries = mcpSummaries.map((item) => {
        const warning = mcpSession.warnings.find((w) => w.canonicalKey === item.canonicalKey);
        return warning ? { ...item, status: `연결 제외 (${warning.reason})` } : item;
      });

      const customInstructions = [
        profile.systemInstructions.trim(),
        input.roomContextNote?.trim() ?? "",
      ]
        .filter(Boolean)
        .join("\n\n");

      const extraToolNames = new Set(extraRuntimeTools.map((t) => t.name));
      const mergedCoreTools = [
        ...coreTools.filter((t) => !extraToolNames.has(t.name)),
        ...extraRuntimeTools,
      ];

      const { mergedTools, instructions } = this.applyRuntimeContextProtection({
        profile,
        principal,
        llm,
        customInstructions,
        pinnedKnowledgeMarkdown,
        equippedSkills,
        equippedApps,
        mcpSummaries: finalMcpSummaries,
        mcpCacheMeta,
        mcpSession,
        coreTools: mergedCoreTools,
        memories,
        memoryMode,
        relevantOntology: ontologyMatches,
        rollingSummary: input.rollingSummary ?? "",
      });

      let fullText = "";
      let reportedInputTokens = 0;
      let reportedOutputTokens = 0;
      const toolCallsById = new Map<string, AssistantToolCallRecord>();

      for await (const event of this.runtime.streamTurn({
        llm,
        externalWorker,
        thinkingLevel: profile.thinkingLevel,
        instructions,
        messages: input.messages.slice(-ContextBudgetPolicy.RECENT_MESSAGE_WINDOW),
        tools: mergedTools,
        maxSteps: 6,
        maxToolOutputChars: ContextBudgetPolicy.MAX_TOOL_OUTPUT_CHARS,
        abortSignal: input.abortSignal,
      })) {
        if (event.type === "text-delta") {
          fullText += event.text;
          input.onTextDelta?.(event.text);
        } else if (event.type === "tool-call") {
          const rec: AssistantToolCallRecord = {
            callId: event.callId,
            toolName: event.toolName,
            source: event.source,
            args: event.args,
            resultPreview: "",
            status: "ok",
          };
          toolCallsById.set(event.callId, rec);
          input.onToolCall?.(rec);
        } else if (event.type === "tool-result") {
          const existing = toolCallsById.get(event.callId);
          const updated: AssistantToolCallRecord = {
            callId: event.callId,
            toolName: event.toolName,
            source: event.source,
            args: existing?.args ?? {},
            resultPreview: event.resultPreview,
            status: event.status,
          };
          toolCallsById.set(event.callId, updated);
          input.onToolResult?.(updated);
        } else if (event.type === "finish" && event.usage) {
          reportedInputTokens = event.usage.inputTokens;
          reportedOutputTokens = event.usage.outputTokens;
        }
      }

      const toolCallsList = Array.from(toolCallsById.values());
      const hasApprovalPending = toolCallsList.some((tc) => tc.status === "approval_required");

      // 도구만 반복 호출하고 최종 텍스트를 비운 경우 도구 없이 1회 합성 답변을 생성합니다.
      if (!fullText.trim() && toolCallsList.length > 0 && !hasApprovalPending && llm) {
        try {
          const toolDigest = toolCallsList
            .map((tc) => `- ${tc.toolName} (${tc.status}): ${tc.resultPreview || "결과 없음"}`)
            .join("\n");
          for await (const synthEvent of this.runtime.streamTurn({
            llm,
            externalWorker: null,
            instructions:
              "방금 도구 실행 결과를 바탕으로 사용자에게 자연스럽고 간결한 한국어 답변을 작성하세요. 관련 데이터가 없으면 솔직히 안내하고 다음 행동을 제안하세요.",
            messages: [
              ...input.messages.slice(-4),
              {
                role: "user",
                content: `[도구 실행 요약]\n${toolDigest}\n위 결과를 근거로 간결하게 최종 답변해 주세요.`,
              },
            ],
            tools: [],
            maxSteps: 1,
            abortSignal: input.abortSignal,
          })) {
            if (synthEvent.type === "text-delta") {
              fullText += synthEvent.text;
              input.onTextDelta?.(synthEvent.text);
            }
          }
        } catch {
          // 합성 실패 시 아래 자연어 폴백 문구로 안전하게 마무리합니다.
        }
      }

      const contentToSave =
        fullText.trim() ||
        (hasApprovalPending
          ? "요청하신 작업의 승인 카드를 만들었어요. 내용을 확인한 뒤 승인 또는 거절해 주세요."
          : "요청을 확인했지만 관련 데이터를 찾지 못했어요. 구체적인 대상이나 작업을 알려 주시면 바로 도와드릴게요.");
      const promptApproxText =
        instructions + "\n" + input.messages.map((m) => m.content).join("\n");
      const inputTokens =
        reportedInputTokens > 0
          ? reportedInputTokens
          : UsageCostPolicy.estimateTokensFromText(promptApproxText);
      const outputTokens =
        reportedOutputTokens > 0
          ? reportedOutputTokens
          : UsageCostPolicy.estimateTokensFromText(contentToSave);
      const modelUsed = externalWorker
        ? `${externalWorker.engine}/acp`
        : `${llm!.providerType}/${llm!.model}`;
      const estimatedCostUsd = externalWorker
        ? 0
        : UsageCostPolicy.estimateCostUsd({
            model: llm!.model,
            inputTokens,
            outputTokens,
          });

      await this.dispatchAiQuotaAlertsIfNeeded(principal.userId, principal.displayName);

      return {
        text: contentToSave,
        toolCalls: toolCallsList,
        modelUsed,
        billingSource: "org",
        inputTokens,
        outputTokens,
        estimatedCostUsd,
      };
    } finally {
      await mcpSession.close();
    }
  }

  async decideApproval(
    principal: AuthPrincipal,
    approvalId: string,
    body: DecideApprovalRequest,
  ): Promise<AssistantApprovalView> {
    const approval = await this.tx.inReadTx(() => this.repo.findApprovalById(approvalId));
    if (!approval || !approval.isOwnedBy(principal.userId)) {
      throw new BusinessException(AssistantErrorCode.APPROVAL_NOT_FOUND);
    }
    if (approval.status !== "pending") {
      throw new BusinessException(AssistantErrorCode.APPROVAL_ALREADY_DECIDED);
    }

    const now = this.clock.now();
    if (body.decision === "reject") {
      approval.markRejected(body.reason, now);
      await this.tx.inWriteTx(async () => {
        await this.repo.saveApproval(approval);
      });
      return AssistantService.toApprovalView(approval);
    }

    try {
      const summary = await this.toolBuilder.executeApprovedTool(principal, approval);
      approval.markExecuted(summary, this.clock.now());
    } catch (err) {
      const msg = err instanceof Error ? err.message : "도구 실행 중 오류가 발생했습니다.";
      approval.markFailed(msg, this.clock.now());
    }

    await this.tx.inWriteTx(async () => {
      await this.repo.saveApproval(approval);
    });
    return AssistantService.toApprovalView(approval);
  }

  async executeApprovedCoreTool(
    actor: {
      userId: string;
      email: string;
      displayName: string;
      role: "owner" | "admin" | "member";
      permissions?: readonly string[];
    },
    toolName: string,
    toolArgs: Record<string, unknown>,
  ): Promise<string | null> {
    const principal: AuthPrincipal = {
      userId: actor.userId,
      email: actor.email,
      displayName: actor.displayName,
      role: actor.role,
      authType: "session",
      scopes: [],
      permissions: actor.permissions as AuthPrincipal["permissions"],
      allowedProjectIds: null,
    };
    return this.toolBuilder.executeApprovedToolByName(principal, toolName, toolArgs);
  }

  private async buildProfileView(
    profile: AssistantProfile,
    principal: AuthPrincipal,
    providers: ReadonlyArray<{
      id: string;
      name: string;
      providerType: LlmProviderType;
      defaultModel: string;
      isDefault: boolean;
      enabled: boolean;
    }>,
    pendingCount: number,
    preloaded?: {
      equipments: ReadonlyArray<{
        id: string;
        itemType: AssistantEquipmentType;
        canonicalKey: string;
        enabled: boolean;
        permissionMode: AssistantPermissionMode;
        createdAt: Date;
        updatedAt: Date;
      }>;
      memoryCount: number;
      catalogCache?: Map<string, Promise<CatalogItemDetail | null>>;
    },
  ): Promise<AssistantProfileView> {
    const equipments = preloaded
      ? preloaded.equipments
      : await this.tx.inReadTx(() => this.repo.listEquipments(profile.id));
    const memoryCount = preloaded
      ? preloaded.memoryCount
      : await this.tx.inReadTx(async () => {
          const counts = await this.repo.countMemoriesByProfiles({
            profiles: [
              {
                id: profile.id,
                scope: profile.scope,
                includeLegacyUnscoped: profile.scope === "personal" && profile.isDefault,
              },
            ],
            ownerUserId: principal.userId,
          });
          return counts.get(profile.id) ?? 0;
        });

    const enrichedEquipments = await this.enrichEquipments(
      equipments,
      principal,
      preloaded?.catalogCache,
    );
    const resolvedLlm = this.resolveActiveLlmStatus(profile, providers);
    const canManage = profile.canBeManagedBy(principal.userId, principal.role);

    return {
      id: profile.id,
      publicId: profile.publicId,
      scope: profile.scope,
      ownerUserId: profile.ownerUserId,
      name: profile.name,
      description: profile.description,
      avatarShape: profile.avatarShape,
      avatarColor: profile.avatarColor,
      avatarStyle: profile.avatarStyle,
      avatarUrl: profile.avatarUrl,
      avatarDominantColor: profile.avatarDominantColor,
      handle: profile.handle,
      engine: profile.engine,
      acpEndpoint: profile.acpEndpoint,
      thinkingLevel: profile.thinkingLevel,
      invokeScope: profile.invokeScope,
      coreConnections: { ...profile.coreConnections },
      disabledEquipmentKeys: [...profile.disabledEquipmentKeys],
      routines: [...profile.routines],
      isDefault: profile.isDefault,
      canEdit: canManage,
      canDelete:
        canManage &&
        !(profile.scope === "personal" && profile.isDefault) &&
        !profile.isSystemAgent(),
      systemInstructions: profile.systemInstructions,
      preferredProviderId: profile.preferredProviderId,
      preferredModel: profile.preferredModel,
      activeLlm: resolvedLlm,
      availableProviders: providers
        .filter((p) => p.enabled)
        .map((p) => ({
          id: p.id,
          name: p.name,
          providerType: p.providerType,
          defaultModel: p.defaultModel,
          isDefault: p.isDefault,
        })),
      equipments: enrichedEquipments,
      pendingApprovalCount: pendingCount,
      memoryCount,
      updatedAt: profile.updatedAt.toISOString(),
    };
  }

  private async loadReadableBotOrThrow(
    principal: AuthPrincipal,
    botId: string,
  ): Promise<AssistantProfile> {
    const profile = await this.tx.inReadTx(() => this.repo.findProfileById(botId));
    if (!profile || !profile.canBeReadBy(principal.userId)) {
      throw new BusinessException(AssistantErrorCode.BOT_NOT_FOUND);
    }
    return profile;
  }

  private async loadManageableBotOrThrow(
    principal: AuthPrincipal,
    botId: string,
  ): Promise<AssistantProfile> {
    const profile = await this.tx.inReadTx(() => this.repo.findProfileById(botId));
    if (!profile || !profile.canBeReadBy(principal.userId)) {
      throw new BusinessException(AssistantErrorCode.BOT_NOT_FOUND);
    }
    if (!profile.canBeManagedBy(principal.userId, principal.role)) {
      throw new BusinessException(AssistantErrorCode.BOT_FORBIDDEN);
    }
    return profile;
  }

  private async ensurePersonalProfile(principal: AuthPrincipal): Promise<AssistantProfile> {
    const existing = await this.tx.inReadTx(() =>
      this.repo.findPersonalProfileByOwner(principal.userId),
    );
    if (existing) return existing;

    const created = await withPublicIdRetry((publicId) =>
      this.tx.inWriteTx(async () => {
        const nextProfile = AssistantProfile.createPersonal({
          id: crypto.randomUUID(),
          publicId,
          ownerUserId: principal.userId,
          displayName: principal.displayName,
          now: this.clock.now(),
        });
        await this.repo.saveProfile(nextProfile);
        return nextProfile;
      }),
    );
    return created;
  }

  private async resolveRuntimeConfigOrThrow(profile: AssistantProfile): Promise<{
    llm: AgentLlmConfig | null;
    externalWorker: AgentExternalWorkerConfig | null;
  }> {
    if (profile.engine !== "builtin") {
      const endpoint = profile.acpEndpoint.trim();
      if (!endpoint) {
        throw new BusinessException(
          AssistantErrorCode.LLM_NOT_CONFIGURED,
          `외부 워커(${profile.engine})의 ACP 엔드포인트 URL이 설정되지 않았습니다.`,
        );
      }
      let parsed: URL;
      try {
        parsed = new URL(endpoint);
      } catch {
        throw new BusinessException(
          AssistantErrorCode.LLM_NOT_CONFIGURED,
          "외부 워커 ACP 엔드포인트 URL 형식이 올바르지 않습니다.",
        );
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new BusinessException(
          AssistantErrorCode.LLM_NOT_CONFIGURED,
          "외부 워커 ACP 엔드포인트는 http 또는 https 프로토콜만 지원합니다.",
        );
      }
      return {
        llm: null,
        externalWorker: {
          engine: profile.engine,
          endpoint: parsed.toString(),
        },
      };
    }
    const llm = await this.resolveLlmConfigOrThrow(profile);
    return { llm, externalWorker: null };
  }

  private async resolveLlmConfigOrThrow(profile: AssistantProfile): Promise<AgentLlmConfig> {
    const providers = await this.tx.inReadTx(() => this.providerRepo.listActive());
    const enabledProviders = providers.filter((p) => p.enabled);

    const chosen =
      (profile.preferredProviderId
        ? enabledProviders.find((p) => p.id === profile.preferredProviderId)
        : undefined) ??
      enabledProviders.find((p) => p.isDefault) ??
      enabledProviders[0];

    if (chosen) {
      const env = getEnv();
      const masterSecret = env.COWORK_SECRET_KEY ?? env.SESSION_SECRET;
      const apiKey = decryptSecret(chosen.apiKeyEncrypted, masterSecret);
      return {
        providerType: chosen.providerType,
        model: profile.preferredModel || chosen.defaultModel,
        apiKey,
        baseUrl: chosen.baseUrl,
      };
    }

    const env = getEnv();
    if (env.COWORK_LLM_PROVIDER && env.COWORK_LLM_API_KEY) {
      return {
        providerType: env.COWORK_LLM_PROVIDER,
        model:
          profile.preferredModel ||
          env.COWORK_LLM_MODEL ||
          AssistantService.defaultModelFor(env.COWORK_LLM_PROVIDER),
        apiKey: env.COWORK_LLM_API_KEY,
        baseUrl: env.COWORK_LLM_BASE_URL ?? null,
      };
    }

    throw new BusinessException(AssistantErrorCode.LLM_NOT_CONFIGURED);
  }

  private resolveActiveLlmStatus(
    profile: AssistantProfile,
    providers: ReadonlyArray<{
      id: string;
      name: string;
      providerType: LlmProviderType;
      defaultModel: string;
      isDefault: boolean;
      enabled: boolean;
    }>,
  ): ActiveLlmStatusView {
    if (profile.engine !== "builtin") {
      const endpoint = profile.acpEndpoint.trim();
      return {
        configured: Boolean(endpoint),
        source: endpoint ? "env" : "none",
        providerId: null,
        providerName: endpoint ? `외부 ACP 워커 (${profile.engine})` : null,
        providerType: null,
        model: endpoint ? `${profile.engine}/acp` : null,
      };
    }
    const enabled = providers.filter((p) => p.enabled);
    const chosen =
      (profile.preferredProviderId
        ? enabled.find((p) => p.id === profile.preferredProviderId)
        : undefined) ??
      enabled.find((p) => p.isDefault) ??
      enabled[0];

    if (chosen) {
      return {
        configured: true,
        source: "database",
        providerId: chosen.id,
        providerName: chosen.name,
        providerType: chosen.providerType,
        model: profile.preferredModel || chosen.defaultModel,
      };
    }

    const env = getEnv();
    if (env.COWORK_LLM_PROVIDER && env.COWORK_LLM_API_KEY) {
      return {
        configured: true,
        source: "env",
        providerId: null,
        providerName: "환경변수 기본 프로바이더",
        providerType: env.COWORK_LLM_PROVIDER,
        model:
          profile.preferredModel ||
          env.COWORK_LLM_MODEL ||
          AssistantService.defaultModelFor(env.COWORK_LLM_PROVIDER),
      };
    }

    return {
      configured: false,
      source: "none",
      providerId: null,
      providerName: null,
      providerType: null,
      model: null,
    };
  }

  private async enrichEquipments(
    equipments: ReadonlyArray<{
      id: string;
      itemType: AssistantEquipmentType;
      canonicalKey: string;
      enabled: boolean;
      permissionMode: AssistantPermissionMode;
      createdAt: Date;
      updatedAt: Date;
    }>,
    principal: AuthPrincipal,
    catalogCache?: Map<string, Promise<CatalogItemDetail | null>>,
  ): Promise<AssistantEquipmentView[]> {
    const views: AssistantEquipmentView[] = [];
    for (const eq of equipments) {
      const slug = eq.canonicalKey.replace(/^(skill|mcp|app|guide|bundle)\./, "");
      if (eq.itemType === "skill" || eq.itemType === "mcp") {
        const cacheKey = `${eq.itemType}:${eq.canonicalKey}`;
        let detailPromise = catalogCache?.get(cacheKey);
        if (!detailPromise) {
          detailPromise =
            eq.itemType === "skill"
              ? this.catalog.getSkillDetail(slug, principal)
              : this.catalog.getMcpByKey(eq.canonicalKey, principal);
          catalogCache?.set(cacheKey, detailPromise);
        }
        const detail = await detailPromise;

        views.push({
          id: eq.id,
          itemType: eq.itemType,
          canonicalKey: eq.canonicalKey,
          slug,
          title: detail?.title ?? eq.canonicalKey,
          description: detail?.description ?? "",
          status: detail?.status ?? "unknown",
          transport:
            eq.itemType === "mcp" && typeof detail?.spec.transport === "string"
              ? detail.spec.transport
              : null,
          enabled: eq.enabled,
          permissionMode: eq.permissionMode,
          createdAt: eq.createdAt.toISOString(),
          updatedAt: eq.updatedAt.toISOString(),
        });
      } else {
        const plugin = await this.catalog.resolvePluginBySlug(slug, eq.itemType);
        views.push({
          id: eq.id,
          itemType: eq.itemType,
          canonicalKey: eq.canonicalKey,
          slug,
          title: plugin?.title ?? eq.canonicalKey,
          description: plugin?.description ?? "",
          status: plugin ? (plugin.installed ? "verified" : "needs-review") : "unknown",
          transport: plugin?.mcpUrl ? "http" : null,
          enabled: eq.enabled,
          permissionMode: eq.permissionMode,
          createdAt: eq.createdAt.toISOString(),
          updatedAt: eq.updatedAt.toISOString(),
        });
      }
    }
    return views;
  }

  private async resolveEquipmentsForRun(
    equipments: ReadonlyArray<{
      itemType: AssistantEquipmentType;
      canonicalKey: string;
      enabled: boolean;
      permissionMode: AssistantPermissionMode;
    }>,
    principal: AuthPrincipal,
  ): Promise<ResolvedEquipmentsResult> {
    const equippedSkills: EquippedSkillSummary[] = [];
    const equippedApps: Array<{
      canonicalKey: string;
      slug: string;
      title: string;
      description: string;
      launchUrl: string | null;
    }> = [];
    const remoteMcpTargets: RemoteMcpTarget[] = [];
    const mcpSummaries: Array<{ canonicalKey: string; title: string; status: string }> = [];
    const mcpCacheMeta: McpServerCacheMeta[] = [];

    // 1차 패스: 활성(및 설치된) 장비에서 보유 MCP 역량을 먼저 수집해 역량 기반 스킬 자격을 일관 판정합니다.
    const pluginCache = new Map<string, ResolvedPluginInfo | null>();
    const resolveCachedPlugin = async (
      slug: string,
      itemType: AssistantEquipmentType,
    ): Promise<ResolvedPluginInfo | null> => {
      if (typeof this.catalog.resolvePluginBySlug !== "function") return null;
      const key = `${itemType}:${slug}`;
      if (pluginCache.has(key)) return pluginCache.get(key) ?? null;
      const resolved = await this.catalog.resolvePluginBySlug(slug, itemType);
      pluginCache.set(key, resolved);
      return resolved;
    };

    const equippedMcpRefs: string[] = [];
    for (const item of equipments) {
      if (!item.enabled) continue;
      const slug = item.canonicalKey.replace(/^(skill|mcp|app|guide|bundle)\./, "");
      const plugin = await resolveCachedPlugin(slug, item.itemType);
      if (plugin) {
        if (plugin.itemType === "app" && !plugin.installed) continue;
        equippedMcpRefs.push(...AssistantService.extractPluginMcpRefs(plugin));
      } else if (item.itemType === "mcp") {
        equippedMcpRefs.push(slug);
      }
    }
    const agentCaps = SkillEligibilityPolicy.buildAgentCapabilities({ equippedMcpRefs });

    for (const item of equipments) {
      if (!item.enabled) continue;
      const slug = item.canonicalKey.replace(/^(skill|mcp|app|guide|bundle)\./, "");
      const modeLabel = AssistantService.permissionModeLabel(item.permissionMode);

      if (item.itemType === "skill") {
        const plugin = await resolveCachedPlugin(slug, "skill");
        if (plugin?.skills !== undefined) {
          for (const skill of plugin.skills) {
            if (!AssistantService.isSkillEligibleForCaps(skill, agentCaps)) continue;
            equippedSkills.push({
              canonicalKey: plugin.canonicalKey,
              pluginSlug: plugin.slug,
              pluginTitle: plugin.title,
              slug: skill.slug,
              title: skill.title,
              description: `${skill.description} [권한: ${modeLabel}]`.trim(),
              descriptionTokenEstimate: skill.descriptionTokenEstimate,
              launchUrl: plugin.launchUrl ?? plugin.homepageUrl ?? null,
            });
          }
          continue;
        }
        const detail = await this.catalog.getSkillDetail(slug, principal);
        if (detail) {
          const requires = SkillEligibilityPolicy.parseRequiresFromFrontmatter(
            detail.contentBody,
            detail.runtime,
            detail.slug,
          );
          if (!SkillEligibilityPolicy.evaluateSkillEligibility(requires, agentCaps).eligible) {
            continue;
          }
          equippedSkills.push({
            canonicalKey: detail.canonicalKey,
            slug: detail.slug,
            title: detail.title,
            description: `${detail.description} [권한: ${modeLabel}]`,
          });
        }
      } else if (item.itemType === "mcp") {
        const plugin = await resolveCachedPlugin(slug, "mcp");
        if (plugin?.mcpServers && plugin.mcpServers.length > 0) {
          for (const server of plugin.mcpServers) {
            const headers =
              Object.keys(server.headers).length > 0 ? { ...server.headers } : undefined;
            remoteMcpTargets.push({
              canonicalKey: plugin.canonicalKey,
              title: server.title,
              transport: server.transport,
              url: server.mcpUrl,
              headers,
              permissionMode: item.permissionMode,
            });
            mcpSummaries.push({
              canonicalKey: plugin.canonicalKey,
              title: server.title,
              status: `연결됨 (${server.transport} · ${modeLabel})`,
            });
            mcpCacheMeta.push({
              pluginItemId: plugin.id,
              serverKey: server.serverKey,
              canonicalKey: plugin.canonicalKey,
              title: server.title,
              cachedToolNames: server.cachedTools.map((t) => t.name),
              cachedToolsTokenEstimate: server.cachedToolsTokenEstimate,
              toolsSyncedAt: server.toolsSyncedAt,
            });
          }
          continue;
        }
        const detail = await this.catalog.getMcpByKey(item.canonicalKey, principal);
        if (!detail) continue;
        const transport = String(detail.spec.transport ?? "").toLowerCase();
        const url = typeof detail.spec.url === "string" ? detail.spec.url.trim() : "";
        if (detail.status === "verified" && (transport === "http" || transport === "sse") && url) {
          const headers = AssistantService.extractStringRecord(detail.spec.headers);
          remoteMcpTargets.push({
            canonicalKey: detail.canonicalKey,
            title: detail.title,
            transport,
            url,
            headers,
            permissionMode: item.permissionMode,
          });
          mcpSummaries.push({
            canonicalKey: detail.canonicalKey,
            title: detail.title,
            status: `연결됨 (${transport} · ${modeLabel})`,
          });
          mcpCacheMeta.push({
            pluginItemId: detail.id,
            serverKey: "default",
            canonicalKey: detail.canonicalKey,
            title: detail.title,
            cachedToolNames: [],
            cachedToolsTokenEstimate: 0,
            toolsSyncedAt: null,
          });
        }
      } else if (item.itemType === "app") {
        const plugin = await resolveCachedPlugin(slug, "app");
        // 워크스페이스에 승인·설치된 앱만 컨텍스트·런타임 도구로 노출해 미승인 앱 노출을 차단합니다.
        if (!plugin || !plugin.installed) continue;
        const hasPackageSkills = plugin.skills !== undefined;
        let appendedSkill = false;
        if (hasPackageSkills) {
          for (const skill of plugin.skills!) {
            if (!AssistantService.isSkillEligibleForCaps(skill, agentCaps)) continue;
            appendedSkill = true;
            equippedSkills.push({
              canonicalKey: plugin.canonicalKey,
              pluginSlug: plugin.slug,
              pluginTitle: plugin.title,
              slug: skill.slug,
              title: skill.title,
              description: `${skill.description} [권한: ${modeLabel}]`.trim(),
              descriptionTokenEstimate: skill.descriptionTokenEstimate,
              launchUrl: plugin.launchUrl ?? plugin.homepageUrl ?? null,
            });
          }
        } else if (plugin.hasSkill) {
          const fallbackRequires = SkillEligibilityPolicy.parseRequiresFromFrontmatter(
            plugin.contentBody,
            undefined,
            plugin.slug,
          );
          if (SkillEligibilityPolicy.evaluateSkillEligibility(fallbackRequires, agentCaps).eligible) {
            appendedSkill = true;
            equippedSkills.push({
              canonicalKey: plugin.canonicalKey,
              slug: plugin.slug,
              title: plugin.title,
              description: `${plugin.description ?? ""} [권한: ${modeLabel}]`.trim(),
              launchUrl: plugin.launchUrl ?? plugin.homepageUrl ?? null,
            });
          }
        }

        const hasPackageMcps = Boolean(plugin.mcpServers && plugin.mcpServers.length > 0);
        if (hasPackageMcps) {
          for (const server of plugin.mcpServers!) {
            const headers =
              Object.keys(server.headers).length > 0 ? { ...server.headers } : undefined;
            remoteMcpTargets.push({
              canonicalKey: plugin.canonicalKey,
              title: server.title,
              transport: server.transport,
              url: server.mcpUrl,
              headers,
              permissionMode: item.permissionMode,
            });
            mcpSummaries.push({
              canonicalKey: plugin.canonicalKey,
              title: server.title,
              status: `연결됨 (${server.transport} · ${modeLabel})`,
            });
            mcpCacheMeta.push({
              pluginItemId: plugin.id,
              serverKey: server.serverKey,
              canonicalKey: plugin.canonicalKey,
              title: server.title,
              cachedToolNames: server.cachedTools.map((t) => t.name),
              cachedToolsTokenEstimate: server.cachedToolsTokenEstimate,
              toolsSyncedAt: server.toolsSyncedAt,
            });
          }
        } else if (plugin.mcpUrl) {
          remoteMcpTargets.push({
            canonicalKey: plugin.canonicalKey,
            title: plugin.title,
            transport: plugin.mcpTransport ?? "http",
            url: plugin.mcpUrl,
            headers: plugin.mcpHeaders,
            permissionMode: item.permissionMode,
          });
          mcpSummaries.push({
            canonicalKey: plugin.canonicalKey,
            title: plugin.title,
            status: `연결됨 (${plugin.mcpTransport ?? "http"} · ${modeLabel})`,
          });
          mcpCacheMeta.push({
            pluginItemId: plugin.id,
            serverKey: "default",
            canonicalKey: plugin.canonicalKey,
            title: plugin.title,
            cachedToolNames: [],
            cachedToolsTokenEstimate: 0,
            toolsSyncedAt: null,
          });
        } else if (!appendedSkill && !hasPackageSkills && !plugin.hasSkill) {
          equippedApps.push({
            canonicalKey: plugin.canonicalKey,
            slug: plugin.slug,
            title: plugin.title,
            description: plugin.description ?? "",
            launchUrl: plugin.launchUrl ?? plugin.homepageUrl ?? null,
          });
        }
      } else {
        const plugin = await resolveCachedPlugin(slug, item.itemType);
        if (!plugin) continue;
        if (plugin.skills !== undefined) {
          for (const skill of plugin.skills) {
            if (!AssistantService.isSkillEligibleForCaps(skill, agentCaps)) continue;
            equippedSkills.push({
              canonicalKey: plugin.canonicalKey,
              pluginSlug: plugin.slug,
              pluginTitle: plugin.title,
              slug: skill.slug,
              title: skill.title,
              description: `${skill.description} [권한: ${modeLabel}]`.trim(),
              descriptionTokenEstimate: skill.descriptionTokenEstimate,
              launchUrl: plugin.launchUrl ?? plugin.homepageUrl ?? null,
            });
          }
        } else {
          equippedSkills.push({
            canonicalKey: plugin.canonicalKey,
            slug: plugin.slug,
            title: plugin.title,
            description: `[권한: ${modeLabel}]`,
          });
        }
        if (plugin.mcpServers && plugin.mcpServers.length > 0) {
          for (const server of plugin.mcpServers) {
            const headers =
              Object.keys(server.headers).length > 0 ? { ...server.headers } : undefined;
            remoteMcpTargets.push({
              canonicalKey: plugin.canonicalKey,
              title: server.title,
              transport: server.transport,
              url: server.mcpUrl,
              headers,
              permissionMode: item.permissionMode,
            });
            mcpSummaries.push({
              canonicalKey: plugin.canonicalKey,
              title: server.title,
              status: `연결됨 (${server.transport} · ${modeLabel})`,
            });
            mcpCacheMeta.push({
              pluginItemId: plugin.id,
              serverKey: server.serverKey,
              canonicalKey: plugin.canonicalKey,
              title: server.title,
              cachedToolNames: server.cachedTools.map((t) => t.name),
              cachedToolsTokenEstimate: server.cachedToolsTokenEstimate,
              toolsSyncedAt: server.toolsSyncedAt,
            });
          }
        }
      }
    }

    return { equippedSkills, equippedApps, remoteMcpTargets, mcpSummaries, mcpCacheMeta };
  }

  private resolveWindowForModel(params: {
    providerId?: string | null;
    modelId?: string | null;
  }): {
    modelId: string | null;
    tokens: number;
    source: "discovered" | "catalog" | "fallback";
  } {
    const modelId = params.modelId?.trim() || null;
    const discoveredLimit =
      params.providerId && modelId && this.modelDiscovery
        ? this.modelDiscovery.findCachedContextWindow(
            params.providerId,
            modelId,
            this.clock.now().getTime(),
          )
        : null;
    const resolved = ContextBudgetPolicy.resolveModelContextWindow(modelId, discoveredLimit);
    return { modelId, tokens: resolved.tokens, source: resolved.source };
  }

  private applyRuntimeContextProtection(params: {
    profile: AssistantProfile;
    principal: AuthPrincipal;
    llm: AgentLlmConfig | null;
    customInstructions: string;
    pinnedKnowledgeMarkdown: string;
    equippedSkills: ReadonlyArray<EquippedSkillSummary>;
    equippedApps: ReadonlyArray<{
      canonicalKey: string;
      slug: string;
      title: string;
      description: string;
      launchUrl: string | null;
    }>;
    mcpSummaries: ReadonlyArray<{ canonicalKey: string; title: string; status: string }>;
    mcpCacheMeta: ReadonlyArray<McpServerCacheMeta>;
    mcpSession: RemoteMcpSession;
    coreTools: ReadonlyArray<AgentRuntimeTool>;
    memories: ReadonlyArray<AssistantMemory>;
    memoryMode?: "personal" | "room" | "org";
    relevantOntology: ReadonlyArray<{
      entityKey: string;
      title: string;
      summary: string;
      status: string;
    }>;
    rollingSummary: string;
  }): { mergedTools: AgentRuntimeTool[]; instructions: string } {
    const windowInfo = this.resolveWindowForModel({
      providerId: params.profile.preferredProviderId,
      modelId: params.llm?.model ?? params.profile.preferredModel,
    });
    const liveMcpTokens = params.mcpSession.tools.reduce(
      (sum, tool) =>
        sum +
        estimateMcpToolTokens({
          name: tool.rawName ?? tool.name,
          description: tool.description,
          inputJsonSchema: tool.inputJsonSchema,
        }),
      0,
    );
    const cachedMcpTokens = params.mcpCacheMeta.reduce(
      (sum, meta) => sum + meta.cachedToolsTokenEstimate,
      0,
    );
    const mcpToolsTotalTokens = params.mcpSession.tools.length > 0 ? liveMcpTokens : cachedMcpTokens;
    const hasRemoteMcp = params.mcpSession.tools.length > 0 || params.mcpCacheMeta.length > 0;

    const protection = ContextBudgetPolicy.applyOverflowProtection({
      windowTokens: windowInfo.tokens,
      skills: params.equippedSkills,
      mcpToolsTotalTokens,
      hasRemoteMcp,
    });

    const serverKeyByCanonicalKey = new Map<string, string>();
    for (const meta of params.mcpCacheMeta) {
      serverKeyByCanonicalKey.set(meta.canonicalKey, meta.serverKey);
    }

    const mcpToolsToInject =
      protection.useMcpToolSearch && params.mcpSession.tools.length > 0
        ? this.toolBuilder.buildMcpToolSearchTools(params.mcpSession.tools, serverKeyByCanonicalKey)
        : params.mcpSession.tools;

    const mergedTools = AssistantService.mergeTools(params.coreTools, mcpToolsToInject);
    const instructions = ContextBudgetPolicy.buildInstructions({
      assistantName: params.profile.name,
      userDisplayName: params.principal.displayName,
      userRole: params.principal.role,
      customInstructions: params.customInstructions,
      pinnedKnowledgeMarkdown: params.pinnedKnowledgeMarkdown,
      equippedSkills: protection.skills,
      equippedApps: params.equippedApps,
      equippedMcpSummaries: params.mcpSummaries,
      mcpToolSearchActive: protection.useMcpToolSearch,
      memories: params.memories,
      memoryMode: params.memoryMode,
      relevantOntology: params.relevantOntology,
      rollingSummary: params.rollingSummary,
    });

    return { mergedTools, instructions };
  }

  private scheduleStaleMcpCacheRefresh(
    mcpCacheMeta: ReadonlyArray<McpServerCacheMeta>,
    mcpSession: RemoteMcpSession,
  ): void {
    if (
      mcpCacheMeta.length === 0 ||
      typeof this.catalog.updatePluginMcpToolsCache !== "function"
    ) {
      return;
    }
    const warningKeys = new Set(mcpSession.warnings.map((w) => w.canonicalKey));
    const now = this.clock.now();
    const nowMs = now.getTime();
    const singleServer = mcpCacheMeta.length === 1;

    for (const meta of mcpCacheMeta) {
      if (warningKeys.has(meta.canonicalKey)) continue;
      const serverTools = mcpSession.tools.filter((tool) => {
        if (tool.targetCanonicalKey) {
          return tool.targetCanonicalKey === meta.canonicalKey;
        }
        return singleServer;
      });
      const observedToolNames = serverTools.map((tool) => tool.rawName ?? tool.name);
      const isStale = ContextBudgetPolicy.isMcpCacheStale({
        toolsSyncedAt: meta.toolsSyncedAt,
        cachedToolNames: meta.cachedToolNames,
        observedToolNames,
        nowMs,
      });
      if (!isStale) continue;

      void this.refreshMcpCacheInBackground(meta, serverTools, now);
    }
  }

  private async refreshMcpCacheInBackground(
    meta: McpServerCacheMeta,
    liveTools: ReadonlyArray<AgentRuntimeTool>,
    syncedAt: Date,
  ): Promise<void> {
    try {
      const tools = liveTools.map((tool) => {
        const name = tool.rawName ?? tool.name;
        return {
          name,
          description: tool.description,
          tokenEstimate: estimateMcpToolTokens({
            name,
            description: tool.description,
            inputJsonSchema: tool.inputJsonSchema,
          }),
        };
      });
      const totalTokens = tools.reduce((sum, t) => sum + t.tokenEstimate, 0);
      await this.catalog.updatePluginMcpToolsCache(meta.pluginItemId, meta.serverKey, {
        toolCount: tools.length,
        toolsTokenEstimate: totalTokens,
        tools,
        syncedAt,
      });
    } catch {
      // Lazy Stale 캐시 보정 실패는 현재 대화 응답에 절대 전파하지 않습니다.
    }
  }

  private static extractPluginMcpRefs(plugin: ResolvedPluginInfo): string[] {
    const refs: string[] = [];
    if (plugin.mcpServers && plugin.mcpServers.length > 0) {
      refs.push(plugin.slug);
      for (const server of plugin.mcpServers) {
        if (server.serverKey) refs.push(server.serverKey);
      }
      return refs;
    }
    if (plugin.mcpUrl || plugin.itemType === "mcp") {
      refs.push(plugin.slug);
    }
    return refs;
  }

  private static isSkillEligibleForCaps(
    skill: { slug: string; runtime?: CatalogRuntime; requires?: ReadonlyArray<string> },
    agentCaps: ReadonlyArray<string>,
  ): boolean {
    const requires =
      skill.requires && skill.requires.length > 0
        ? SkillEligibilityPolicy.normalizeRequires(skill.requires)
        : SkillEligibilityPolicy.parseRequiresFromFrontmatter(
            undefined,
            skill.runtime,
            skill.slug,
          );
    return SkillEligibilityPolicy.evaluateSkillEligibility(requires, agentCaps).eligible;
  }

  private static isPluginConnectable(plugin: ResolvedPluginInfo): boolean {
    if (typeof plugin.agentConnectable === "boolean") {
      return plugin.agentConnectable;
    }
    const hasSkills = plugin.skills
      ? plugin.skills.length > 0 || Boolean(plugin.hasSkill)
      : Boolean(plugin.hasSkill);
    const hasMcps =
      plugin.mcpServers && plugin.mcpServers.length > 0 ? true : Boolean(plugin.mcpUrl);
    return hasSkills || hasMcps;
  }

  private static permissionModeLabel(mode: AssistantPermissionMode): string {
    if (mode === "read_only") return "읽기 전용";
    if (mode === "auto_allow") return "자동 허용";
    return "쓰기 시 확인";
  }

  async listRoomMemorySummaries(roomId: string, limit = 100): Promise<RoomMemorySummary[]> {
    const items = await this.tx.inReadTx(() => this.repo.listRoomMemories(roomId, limit));
    return items.map((m) => ({
      id: m.id,
      roomId: m.roomId ?? roomId,
      profileId: m.profileId,
      ownerUserId: m.ownerUserId,
      category: m.category,
      content: m.content,
      importance: m.importance,
      createdAt: m.createdAt.toISOString(),
      updatedAt: m.updatedAt.toISOString(),
    }));
  }

  async createRoomMemorySummary(params: {
    roomId: string;
    ownerUserId: string;
    profileId?: string | null;
    category: AssistantMemoryCategory;
    content: string;
    importance?: number;
  }): Promise<RoomMemorySummary> {
    const memory = AssistantMemory.createRoomShared({
      id: crypto.randomUUID(),
      roomId: params.roomId,
      profileId: params.profileId ?? null,
      ownerUserId: params.ownerUserId,
      category: params.category,
      content: params.content,
      importance: params.importance,
      now: this.clock.now(),
    });
    await this.tx.inWriteTx(async () => {
      await this.repo.saveMemory(memory);
    });
    return {
      id: memory.id,
      roomId: memory.roomId ?? params.roomId,
      profileId: memory.profileId,
      ownerUserId: memory.ownerUserId,
      category: memory.category,
      content: memory.content,
      importance: memory.importance,
      createdAt: memory.createdAt.toISOString(),
      updatedAt: memory.updatedAt.toISOString(),
    };
  }

  async deleteRoomMemoryByRoom(roomId: string, memoryId: string): Promise<boolean> {
    const memory = await this.tx.inReadTx(() => this.repo.findMemoryById(memoryId));
    if (!memory || !memory.isRoomMemoryOf(roomId)) {
      return false;
    }
    memory.softDelete(this.clock.now());
    await this.tx.inWriteTx(async () => {
      await this.repo.saveMemory(memory);
    });
    return true;
  }

  private async loadRelevantRoomMemories(
    roomId: string,
    queryText: string,
  ): Promise<AssistantMemory[]> {
    const matched = await this.repo.searchRoomMemories(roomId, queryText, 6);
    if (matched.length >= 6) return matched;
    const recent = await this.repo.listRoomMemories(roomId, 8);
    const seen = new Set(matched.map((m) => m.id));
    const merged = [...matched];
    for (const item of recent) {
      if (!seen.has(item.id)) {
        merged.push(item);
        seen.add(item.id);
      }
      if (merged.length >= 8) break;
    }
    return merged;
  }

  private async loadRelevantMemories(
    profile: AssistantProfile,
    ownerUserId: string,
    queryText: string,
  ): Promise<AssistantMemory[]> {
    const includeLegacyUnscoped = profile.scope === "personal" && profile.isDefault;
    const matched = await this.repo.searchMemoriesByProfile({
      profileId: profile.id,
      scope: profile.scope,
      ownerUserId,
      includeLegacyUnscoped,
      query: queryText,
      limit: 6,
    });
    if (matched.length >= 6) return matched;
    const recent = await this.repo.listMemoriesByProfile({
      profileId: profile.id,
      scope: profile.scope,
      ownerUserId,
      includeLegacyUnscoped,
      limit: 8,
    });
    const seen = new Set(matched.map((m) => m.id));
    const merged = [...matched];
    for (const item of recent) {
      if (!seen.has(item.id)) {
        merged.push(item);
        seen.add(item.id);
      }
      if (merged.length >= 8) break;
    }
    return merged;
  }

  private async loadPinnedKnowledgeMarkdown(): Promise<string> {
    if (typeof this.ontology.getPinnedSummary !== "function") {
      return "";
    }
    try {
      const pinned = await this.ontology.getPinnedSummary({ limit: 20 });
      return pinned.markdown.trim();
    } catch {
      return "";
    }
  }

  private async loadRelevantOntology(
    queryText: string,
  ): Promise<Array<{ entityKey: string; title: string; summary: string; status: string }>> {
    const keyword = queryText
      .replace(/[^\p{L}\p{N}._-]+/gu, " ")
      .trim()
      .split(/\s+/)
      .filter((w) => w.length >= 2)
      .slice(0, 3)
      .join(" ");
    if (!keyword) return [];

    const res = await this.ontology.searchEntities({
      q: keyword,
      status: "verified",
      size: 6,
    });
    return res.items.map((e) => ({
      entityKey: e.entityKey,
      title: e.title,
      summary: e.summary,
      status: e.status,
    }));
  }

  private static mergeTools(
    coreTools: ReadonlyArray<AgentRuntimeTool>,
    mcpTools: ReadonlyArray<AgentRuntimeTool>,
  ): AgentRuntimeTool[] {
    const usedNames = new Set(coreTools.map((t) => t.name));
    const merged = [...coreTools];
    for (const mcpTool of mcpTools) {
      let name = mcpTool.name;
      if (usedNames.has(name)) {
        name = `mcp_${name}`;
      }
      usedNames.add(name);
      merged.push({ ...mcpTool, name });
    }
    return merged;
  }

  private static defaultModelFor(provider: LlmProviderType): string {
    if (provider === "anthropic") return "claude-sonnet-4-5";
    if (provider === "google") return "gemini-3.5-flash";
    return "gpt-4o-mini";
  }

  private static extractStringRecord(raw: unknown): Record<string, string> | undefined {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === "string") out[k] = v;
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }

  private static toMessageView(msg: {
    id: string;
    seq: number;
    role: "user" | "assistant";
    content: string;
    toolCalls: AssistantToolCallRecord[];
    modelUsed: string | null;
    inputTokens?: number;
    outputTokens?: number;
    estimatedCostUsd?: number;
    createdAt: Date;
  }): AssistantMessageView {
    return {
      id: msg.id,
      seq: msg.seq,
      role: msg.role,
      content: msg.content,
      toolCalls: msg.toolCalls,
      modelUsed: msg.modelUsed,
      inputTokens: msg.inputTokens ?? 0,
      outputTokens: msg.outputTokens ?? 0,
      estimatedCostUsd: msg.estimatedCostUsd ?? 0,
      createdAt: msg.createdAt.toISOString(),
    };
  }

  private static toBotSummary(profile: AssistantProfile): BotSummary {
    return {
      id: profile.id,
      publicId: profile.publicId,
      scope: profile.scope,
      ownerUserId: profile.ownerUserId,
      name: profile.name,
      description: profile.description,
      avatarShape: profile.avatarShape,
      avatarColor: profile.avatarColor,
      avatarStyle: profile.avatarStyle,
      avatarUrl: profile.avatarUrl,
      avatarDominantColor: profile.avatarDominantColor,
      handle: profile.handle,
      engine: profile.engine,
      acpEndpoint: profile.acpEndpoint,
      thinkingLevel: profile.thinkingLevel,
      invokeScope: profile.invokeScope,
      coreConnections: { ...profile.coreConnections },
      disabledEquipmentKeys: [...profile.disabledEquipmentKeys],
      isDefault: profile.isDefault,
      isSystemAgent: profile.isSystemAgent(),
      deletedAt: profile.deletedAt?.toISOString() ?? null,
    };
  }

  private async dispatchAiQuotaAlertsIfNeeded(userId: string, displayName: string): Promise<void> {
    if (!this.identity || !this.notifications) return;
    try {
      const alert = await this.identity.consumeAiQuotaAlert(userId);
      if (!alert || !alert.crossedWarningThreshold) return;
      const adminIds = await this.identity.listAdminUserIds();
      const recipients = Array.from(new Set([userId, ...adminIds]));
      const percentLabel = `${alert.crossedWarningThreshold}%`;
      await this.notifications.send({
        userIds: recipients,
        appSlug: null,
        title: `월간 AI 토큰 사용량 ${percentLabel} 도달 (${displayName})`,
        body: `${alert.monthKey} 기준 ${alert.usedOrgTokens.toLocaleString("ko-KR")} / ${(alert.monthlyTokenLimit ?? 0).toLocaleString("ko-KR")} 토큰(${alert.usagePercent}%)을 사용했습니다.${alert.enforceHardBlock ? " 100% 도달 시 회사 공용 키 호출이 차단됩니다." : ""}`,
        deepLinkPath: "/account",
      });
    } catch {
      // 알림 발송 실패가 AI 응답 흐름을 중단시키지 않도록 보호합니다.
    }
  }

  private static toApprovalView(approval: AssistantApproval): AssistantApprovalView {
    return {
      id: approval.id,
      threadId: approval.threadId,
      messageId: approval.messageId,
      toolName: approval.toolName,
      title: approval.title,
      summary: approval.summary,
      toolArgs: structuredClone(approval.toolArgs as Record<string, unknown>),
      status: approval.status,
      resultSummary: approval.resultSummary,
      decidedAt: approval.decidedAt?.toISOString() ?? null,
      createdAt: approval.createdAt.toISOString(),
    };
  }
}

export interface PreparedStreamContext {
  profile: AssistantProfile;
  thread: AssistantThread;
  llm: AgentLlmConfig | null;
  externalWorker: AgentExternalWorkerConfig | null;
}

export interface StreamTurnOptions {
  onEvent: (event: string, payload: unknown) => void;
  abortSignal?: AbortSignal;
}

interface McpServerCacheMeta {
  pluginItemId: string;
  serverKey: string;
  canonicalKey: string;
  title: string;
  cachedToolNames: string[];
  cachedToolsTokenEstimate: number;
  toolsSyncedAt: string | null;
}

interface ResolvedEquipmentsResult {
  equippedSkills: EquippedSkillSummary[];
  equippedApps: Array<{
    canonicalKey: string;
    slug: string;
    title: string;
    description: string;
    launchUrl: string | null;
  }>;
  remoteMcpTargets: RemoteMcpTarget[];
  mcpSummaries: Array<{ canonicalKey: string; title: string; status: string }>;
  mcpCacheMeta: McpServerCacheMeta[];
}
