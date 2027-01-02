import { describe, expect, it, vi } from "vitest";
import { getEnv } from "../src/shared/config/env";
import { BusinessException } from "../src/shared/error/business-exception";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { encryptSecret } from "../src/shared/security/secret-box";
import type { CatalogFacade } from "../src/modules/catalog";
import type { FeedFacade } from "../src/modules/feed";
import type { AuthPrincipal } from "../src/modules/identity";
import type { OntologyFacade } from "../src/modules/ontology";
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
import type { AssistantMemory } from "../src/modules/assistant/domain/memory/assistant-memory";
import type { AssistantProfile } from "../src/modules/assistant/domain/profile/assistant-profile";
import { LlmProvider } from "../src/modules/assistant/domain/provider/llm-provider";
import type { LlmProviderRepository } from "../src/modules/assistant/domain/provider/llm-provider.repository";
import type { AssistantApproval } from "../src/modules/assistant/domain/thread/assistant-approval";
import type { AssistantThread } from "../src/modules/assistant/domain/thread/assistant-thread";
import { UsageCostPolicy } from "../src/modules/assistant/domain/usage-cost.policy";

describe("AssistantService 스트리밍 · 승인 카드 · 봇 스튜디오(조직/개인 멀티 봇) · 기억 격리", () => {
  const adminUser: AuthPrincipal = {
    userId: "00000000-0000-4000-8000-000000000001",
    email: "owner@example.org",
    displayName: "Owner",
    role: "owner",
    authType: "session",
    scopes: [],
    allowedProjectIds: null,
  };

  const userA: AuthPrincipal = {
    userId: "00000000-0000-4000-8000-000000000a01",
    email: "alice@example.org",
    displayName: "Alice",
    role: "member",
    authType: "session",
    scopes: [],
    allowedProjectIds: null,
  };

  const userB: AuthPrincipal = {
    userId: "00000000-0000-4000-8000-000000000b02",
    email: "bob@example.org",
    displayName: "Bob",
    role: "member",
    authType: "session",
    scopes: [],
    allowedProjectIds: null,
  };

  function createHarness() {
    const now = new Date("2026-12-17T10:00:00Z");
    const profiles = new Map<string, AssistantProfile>();
    const equipments = new Map<string, StoredAssistantEquipment[]>();
    const memories = new Map<string, AssistantMemory>();
    const threads = new Map<string, AssistantThread>();
    const messages = new Map<string, StoredAssistantMessage[]>();
    const approvals = new Map<string, AssistantApproval>();

    const env = getEnv();
    const provider = LlmProvider.create({
      id: "00000000-0000-4000-8000-000000000901",
      name: "Test OpenAI",
      providerType: "openai",
      defaultModel: "gpt-4o-mini",
      apiKeyEncrypted: encryptSecret(
        "dummy-key-1234567890",
        env.FELLOW_SECRET_KEY ?? env.SESSION_SECRET,
      ),
      apiKeyHint: "dumm...7890",
      isDefault: true,
      enabled: true,
      createdBy: null,
      now,
    });

    const tx: TxManager = {
      inWriteTx: (fn) => fn(),
      inReadTx: (fn) => fn(),
      current: () => ({}) as never,
    };

    const matchesMemory = (
      m: AssistantMemory,
      params: {
        profileId: string;
        scope: "personal" | "team" | "org";
        ownerUserId: string;
        includeLegacyUnscoped?: boolean;
      },
    ) => {
      if (m.deletedAt !== null) return false;
      if (m.roomId !== null || m.scope === "team") return false;
      if (params.scope === "org") {
        return m.scope === "org" && m.profileId === params.profileId;
      }
      if (m.scope !== "personal" || m.ownerUserId !== params.ownerUserId) return false;
      if (params.includeLegacyUnscoped) {
        return m.profileId === params.profileId || m.profileId === null;
      }
      return m.profileId === params.profileId;
    };

    const repo: AssistantRepository = {
      findPersonalProfileByOwner: async (ownerId) =>
        Array.from(profiles.values()).find(
          (p) => p.scope === "personal" && p.ownerUserId === ownerId && p.deletedAt === null,
        ) ?? null,
      findProfileById: async (id) => {
        const p = profiles.get(id);
        return p && p.deletedAt === null ? p : null;
      },
      findProfilesByIds: async (ids) =>
        ids
          .map((id) => profiles.get(id))
          .filter((p): p is AssistantProfile => Boolean(p && p.deletedAt === null)),
      listAccessibleProfiles: async (userId) =>
        Array.from(profiles.values()).filter((p) => p.canBeReadBy(userId)),
      listOrgProfiles: async () =>
        Array.from(profiles.values()).filter((p) => p.scope === "org" && p.deletedAt === null),
      saveProfile: async (p) => {
        profiles.set(p.id, p);
      },
      listEquipments: async (profileId) => equipments.get(profileId) ?? [],
      listEquipmentsByCanonicalKey: async (canonicalKey) =>
        Array.from(equipments.values())
          .flat()
          .filter((e) => e.canonicalKey === canonicalKey),
      listEquipmentsByProfileIds: async (profileIds) => {
        const map = new Map<string, StoredAssistantEquipment[]>();
        for (const id of profileIds) {
          map.set(id, equipments.get(id) ?? []);
        }
        return map;
      },
      upsertEquipment: async (params) => {
        const list = equipments.get(params.profileId) ?? [];
        const existing = list.find((e) => e.canonicalKey === params.canonicalKey);
        if (existing) {
          existing.enabled = params.enabled ?? true;
          existing.permissionMode = params.permissionMode ?? existing.permissionMode;
          existing.updatedAt = params.now;
        } else {
          list.push({
            id: params.id,
            profileId: params.profileId,
            itemType: params.itemType,
            canonicalKey: params.canonicalKey,
            enabled: params.enabled ?? true,
            permissionMode: params.permissionMode ?? "ask_write",
            createdAt: params.now,
            updatedAt: params.now,
          });
        }
        equipments.set(params.profileId, list);
      },
      removeEquipment: async (profileId, key) => {
        const list = equipments.get(profileId) ?? [];
        const next = list.filter((e) => e.canonicalKey !== key);
        equipments.set(profileId, next);
        return next.length !== list.length;
      },
      findMemoryById: async (id) => memories.get(id) ?? null,
      listPersonalMemories: async (ownerId, limit) =>
        Array.from(memories.values())
          .filter((m) => m.canBeAccessedBy(ownerId))
          .slice(0, limit),
      listMemoriesByProfile: async (params) =>
        Array.from(memories.values())
          .filter((m) => matchesMemory(m, params))
          .slice(0, params.limit),
      countMemoriesByProfiles: async (params) => {
        const map = new Map<string, number>();
        for (const profile of params.profiles) {
          const count = Array.from(memories.values()).filter((m) =>
            matchesMemory(m, {
              profileId: profile.id,
              scope: profile.scope,
              ownerUserId: params.ownerUserId,
              includeLegacyUnscoped: profile.includeLegacyUnscoped,
            }),
          ).length;
          map.set(profile.id, count);
        }
        return map;
      },
      searchPersonalMemories: async (ownerId, _q, limit) =>
        Array.from(memories.values())
          .filter((m) => m.canBeAccessedBy(ownerId))
          .slice(0, limit),
      searchMemoriesByProfile: async (params) =>
        Array.from(memories.values())
          .filter((m) => matchesMemory(m, params))
          .slice(0, params.limit),
      listRoomMemories: async (roomId, limit) =>
        Array.from(memories.values())
          .filter((m) => m.isRoomMemoryOf(roomId))
          .slice(0, limit),
      searchRoomMemories: async (roomId, query, limit) => {
        const q = query.trim().toLowerCase();
        return Array.from(memories.values())
          .filter((m) => m.isRoomMemoryOf(roomId) && (!q || m.content.toLowerCase().includes(q)))
          .slice(0, limit);
      },
      saveMemory: async (m) => {
        memories.set(m.id, m);
      },
      findThreadById: async (id) => threads.get(id) ?? null,
      saveThread: async (t) => {
        threads.set(t.id, t);
      },
      listThreadMessages: async (threadId) => messages.get(threadId) ?? [],
      getNextMessageSeq: async (threadId) => (messages.get(threadId)?.length ?? 0) + 1,
      appendMessage: async (msg) => {
        const list = messages.get(msg.threadId) ?? [];
        list.push(msg);
        messages.set(msg.threadId, list);
      },
      findApprovalById: async (id) => approvals.get(id) ?? null,
      saveApproval: async (a) => {
        approvals.set(a.id, a);
      },
      countPendingApprovals: async (ownerId) =>
        Array.from(approvals.values()).filter(
          (a) => a.ownerUserId === ownerId && a.status === "pending",
        ).length,
    };

    const query: AssistantQuery = {
      listLlmProviders: async () => [],
      listThreadsByOwner: async (ownerId, _limit, profileId) =>
        Array.from(threads.values())
          .filter((t) => t.isOwnedBy(ownerId) && (!profileId || t.profileId === profileId))
          .map((t) => ({
            id: t.id,
            profileId: t.profileId,
            title: t.title,
            lastMessageAt: t.lastMessageAt.toISOString(),
            createdAt: t.createdAt.toISOString(),
            pendingApprovalCount: 0,
          })),
      getThreadDetailByOwner: async (threadId, ownerId) => {
        const t = threads.get(threadId);
        if (!t || !t.isOwnedBy(ownerId)) return null;
        return {
          id: t.id,
          profileId: t.profileId,
          title: t.title,
          rollingSummary: t.rollingSummary,
          lastMessageAt: t.lastMessageAt.toISOString(),
          createdAt: t.createdAt.toISOString(),
          messages: (messages.get(threadId) ?? []).map((m) => ({
            id: m.id,
            seq: m.seq,
            role: m.role,
            content: m.content,
            toolCalls: m.toolCalls,
            modelUsed: m.modelUsed,
            inputTokens: m.inputTokens ?? 0,
            outputTokens: m.outputTokens ?? 0,
            estimatedCostUsd: m.estimatedCostUsd ?? 0,
            createdAt: m.createdAt.toISOString(),
          })),
          approvals: Array.from(approvals.values())
            .filter((a) => a.threadId === threadId && a.ownerUserId === ownerId)
            .map((a) => ({
              id: a.id,
              threadId: a.threadId,
              messageId: a.messageId,
              toolName: a.toolName,
              title: a.title,
              summary: a.summary,
              toolArgs: { ...a.toolArgs },
              status: a.status,
              resultSummary: a.resultSummary,
              decidedAt: a.decidedAt?.toISOString() ?? null,
              createdAt: a.createdAt.toISOString(),
            })),
        };
      },
      listMemoriesByOwner: async (ownerId) =>
        Array.from(memories.values())
          .filter((m) => m.canBeAccessedBy(ownerId))
          .map((m) => ({
            id: m.id,
            profileId: m.profileId,
            category: m.category,
            content: m.content,
            importance: m.importance,
            sourceThreadId: m.sourceThreadId,
            createdAt: m.createdAt.toISOString(),
            updatedAt: m.updatedAt.toISOString(),
          })),
      listMemoriesByProfile: async (params) =>
        Array.from(memories.values())
          .filter((m) => matchesMemory(m, params))
          .map((m) => ({
            id: m.id,
            profileId: m.profileId,
            category: m.category,
            content: m.content,
            importance: m.importance,
            sourceThreadId: m.sourceThreadId,
            createdAt: m.createdAt.toISOString(),
            updatedAt: m.updatedAt.toISOString(),
          })),
      listMessagesByThread: async () => [],
      listApprovalsByThread: async () => [],
      getBotStats: async (params) => {
        const mems = Array.from(memories.values()).filter((m) => matchesMemory(m, params));
        return {
          profileId: params.profileId,
          memoryCount: mems.length,
          memoryCapacityMax: UsageCostPolicy.MAX_MEMORY_ITEMS,
          memoryCharsUsed: mems.reduce((acc, m) => acc + m.content.length, 0),
          memoryCharsMax: UsageCostPolicy.MAX_MEMORY_CHARS,
          threadCount: Array.from(threads.values()).filter((t) => t.profileId === params.profileId)
            .length,
          messageCount: 0,
          totalInputTokens: 0,
          totalOutputTokens: 0,
          totalEstimatedCostUsd: 0,
          last30Days: [],
          byModel: [],
        };
      },
    };

    const providerRepo: LlmProviderRepository = {
      findById: async (id) => (id === provider.id ? provider : null),
      findDefaultActive: async () => provider,
      listActive: async () => [provider],
      clearDefaultExcept: async () => undefined,
      save: async () => undefined,
    };

    const searchEntitiesSpy = vi.fn().mockResolvedValue({ items: [], nextCursor: null });
    const getPinnedSummarySpy = vi.fn().mockResolvedValue({
      asOf: now.toISOString(),
      markdown: "[TBox] 유형 2개 · 관계 1개 · 제약 1개\n- 핵심 목차",
      items: [],
      totalPinnedCount: 0,
      truncated: false,
    });
    const createEntitySpy = vi.fn().mockImplementation(async (input) => ({
      id: "00000000-0000-4000-8000-000000000399",
      entityKey: input.entityKey,
      namespace: input.entityKey.split(".")[0],
      domainGroup: input.domainGroup,
      title: input.title ?? input.entityKey,
      summary: input.summary ?? "",
      status: input.directApply ? (input.status ?? "verified") : "needs-review",
      pinned: Boolean(input.pinned),
      validFrom: input.validFrom ?? null,
      validTo: input.validTo ?? null,
      currentRevisionNo: 1,
      sourceChannel: input.sourceChannel ?? "web",
      createdBy: null,
      updatedBy: null,
      attributes: input.attributes,
      outgoingRelations: [],
      incomingRelations: [],
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    }));
    const proposeChangeSpy = vi.fn().mockImplementation(async (input) => {
      if (input.directApply) {
        return {
          entityKey: input.entityKey,
          revisionNo: 2,
          status: "verified",
        };
      }
      return {
        entityKey: input.entityKey,
        revisionNo: 1,
        status: "verified",
        proposalId: "00000000-0000-4000-8000-000000000888",
        proposalStatus: "pending",
      };
    });
    const supersedeEntitySpy = vi.fn().mockImplementation(async (input) => ({
      supersededEntityKey: input.oldEntityKey,
      supersededValidTo: "2026-12-17T09:59:59.999Z",
      createdEntity: {
        id: "00000000-0000-4000-8000-000000000400",
        entityKey: input.newEntityKey,
        namespace: input.newEntityKey.split(".")[0],
        domainGroup: input.domainGroup ?? "products",
        title: input.title ?? input.newEntityKey,
        summary: input.summary ?? "",
        status: "verified",
        pinned: Boolean(input.pinned),
        validFrom: input.effectiveFrom ?? now.toISOString(),
        validTo: input.validTo ?? null,
        currentRevisionNo: 1,
        sourceChannel: input.sourceChannel ?? "web",
        createdBy: null,
        updatedBy: null,
        attributes: input.attributes,
        outgoingRelations: [],
        incomingRelations: [],
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    }));

    const ontology: OntologyFacade = {
      getEntityByKey: async () => null,
      getEntitiesByKeys: async () => new Map(),
      getEntityAttributesByKey: async () => null,
      searchEntities: searchEntitiesSpy,
      analyzeImpact: async () => ({
        rootEntityKey: "product.sample-app",
        rootTitle: "Sample App",
        directEntities: [],
        transitiveEntities: [],
        impactedAssets: [],
      }),
      getProjectContext: async () => ({
        product: null,
        policies: [],
        relatedDomains: [],
        relatedSecrets: [],
      }),
      getPinnedSummary: getPinnedSummarySpy,
      getReviewCandidates: async () => ({
        asOf: now.toISOString(),
        expiringWithinDays: 14,
        constraintViolations: [],
        duplicates: [],
        conflicts: [],
        expiringSoon: [],
        totalCount: 0,
      }),
      getSchema: async () => ({
        entityTypes: [],
        relationTypes: [],
        constraints: [],
      }),
      createEntityType: async () => {
        throw new Error("not used in test");
      },
      updateEntityType: async () => {
        throw new Error("not used in test");
      },
      deleteEntityType: async () => undefined,
      createRelationType: async () => {
        throw new Error("not used in test");
      },
      deleteRelationType: async () => undefined,
      createConstraint: async () => {
        throw new Error("not used in test");
      },
      updateConstraint: async () => {
        throw new Error("not used in test");
      },
      listProposals: async () => [],
      createProposal: async () => {
        throw new Error("not used in test");
      },
      approveProposal: async () => {
        throw new Error("not used in test");
      },
      rejectProposal: async () => {
        throw new Error("not used in test");
      },
      createEntity: createEntitySpy,
      proposeChange: proposeChangeSpy,
      supersedeEntity: supersedeEntitySpy,
    };

    const catalog: CatalogFacade = {
      resolvePluginBySlug: async () => null,
      searchCatalog: async () => ({ items: [], nextCursor: null }),
      getSkillDetail: async (slug) => {
        if (slug === "coding-only") {
          return {
            id: "2",
            itemType: "skill",
            slug: "coding-only",
            canonicalKey: "skill.coding-only",
            title: "코딩 에이전트 전용 스킬",
            description: "로컬 파일·셸 필요",
            visibility: "org_private",
            origin: "local",
            sourceOrigin: "org",
            sourceRepoId: null,
            sourcePath: null,
            audience: "dev",
            runtime: "workspace",
            autonomy: null,
            tier: null,
            status: "verified",
            version: "0.1.0",
            iconUrl: null,
            homepageUrl: null,
            screenshots: [],
            tags: [],
            updatedAt: now.toISOString(),
            feedSourceId: null,
            activation: {},
            spec: {},
            contentBody: "# 코딩 전용",
            refs: [],
            files: [],
            bundleMembers: [],
            createdAt: now.toISOString(),
          };
        }
        return null;
      },
      getSkillFile: async () => null,
      getPluginSkillDetail: async () => null,
      getPluginSkillFile: async () => null,
      updatePluginMcpToolsCache: async () => null,
      getMcpByKey: async (key) => {
        if (key === "mcp.stdio-local") {
          return {
            id: "1",
            itemType: "mcp",
            slug: "stdio-local",
            canonicalKey: "mcp.stdio-local",
            title: "Stdio MCP",
            description: "로컬 프로세스",
            visibility: "org_private",
            origin: "local",
            sourceOrigin: "org",
            sourceRepoId: null,
            sourcePath: null,
            audience: "dev",
            runtime: "workspace",
            autonomy: null,
            tier: null,
            status: "verified",
            version: "0.1.0",
            iconUrl: null,
            homepageUrl: null,
            screenshots: [],
            tags: [],
            updatedAt: now.toISOString(),
            feedSourceId: null,
            activation: {},
            spec: { transport: "stdio", command: "npx" },
            contentBody: null,
            refs: [],
            files: [],
            bundleMembers: [],
            createdAt: now.toISOString(),
          };
        }
        return null;
      },
      listApprovedMcps: async () => [],
      listBundles: async () => [],
      recommendContext: async () => ({ recommendations: [] }),
      pullContext: async ({ projectSlug }) => ({
        projectSlug,
        items: [],
        agentsManagedBlock: "",
        lockFilePath: ".agents/context.lock.json",
        lockEntries: {},
      }),
      checkDrift: async () => ({
        checkedAt: now.toISOString(),
        summary: { up_to_date: 0, outdated: 0, drifted: 0, frozen: 0 },
        items: [],
      }),
      freezeContext: async ({ canonicalKey }) => ({
        canonicalKey,
        mode: "frozen",
        frozenReason: null,
        driftStatus: "frozen",
      }),
      proposeUpstream: async ({ canonicalKey, baseVersion, summary }) => ({
        id: "prop-1",
        canonicalKey,
        baseVersion,
        summary,
        status: "pending",
        createdAt: now.toISOString(),
      }),
    };

    const publishSystemPostSpy = vi.fn().mockResolvedValue({ id: "post-1" });
    const feed: FeedFacade = {
      publishSystemPost: publishSystemPostSpy,
    };

    const runtime: AgentRuntimePort = {
      async *streamTurn(request: AgentTurnRequest): AsyncIterable<AgentStreamEvent> {
        const proposeTool = request.tools.find((t) => t.name === "ontology_propose_change");
        if (proposeTool) {
          yield {
            type: "tool-call",
            callId: "call-1",
            toolName: "ontology_propose_change",
            source: "core",
            args: {
              entityKey: "product.sample-app",
              attributesPatch: { site: "https://v2.example.org" },
              reason: "신규 도메인 반영",
            },
          };
          const out = (await proposeTool.execute({
            entityKey: "product.sample-app",
            attributesPatch: { site: "https://v2.example.org" },
            reason: "신규 도메인 반영",
          })) as { approvalId: string; message: string };
          yield {
            type: "tool-result",
            callId: "call-1",
            toolName: "ontology_propose_change",
            source: "core",
            resultPreview: out.message,
            status: "approval_required",
            approvalId: out.approvalId,
          };
        }
        yield { type: "text-delta", text: "승인 카드를 생성했습니다." };
        yield {
          type: "finish",
          finishReason: "stop",
          usage: { inputTokens: 1200, outputTokens: 350 },
        };
      },
    };

    const mcpClient: ExternalMcpClientPort = {
      connect: async () => ({
        tools: [],
        warnings: [],
        close: async () => undefined,
      }),
    };

    const clock = { now: () => now };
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

    return {
      service,
      toolBuilder,
      searchEntitiesSpy,
      getPinnedSummarySpy,
      createEntitySpy,
      proposeChangeSpy,
      supersedeEntitySpy,
      publishSystemPostSpy,
    };
  }

  it("쓰기 도구 호출 시 승인 카드를 생성하고 토큰·비용 텔레메트리를 기록한다", async () => {
    const { service, proposeChangeSpy } = createHarness();
    const thread = await service.createThread(userA, {});
    const prepared = await service.prepareStreamContext(userA, thread.id);

    const emitted: Array<{ event: string; payload: unknown }> = [];
    await service.streamTurn(userA, prepared, "Sample App 사이트 주소를 갱신 제안해 줘", {
      onEvent: (event, payload) => emitted.push({ event, payload }),
    });

    const doneEvent = emitted.find((e) => e.event === "done")?.payload as {
      message: { inputTokens: number; outputTokens: number; estimatedCostUsd: number };
    };
    expect(doneEvent.message.inputTokens).toBe(1200);
    expect(doneEvent.message.outputTokens).toBe(350);
    expect(doneEvent.message.estimatedCostUsd).toBeGreaterThan(0);

    expect(proposeChangeSpy).not.toHaveBeenCalled();
    const approvalEvent = emitted.find((e) => e.event === "approval-required");
    expect(approvalEvent).toBeDefined();
    const approvalId = (approvalEvent!.payload as { id: string }).id;

    await expect(
      service.decideApproval(userB, approvalId, { decision: "approve" }),
    ).rejects.toThrow(BusinessException);
    expect(proposeChangeSpy).not.toHaveBeenCalled();

    const decided = await service.decideApproval(userA, approvalId, { decision: "approve" });
    expect(decided.status).toBe("executed");
    expect(decided.resultSummary).toContain("00000000-0000-4000-8000-000000000888");
    expect(decided.resultSummary).toContain("verified 유지");
    expect(proposeChangeSpy).toHaveBeenCalledTimes(1);
    expect(proposeChangeSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        entityKey: "product.sample-app",
        directApply: false,
        sourceChannel: "assistant",
      }),
    );
  });

  it("내부 비서는 외부 MCP와 동일한 7개 지식베이스 도구·시간축 필터·sourceChannel='assistant'를 제공한다", async () => {
    const {
      toolBuilder,
      searchEntitiesSpy,
      getPinnedSummarySpy,
      createEntitySpy,
      proposeChangeSpy,
      supersedeEntitySpy,
    } = createHarness();

    const fullTools = toolBuilder.buildCoreTools({
      principal: adminUser,
      threadId: "thread-kb-7",
      onApprovalCreated: () => undefined,
    });
    const ontologyToolNames = fullTools
      .filter((t) => t.name.startsWith("ontology_"))
      .map((t) => t.name)
      .sort();
    expect(ontologyToolNames).toEqual([
      "ontology_create",
      "ontology_get",
      "ontology_impact",
      "ontology_pinned_summary",
      "ontology_propose_change",
      "ontology_search",
      "ontology_supersede",
    ]);

    const readOnlyTools = toolBuilder.buildCoreTools({
      principal: adminUser,
      threadId: "thread-kb-ro",
      includeWriteApprovalTools: false,
      onApprovalCreated: () => undefined,
    });
    expect(
      readOnlyTools.filter((t) => t.name.startsWith("ontology_")).map((t) => t.name).sort(),
    ).toEqual([
      "ontology_get",
      "ontology_impact",
      "ontology_pinned_summary",
      "ontology_search",
    ]);

    const searchTool = fullTools.find((t) => t.name === "ontology_search")!;
    await searchTool.execute({
      q: "api",
      namespace: "service",
      domainGroup: "services",
      asOf: "2026-12-01T00:00:00Z",
      includeExpired: true,
      includeScheduled: true,
      validity: "all",
      size: 5,
    });
    expect(searchEntitiesSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        q: "api",
        namespace: "service",
        domainGroup: "services",
        asOf: "2026-12-01T00:00:00Z",
        includeExpired: true,
        includeScheduled: true,
        validity: "all",
        size: 5,
      }),
    );

    const pinnedTool = fullTools.find((t) => t.name === "ontology_pinned_summary")!;
    await pinnedTool.execute({ asOf: "2026-12-01T00:00:00Z", limit: 15 });
    expect(getPinnedSummarySpy).toHaveBeenCalledWith({
      asOf: "2026-12-01T00:00:00Z",
      limit: 15,
    });

    const createTool = fullTools.find((t) => t.name === "ontology_create")!;
    await createTool.execute({
      entityKey: "service.gateway",
      domainGroup: "services",
      attributes: { name: "Gateway" },
      reason: "직접 등록",
      directApply: true,
    });
    expect(createEntitySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        entityKey: "service.gateway",
        domainGroup: "services",
        directApply: true,
        sourceChannel: "assistant",
      }),
    );

    const proposeTool = fullTools.find((t) => t.name === "ontology_propose_change")!;
    await proposeTool.execute({
      entityKey: "product.sample-app",
      attributesPatch: { tier: "core" },
      reason: "직접 수정",
      directApply: true,
    });
    expect(proposeChangeSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        entityKey: "product.sample-app",
        directApply: true,
        sourceChannel: "assistant",
      }),
    );

    const supersedeTool = fullTools.find((t) => t.name === "ontology_supersede")!;
    await supersedeTool.execute({
      oldEntityKey: "product.old",
      newEntityKey: "product.new",
      domainGroup: "products",
      attributes: { name: "New" },
      reason: "직접 교체",
      directApply: true,
    });
    expect(supersedeEntitySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        oldEntityKey: "product.old",
        newEntityKey: "product.new",
        directApply: true,
        sourceChannel: "assistant",
      }),
    );

    const memberTools = toolBuilder.buildCoreTools({
      principal: userA,
      threadId: "thread-kb-member",
      onApprovalCreated: () => undefined,
    });
    const memberCreate = memberTools.find((t) => t.name === "ontology_create")!;
    const createCountBefore = createEntitySpy.mock.calls.length;
    const memberCreateRes = (await memberCreate.execute({
      entityKey: "service.blocked",
      domainGroup: "services",
      attributes: { name: "Blocked" },
      reason: "일반 멤버 즉시 반영 시도",
      directApply: true,
    })) as { __fellowApprovalRequired?: boolean };
    expect(memberCreateRes.__fellowApprovalRequired).toBe(true);
    expect(createEntitySpy.mock.calls.length).toBe(createCountBefore);

    const memberSupersede = memberTools.find((t) => t.name === "ontology_supersede")!;
    const supersedeCountBefore = supersedeEntitySpy.mock.calls.length;
    const memberSupersedeRes = (await memberSupersede.execute({
      oldEntityKey: "product.old",
      newEntityKey: "product.blocked",
      attributes: { name: "Blocked" },
      reason: "일반 멤버 교체 시도",
      directApply: true,
    })) as { __fellowApprovalRequired?: boolean };
    expect(memberSupersedeRes.__fellowApprovalRequired).toBe(true);
    expect(supersedeEntitySpy.mock.calls.length).toBe(supersedeCountBefore);
  });

  it("조직 봇은 관리자만 생성·편집하고 모든 팀원이 조회할 수 있으며, 개인 멀티 봇은 본인에게만 격리된다", async () => {
    const { service, publishSystemPostSpy } = createHarness();

    // 일반 멤버는 조직 봇 생성 불가
    await expect(
      service.createBot(userA, {
        scope: "org",
        name: "보안 검토 봇",
        description: "사내 보안 정책 점검",
        systemInstructions: "보안 정책 기준으로 점검합니다.",
      }),
    ).rejects.toThrow(BusinessException);

    // 관리자는 조직 봇 + 루틴 생성 가능
    const orgBot = await service.createBot(adminUser, {
      scope: "org",
      name: "온보딩 안내 봇",
      description: "신규 입사자를 돕는 전사 공용 봇",
      avatarShape: "wizard",
      avatarColor: "violet",
      systemInstructions: "온보딩 문서를 바탕으로 친절히 안내합니다.",
      routines: [
        {
          id: "r-daily",
          title: "일일 지식 변경 요약",
          prompt: "오늘 변경된 회사 지식을 요약해 줘",
          schedule: "매일 오전 9시",
          postToFeed: true,
          enabled: true,
          lastRunAt: null,
        },
      ],
    });

    // 사용자는 개인 봇 1개만 유지한다 (이미 기본 개인 봇이 있으면 추가 생성 차단)
    await service.getProfile(userA);
    await expect(
      service.createBot(userA, {
        scope: "personal",
        name: "두 번째 개인 봇",
        description: "중복 생성 시도",
        systemInstructions: "",
      }),
    ).rejects.toThrow(BusinessException);

    // userB에게는 조직 에이전트만 노출되고 자동 생성된 personal 봇은 목록에 섞이지 않는다
    const bobBots = await service.listBots(userB);
    expect(bobBots.some((b) => b.id === orgBot.id)).toBe(true);
    expect(bobBots.filter((b) => b.scope === "personal")).toHaveLength(0);

    // 일반 멤버는 조직 봇 수정 불가
    await expect(
      service.updateBot(userA, orgBot.id, { name: "무단 변경" }),
    ).rejects.toThrow(BusinessException);

    // 관리자가 조직 봇 루틴 실행 시 피드 보고서 자동 게시
    const runRes = await service.runBotRoutine(adminUser, orgBot.id, "r-daily");
    expect(runRes.feedPostId).toBe("post-1");
    expect(publishSystemPostSpy).toHaveBeenCalledTimes(1);
  });

  it("개인 기억과 스레드는 타 사용자에게 절대 노출·삭제되지 않으며 stdio MCP 장착은 차단한다", async () => {
    const { service } = createHarness();
    const mem = await service.createMemory(userA, {
      category: "preference",
      content: "Alice 전용 비밀 선호 메모",
      importance: 5,
    });
    const thread = await service.createThread(userA, { title: "Alice 스레드" });

    expect(await service.listMemories(userB)).toHaveLength(0);
    await expect(service.deleteMemory(userB, mem.id)).rejects.toThrow(BusinessException);
    await expect(service.getThreadDetail(userB, thread.id)).rejects.toThrow(BusinessException);

    await expect(
      service.equipItem(userA, { itemType: "mcp", slug: "stdio-local" }),
    ).rejects.toThrow(BusinessException);
    // ADR-0020: runtime='workspace' 스킬도 연결 자체는 허용하고, 런타임·예산 단계에서 역량 자격으로 필터링한다.
    const equippedWorkspaceSkill = await service.equipItem(userA, {
      itemType: "skill",
      slug: "coding-only",
    });
    expect(equippedWorkspaceSkill.equipments.some((e) => e.canonicalKey === "skill.coding-only")).toBe(
      true,
    );
  });
});
