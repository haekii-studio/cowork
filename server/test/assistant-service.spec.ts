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

describe("AssistantService 스트리밍 · 승인 카드 · 개인 기억 격리", () => {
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
      apiKeyEncrypted: encryptSecret("dummy-key-1234567890", env.DEN_SECRET_KEY ?? env.SESSION_SECRET),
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

    const repo: AssistantRepository = {
      findPersonalProfileByOwner: async (ownerId) => profiles.get(ownerId) ?? null,
      saveProfile: async (p) => {
        profiles.set(p.ownerUserId, p);
      },
      listEquipments: async (profileId) => equipments.get(profileId) ?? [],
      upsertEquipment: async (params) => {
        const list = equipments.get(params.profileId) ?? [];
        if (!list.some((e) => e.canonicalKey === params.canonicalKey)) {
          list.push({
            id: params.id,
            profileId: params.profileId,
            itemType: params.itemType,
            canonicalKey: params.canonicalKey,
            enabled: true,
            createdAt: params.now,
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
      searchPersonalMemories: async (ownerId, _q, limit) =>
        Array.from(memories.values())
          .filter((m) => m.canBeAccessedBy(ownerId))
          .slice(0, limit),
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
      listThreadsByOwner: async (ownerId) =>
        Array.from(threads.values())
          .filter((t) => t.isOwnedBy(ownerId))
          .map((t) => ({
            id: t.id,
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
            category: m.category,
            content: m.content,
            importance: m.importance,
            sourceThreadId: m.sourceThreadId,
            createdAt: m.createdAt.toISOString(),
            updatedAt: m.updatedAt.toISOString(),
          })),
      listMessagesByThread: async () => [],
      listApprovalsByThread: async () => [],
    };

    const providerRepo: LlmProviderRepository = {
      findById: async (id) => (id === provider.id ? provider : null),
      findDefaultActive: async () => provider,
      listActive: async () => [provider],
      clearDefaultExcept: async () => undefined,
      save: async () => undefined,
    };

    const proposeChangeSpy = vi.fn().mockResolvedValue({
      entityKey: "product.sample-app",
      revisionNo: 2,
      status: "needs-review",
    });

    const ontology: OntologyFacade = {
      getEntityByKey: async () => null,
      getEntitiesByKeys: async () => new Map(),
      getEntityAttributesByKey: async () => null,
      searchEntities: async () => ({ items: [], nextCursor: null }),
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
      proposeChange: proposeChangeSpy,
    };

    const catalog: CatalogFacade = {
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
            audience: "dev",
            runtime: "workspace",
            autonomy: null,
            tier: null,
            status: "verified",
            version: "0.1.0",
            iconUrl: null,
            homepageUrl: null,
            tags: [],
            updatedAt: now.toISOString(),
            feedSourceId: null,
            screenshots: [],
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
            audience: "dev",
            runtime: "workspace",
            autonomy: null,
            tier: null,
            status: "verified",
            version: "0.1.0",
            iconUrl: null,
            homepageUrl: null,
            tags: [],
            updatedAt: now.toISOString(),
            feedSourceId: null,
            screenshots: [],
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
        yield { type: "finish", finishReason: "stop" };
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
      tx,
      clock,
    );

    return { service, proposeChangeSpy, publishSystemPostSpy };
  }

  it("쓰기 도구 호출 시 즉시 실행하지 않고 승인 카드를 만들고, 소유자 승인 시에만 실제 실행한다", async () => {
    const { service, proposeChangeSpy } = createHarness();
    const thread = await service.createThread(userA, {});
    const prepared = await service.prepareStreamContext(userA, thread.id);

    const emitted: Array<{ event: string; payload: unknown }> = [];
    await service.streamTurn(userA, prepared, "Sample App 사이트 주소를 갱신 제안해 줘", {
      onEvent: (event, payload) => emitted.push({ event, payload }),
    });

    // 스트리밍 직후에는 실제 쓰기가 호출되지 않고 승인 카드만 대기 상태여야 한다
    expect(proposeChangeSpy).not.toHaveBeenCalled();
    const approvalEvent = emitted.find((e) => e.event === "approval-required");
    expect(approvalEvent).toBeDefined();
    const approvalId = (approvalEvent!.payload as { id: string }).id;

    // 타인(userB)은 승인할 수 없다
    await expect(
      service.decideApproval(userB, approvalId, { decision: "approve" }),
    ).rejects.toThrow(BusinessException);
    expect(proposeChangeSpy).not.toHaveBeenCalled();

    // 소유자(userA)가 승인하면 OntologyFacade.proposeChange가 실행된다
    const decided = await service.decideApproval(userA, approvalId, { decision: "approve" });
    expect(decided.status).toBe("executed");
    expect(proposeChangeSpy).toHaveBeenCalledTimes(1);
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

    // stdio MCP 및 코딩 에이전트 전용(workspace) 스킬 장착 거부 검증
    await expect(
      service.equipItem(userA, { itemType: "mcp", slug: "stdio-local" }),
    ).rejects.toThrow(BusinessException);
    await expect(
      service.equipItem(userA, { itemType: "skill", slug: "coding-only" }),
    ).rejects.toThrow(BusinessException);
  });
});
