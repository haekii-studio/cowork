import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { decryptSecret } from "../../../../shared/security/secret-box";
import {
  CATALOG_FACADE_TOKEN,
  type CatalogFacade,
  type CatalogItemDetail,
} from "../../../catalog";
import type { AuthPrincipal } from "../../../identity";
import { ONTOLOGY_FACADE_TOKEN, type OntologyFacade } from "../../../ontology";
import type { AssistantToolCallRecord, LlmProviderType } from "../../assistant.facade";
import {
  AGENT_RUNTIME_PORT,
  type AgentLlmConfig,
  type AgentRuntimePort,
  type AgentRuntimeTool,
} from "../../domain/agent-runtime.port";
import { ASSISTANT_REPOSITORY, type AssistantRepository } from "../../domain/assistant.repository";
import { ContextBudgetPolicy } from "../../domain/context-budget.policy";
import {
  EXTERNAL_MCP_CLIENT_PORT,
  type ExternalMcpClientPort,
  type RemoteMcpTarget,
} from "../../domain/external-mcp-client.port";
import { AssistantMemory } from "../../domain/memory/assistant-memory";
import { AssistantProfile } from "../../domain/profile/assistant-profile";
import {
  LLM_PROVIDER_REPOSITORY,
  type LlmProviderRepository,
} from "../../domain/provider/llm-provider.repository";
import { AssistantApproval } from "../../domain/thread/assistant-approval";
import { AssistantThread } from "../../domain/thread/assistant-thread";
import { AssistantErrorCode } from "../assistant.error-code";
import { ASSISTANT_QUERY, type AssistantQuery } from "../assistant.query";
import type {
  ActiveLlmStatusView,
  AssistantApprovalView,
  AssistantEquipmentView,
  AssistantMemoryView,
  AssistantMessageView,
  AssistantProfileView,
  AssistantThreadDetailView,
  AssistantThreadSummaryView,
} from "../assistant.views";
import { AssistantToolBuilder } from "./assistant-tool.builder";
import type {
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
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  async getProfile(principal: AuthPrincipal): Promise<AssistantProfileView> {
    const profile = await this.ensurePersonalProfile(principal);
    const [equipments, providers, pendingCount] = await Promise.all([
      this.tx.inReadTx(() => this.repo.listEquipments(profile.id)),
      this.tx.inReadTx(() => this.providerRepo.listActive()),
      this.tx.inReadTx(() => this.repo.countPendingApprovals(principal.userId)),
    ]);

    const enrichedEquipments = await this.enrichEquipments(equipments, principal);
    const resolvedLlm = this.resolveActiveLlmStatus(profile, providers);

    return {
      id: profile.id,
      name: profile.name,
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
      updatedAt: profile.updatedAt.toISOString(),
    };
  }

  async updateProfile(
    principal: AuthPrincipal,
    body: UpdateAssistantProfileRequest,
  ): Promise<AssistantProfileView> {
    const profile = await this.ensurePersonalProfile(principal);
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
      systemInstructions: body.systemInstructions,
      preferredProviderId: body.preferredProviderId,
      preferredModel: body.preferredModel,
      now: this.clock.now(),
    });

    await this.tx.inWriteTx(async () => {
      await this.repo.saveProfile(profile);
    });

    return this.getProfile(principal);
  }

  async equipItem(
    principal: AuthPrincipal,
    body: EquipCatalogItemRequest,
  ): Promise<AssistantProfileView> {
    const profile = await this.ensurePersonalProfile(principal);

    let detail: CatalogItemDetail | null = null;
    if (body.itemType === "skill") {
      detail = await this.catalog.getSkillDetail(body.slug, principal);
    } else {
      detail = await this.catalog.getMcpByKey(`mcp.${body.slug}`, principal);
    }

    if (!detail) {
      throw new BusinessException(AssistantErrorCode.EQUIPMENT_NOT_FOUND);
    }

    if (body.itemType === "skill" && detail.runtime === "workspace") {
      throw new BusinessException(
        AssistantErrorCode.EQUIPMENT_UNSUPPORTED,
        "코딩 에이전트 전용 스킬은 웹 AI 비서에 연결할 수 없습니다. 프로젝트 Git에 설치해 사용하세요.",
      );
    }

    if (body.itemType === "mcp") {
      const transport = String(detail.spec.transport ?? "").toLowerCase();
      const url = typeof detail.spec.url === "string" ? detail.spec.url.trim() : "";
      if (detail.status !== "verified" || (transport !== "http" && transport !== "sse") || !url) {
        throw new BusinessException(AssistantErrorCode.EQUIPMENT_UNSUPPORTED);
      }
    }

    await this.tx.inWriteTx(async () => {
      await this.repo.upsertEquipment({
        id: crypto.randomUUID(),
        profileId: profile.id,
        itemType: body.itemType,
        canonicalKey: detail.canonicalKey,
        now: this.clock.now(),
      });
    });

    return this.getProfile(principal);
  }

  async unequipItem(principal: AuthPrincipal, canonicalKey: string): Promise<AssistantProfileView> {
    const profile = await this.ensurePersonalProfile(principal);
    await this.tx.inWriteTx(async () => {
      await this.repo.removeEquipment(profile.id, canonicalKey.trim());
    });
    return this.getProfile(principal);
  }

  listMemories(principal: AuthPrincipal): Promise<AssistantMemoryView[]> {
    return this.tx.inReadTx(() => this.query.listMemoriesByOwner(principal.userId, 100));
  }

  async createMemory(
    principal: AuthPrincipal,
    body: CreateMemoryRequest,
  ): Promise<AssistantMemoryView> {
    const memory = AssistantMemory.createPersonal({
      id: crypto.randomUUID(),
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
    if (!memory || !memory.canBeAccessedBy(principal.userId)) {
      throw new BusinessException(AssistantErrorCode.MEMORY_NOT_FOUND);
    }
    memory.softDelete(this.clock.now());
    await this.tx.inWriteTx(async () => {
      await this.repo.saveMemory(memory);
    });
  }

  async listThreads(principal: AuthPrincipal): Promise<AssistantThreadSummaryView[]> {
    await this.ensurePersonalProfile(principal);
    return this.tx.inReadTx(() => this.query.listThreadsByOwner(principal.userId, 50));
  }

  async createThread(
    principal: AuthPrincipal,
    body: CreateThreadRequest,
  ): Promise<AssistantThreadSummaryView> {
    const profile = await this.ensurePersonalProfile(principal);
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
    const profile = await this.ensurePersonalProfile(principal);
    const thread = await this.tx.inReadTx(() => this.repo.findThreadById(threadId));
    if (!thread || !thread.isOwnedBy(principal.userId)) {
      throw new BusinessException(AssistantErrorCode.THREAD_NOT_FOUND);
    }

    const llm = await this.resolveLlmConfigOrThrow(profile);
    return { profile, thread, llm };
  }

  async streamTurn(
    principal: AuthPrincipal,
    prepared: PreparedStreamContext,
    userContent: string,
    options: StreamTurnOptions,
  ): Promise<void> {
    const { profile, thread, llm } = prepared;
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
        createdAt: now,
      };
      await this.repo.appendMessage(record);
      thread.autoTitleIfDefault(userContent, now);
      thread.recordActivity(now);
      await this.repo.saveThread(thread);
      return record;
    });

    options.onEvent("user-message", AssistantService.toMessageView(userMessage));

    const [allMessages, equipments, memories, ontologyMatches] = await Promise.all([
      this.tx.inReadTx(() => this.repo.listThreadMessages(thread.id)),
      this.tx.inReadTx(() => this.repo.listEquipments(profile.id)),
      this.tx.inReadTx(() => this.loadRelevantMemories(principal.userId, userContent)),
      this.loadRelevantOntology(userContent),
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

    const { equippedSkills, remoteMcpTargets, mcpSummaries } = await this.resolveEquipmentsForRun(
      equipments,
      principal,
    );

    const mcpSession = await this.mcpClient.connect(remoteMcpTargets);
    try {
      const createdApprovals: AssistantApproval[] = [];
      const coreTools = this.toolBuilder.buildCoreTools({
        principal,
        threadId: thread.id,
        onApprovalCreated: (approval) => {
          createdApprovals.push(approval);
          options.onEvent("approval-required", AssistantService.toApprovalView(approval));
        },
      });

      const mergedTools = AssistantService.mergeTools(coreTools, mcpSession.tools);
      const finalMcpSummaries = mcpSummaries.map((item) => {
        const warning = mcpSession.warnings.find((w) => w.canonicalKey === item.canonicalKey);
        return warning ? { ...item, status: `연결 제외 (${warning.reason})` } : item;
      });

      const instructions = ContextBudgetPolicy.buildInstructions({
        assistantName: profile.name,
        userDisplayName: principal.displayName,
        userRole: principal.role,
        customInstructions: profile.systemInstructions,
        equippedSkills,
        equippedMcpSummaries: finalMcpSummaries,
        memories,
        relevantOntology: ontologyMatches,
        rollingSummary: window.nextSummary,
      });

      let fullText = "";
      const toolCallsById = new Map<string, AssistantToolCallRecord>();

      for await (const event of this.runtime.streamTurn({
        llm,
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

      const savedAssistant = await this.tx.inWriteTx(async () => {
        const seq = await this.repo.getNextMessageSeq(thread.id);
        const record = {
          id: assistantMessageId,
          threadId: thread.id,
          seq,
          role: "assistant" as const,
          content: contentToSave,
          toolCalls,
          modelUsed: `${llm.providerType}/${llm.model}`,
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

  private async ensurePersonalProfile(principal: AuthPrincipal): Promise<AssistantProfile> {
    const existing = await this.tx.inReadTx(() =>
      this.repo.findPersonalProfileByOwner(principal.userId),
    );
    if (existing) return existing;

    const created = AssistantProfile.createPersonal({
      id: crypto.randomUUID(),
      ownerUserId: principal.userId,
      displayName: principal.displayName,
      now: this.clock.now(),
    });
    await this.tx.inWriteTx(async () => {
      await this.repo.saveProfile(created);
    });
    return created;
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
      const masterSecret = env.DEN_SECRET_KEY ?? env.SESSION_SECRET;
      const apiKey = decryptSecret(chosen.apiKeyEncrypted, masterSecret);
      return {
        providerType: chosen.providerType,
        model: profile.preferredModel || chosen.defaultModel,
        apiKey,
        baseUrl: chosen.baseUrl,
      };
    }

    const env = getEnv();
    if (env.DEN_LLM_PROVIDER && env.DEN_LLM_API_KEY) {
      return {
        providerType: env.DEN_LLM_PROVIDER,
        model:
          profile.preferredModel ||
          env.DEN_LLM_MODEL ||
          AssistantService.defaultModelFor(env.DEN_LLM_PROVIDER),
        apiKey: env.DEN_LLM_API_KEY,
        baseUrl: env.DEN_LLM_BASE_URL ?? null,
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
    if (env.DEN_LLM_PROVIDER && env.DEN_LLM_API_KEY) {
      return {
        configured: true,
        source: "env",
        providerId: null,
        providerName: "환경변수 기본 프로바이더",
        providerType: env.DEN_LLM_PROVIDER,
        model:
          profile.preferredModel ||
          env.DEN_LLM_MODEL ||
          AssistantService.defaultModelFor(env.DEN_LLM_PROVIDER),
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
      itemType: "skill" | "mcp";
      canonicalKey: string;
      enabled: boolean;
      createdAt: Date;
    }>,
    principal: AuthPrincipal,
  ): Promise<AssistantEquipmentView[]> {
    const views: AssistantEquipmentView[] = [];
    for (const eq of equipments) {
      const slug = eq.canonicalKey.replace(/^(skill|mcp)\./, "");
      const detail =
        eq.itemType === "skill"
          ? await this.catalog.getSkillDetail(slug, principal)
          : await this.catalog.getMcpByKey(eq.canonicalKey, principal);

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
        createdAt: eq.createdAt.toISOString(),
      });
    }
    return views;
  }

  private async resolveEquipmentsForRun(
    equipments: ReadonlyArray<{
      itemType: "skill" | "mcp";
      canonicalKey: string;
      enabled: boolean;
    }>,
    principal: AuthPrincipal,
  ): Promise<{
    equippedSkills: Array<{
      canonicalKey: string;
      slug: string;
      title: string;
      description: string;
    }>;
    remoteMcpTargets: RemoteMcpTarget[];
    mcpSummaries: Array<{ canonicalKey: string; title: string; status: string }>;
  }> {
    const equippedSkills: Array<{
      canonicalKey: string;
      slug: string;
      title: string;
      description: string;
    }> = [];
    const remoteMcpTargets: RemoteMcpTarget[] = [];
    const mcpSummaries: Array<{ canonicalKey: string; title: string; status: string }> = [];

    for (const item of equipments) {
      if (!item.enabled) continue;
      const slug = item.canonicalKey.replace(/^(skill|mcp)\./, "");
      if (item.itemType === "skill") {
        const detail = await this.catalog.getSkillDetail(slug, principal);
        if (detail) {
          equippedSkills.push({
            canonicalKey: detail.canonicalKey,
            slug: detail.slug,
            title: detail.title,
            description: detail.description,
          });
        }
      } else {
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
          });
          mcpSummaries.push({
            canonicalKey: detail.canonicalKey,
            title: detail.title,
            status: `연결됨 (${transport})`,
          });
        }
      }
    }

    return { equippedSkills, remoteMcpTargets, mcpSummaries };
  }

  private async loadRelevantMemories(
    ownerUserId: string,
    queryText: string,
  ): Promise<AssistantMemory[]> {
    const matched = await this.repo.searchPersonalMemories(ownerUserId, queryText, 6);
    if (matched.length >= 6) return matched;
    const recent = await this.repo.listPersonalMemories(ownerUserId, 8);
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
    createdAt: Date;
  }): AssistantMessageView {
    return {
      id: msg.id,
      seq: msg.seq,
      role: msg.role,
      content: msg.content,
      toolCalls: msg.toolCalls,
      modelUsed: msg.modelUsed,
      createdAt: msg.createdAt.toISOString(),
    };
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
  llm: AgentLlmConfig;
}

export interface StreamTurnOptions {
  onEvent: (event: string, payload: unknown) => void;
  abortSignal?: AbortSignal;
}
