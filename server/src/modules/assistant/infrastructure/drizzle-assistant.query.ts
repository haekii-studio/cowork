import { Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import {
  assistantApprovals,
  assistantMemories,
  assistantMessages,
  assistantThreads,
  llmProviders,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { AssistantScope } from "../assistant.facade";
import type { AssistantQuery } from "../application/assistant.query";
import type {
  AssistantApprovalView,
  AssistantMemoryView,
  AssistantMessageView,
  AssistantThreadDetailView,
  AssistantThreadSummaryView,
  BotDailyUsageView,
  BotModelUsageView,
  BotStatsView,
  LlmProviderView,
} from "../application/assistant.views";
import { UsageCostPolicy } from "../domain/usage-cost.policy";

@Injectable()
export class DrizzleAssistantQuery implements AssistantQuery {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async listLlmProviders(): Promise<LlmProviderView[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(llmProviders)
      .where(isNull(llmProviders.deletedAt))
      .orderBy(desc(llmProviders.isDefault), desc(llmProviders.updatedAt));

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      providerType: row.providerType,
      baseUrl: row.baseUrl,
      defaultModel: row.defaultModel,
      apiKeyHint: row.apiKeyHint,
      isDefault: row.isDefault,
      enabled: row.enabled,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async listThreadsByOwner(
    ownerUserId: string,
    limit: number,
    profileId?: string,
  ): Promise<AssistantThreadSummaryView[]> {
    const conditions = [
      eq(assistantThreads.ownerUserId, ownerUserId),
      isNull(assistantThreads.deletedAt),
    ];
    if (profileId) {
      conditions.push(eq(assistantThreads.profileId, profileId));
    }

    const rows = await this.tx
      .current()
      .select()
      .from(assistantThreads)
      .where(and(...conditions))
      .orderBy(desc(assistantThreads.lastMessageAt))
      .limit(limit);

    if (rows.length === 0) return [];

    const threadIds = rows.map((r) => r.id);
    const pendingRows = await this.tx
      .current()
      .select({
        threadId: assistantApprovals.threadId,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(assistantApprovals)
      .where(
        and(
          inArray(assistantApprovals.threadId, threadIds),
          eq(assistantApprovals.ownerUserId, ownerUserId),
          eq(assistantApprovals.status, "pending"),
        ),
      )
      .groupBy(assistantApprovals.threadId);

    const pendingByThread = new Map<string, number>();
    for (const row of pendingRows) {
      pendingByThread.set(row.threadId, Number(row.count));
    }

    return rows.map((row) => ({
      id: row.id,
      profileId: row.profileId,
      title: row.title,
      lastMessageAt: row.lastMessageAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      pendingApprovalCount: pendingByThread.get(row.id) ?? 0,
    }));
  }

  async getThreadDetailByOwner(
    threadId: string,
    ownerUserId: string,
  ): Promise<AssistantThreadDetailView | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(assistantThreads)
      .where(
        and(
          eq(assistantThreads.id, threadId),
          eq(assistantThreads.ownerUserId, ownerUserId),
          isNull(assistantThreads.deletedAt),
        ),
      )
      .limit(1);

    const thread = rows[0];
    if (!thread) return null;

    const [messages, approvals] = await Promise.all([
      this.listMessagesByThread(thread.id),
      this.listApprovalsByThread(thread.id, ownerUserId),
    ]);

    return {
      id: thread.id,
      profileId: thread.profileId,
      title: thread.title,
      rollingSummary: thread.rollingSummary,
      lastMessageAt: thread.lastMessageAt.toISOString(),
      createdAt: thread.createdAt.toISOString(),
      messages,
      approvals,
    };
  }

  async listMemoriesByOwner(ownerUserId: string, limit: number): Promise<AssistantMemoryView[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(assistantMemories)
      .where(
        and(
          eq(assistantMemories.scope, "personal"),
          eq(assistantMemories.ownerUserId, ownerUserId),
          isNull(assistantMemories.roomId),
          isNull(assistantMemories.deletedAt),
        ),
      )
      .orderBy(desc(assistantMemories.importance), desc(assistantMemories.updatedAt))
      .limit(limit);

    return rows.map((row) => ({
      id: row.id,
      profileId: row.profileId,
      category: row.category,
      content: row.content,
      importance: row.importance,
      sourceThreadId: row.sourceThreadId,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async listMemoriesByProfile(params: {
    profileId: string;
    scope: AssistantScope;
    ownerUserId: string;
    includeLegacyUnscoped?: boolean;
    limit: number;
  }): Promise<AssistantMemoryView[]> {
    const scopeFilter = DrizzleAssistantQuery.memoryScopeFilter(params);
    const rows = await this.tx
      .current()
      .select()
      .from(assistantMemories)
      .where(and(scopeFilter, isNull(assistantMemories.deletedAt)))
      .orderBy(desc(assistantMemories.importance), desc(assistantMemories.updatedAt))
      .limit(params.limit);

    return rows.map((row) => ({
      id: row.id,
      profileId: row.profileId,
      category: row.category,
      content: row.content,
      importance: row.importance,
      sourceThreadId: row.sourceThreadId,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async listMessagesByThread(threadId: string): Promise<AssistantMessageView[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(assistantMessages)
      .where(eq(assistantMessages.threadId, threadId))
      .orderBy(asc(assistantMessages.seq));

    return rows.map((row) => ({
      id: row.id,
      seq: row.seq,
      role: row.role,
      content: row.content,
      toolCalls: row.toolCalls,
      modelUsed: row.modelUsed,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      estimatedCostUsd: row.estimatedCostUsd,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async listApprovalsByThread(
    threadId: string,
    ownerUserId: string,
  ): Promise<AssistantApprovalView[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(assistantApprovals)
      .where(
        and(
          eq(assistantApprovals.threadId, threadId),
          eq(assistantApprovals.ownerUserId, ownerUserId),
        ),
      )
      .orderBy(asc(assistantApprovals.createdAt));

    return rows.map((row) => ({
      id: row.id,
      threadId: row.threadId,
      messageId: row.messageId,
      toolName: row.toolName,
      title: row.title,
      summary: row.summary,
      toolArgs: row.toolArgs,
      status: row.status,
      resultSummary: row.resultSummary,
      decidedAt: row.decidedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async getBotStats(params: {
    profileId: string;
    scope: AssistantScope;
    ownerUserId: string;
    includeLegacyUnscoped?: boolean;
    now: Date;
    windowDays: number;
  }): Promise<BotStatsView> {
    const since = new Date(params.now.getTime() - params.windowDays * 24 * 60 * 60 * 1000);
    const memFilter = DrizzleAssistantQuery.memoryScopeFilter(params);

    const baseMsgFilter = and(
      eq(assistantThreads.profileId, params.profileId),
      isNull(assistantThreads.deletedAt),
    );
    const modelExpr = sql<string>`COALESCE(NULLIF(${assistantMessages.modelUsed}, ''), 'unknown')`;
    const dateExpr = sql<string>`TO_CHAR(${assistantMessages.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;

    const [memAggRows, threadAggRows, totalMsgRows, modelRows, dailyRows] = await Promise.all([
      this.tx
        .current()
        .select({
          count: sql<number>`COUNT(*)::int`,
          chars: sql<number>`COALESCE(SUM(LENGTH(${assistantMemories.content})), 0)::int`,
        })
        .from(assistantMemories)
        .where(and(memFilter, isNull(assistantMemories.deletedAt))),
      this.tx
        .current()
        .select({
          count: sql<number>`COUNT(*)::int`,
        })
        .from(assistantThreads)
        .where(
          and(
            eq(assistantThreads.profileId, params.profileId),
            isNull(assistantThreads.deletedAt),
          ),
        ),
      this.tx
        .current()
        .select({
          messageCount: sql<number>`COUNT(*)::int`,
          inputTokens: sql<number>`COALESCE(SUM(${assistantMessages.inputTokens}), 0)::float8`,
          outputTokens: sql<number>`COALESCE(SUM(${assistantMessages.outputTokens}), 0)::float8`,
          estimatedCostUsd: sql<number>`COALESCE(SUM(${assistantMessages.estimatedCostUsd}), 0)::float8`,
        })
        .from(assistantMessages)
        .innerJoin(assistantThreads, eq(assistantMessages.threadId, assistantThreads.id))
        .where(baseMsgFilter),
      this.tx
        .current()
        .select({
          model: modelExpr,
          inputTokens: sql<number>`COALESCE(SUM(${assistantMessages.inputTokens}), 0)::float8`,
          outputTokens: sql<number>`COALESCE(SUM(${assistantMessages.outputTokens}), 0)::float8`,
          estimatedCostUsd: sql<number>`COALESCE(SUM(${assistantMessages.estimatedCostUsd}), 0)::float8`,
          messageCount: sql<number>`COUNT(*)::int`,
        })
        .from(assistantMessages)
        .innerJoin(assistantThreads, eq(assistantMessages.threadId, assistantThreads.id))
        .where(and(baseMsgFilter, eq(assistantMessages.role, "assistant")))
        .groupBy(modelExpr),
      this.tx
        .current()
        .select({
          date: dateExpr,
          inputTokens: sql<number>`COALESCE(SUM(${assistantMessages.inputTokens}), 0)::float8`,
          outputTokens: sql<number>`COALESCE(SUM(${assistantMessages.outputTokens}), 0)::float8`,
          estimatedCostUsd: sql<number>`COALESCE(SUM(${assistantMessages.estimatedCostUsd}), 0)::float8`,
          messageCount: sql<number>`COUNT(*)::int`,
        })
        .from(assistantMessages)
        .innerJoin(assistantThreads, eq(assistantMessages.threadId, assistantThreads.id))
        .where(
          and(
            baseMsgFilter,
            eq(assistantMessages.role, "assistant"),
            sql`${assistantMessages.createdAt} >= ${since}`,
          ),
        )
        .groupBy(dateExpr)
        .orderBy(asc(dateExpr)),
    ]);

    const totalRow = totalMsgRows[0];
    const totalInputTokens = Number(totalRow?.inputTokens ?? 0);
    const totalOutputTokens = Number(totalRow?.outputTokens ?? 0);
    const totalEstimatedCostUsd = Number(totalRow?.estimatedCostUsd ?? 0);

    const last30Days: BotDailyUsageView[] = dailyRows.map((row) => ({
      date: row.date,
      inputTokens: Number(row.inputTokens ?? 0),
      outputTokens: Number(row.outputTokens ?? 0),
      estimatedCostUsd: Number(row.estimatedCostUsd ?? 0),
      messageCount: Number(row.messageCount ?? 0),
    }));
    const byModel: BotModelUsageView[] = modelRows
      .map((row) => ({
        model: row.model,
        inputTokens: Number(row.inputTokens ?? 0),
        outputTokens: Number(row.outputTokens ?? 0),
        estimatedCostUsd: Number(row.estimatedCostUsd ?? 0),
        messageCount: Number(row.messageCount ?? 0),
      }))
      .sort((a, b) => b.inputTokens + b.outputTokens - (a.inputTokens + a.outputTokens));

    return {
      profileId: params.profileId,
      memoryCount: Number(memAggRows[0]?.count ?? 0),
      memoryCapacityMax: UsageCostPolicy.MAX_MEMORY_ITEMS,
      memoryCharsUsed: Number(memAggRows[0]?.chars ?? 0),
      memoryCharsMax: UsageCostPolicy.MAX_MEMORY_CHARS,
      threadCount: Number(threadAggRows[0]?.count ?? 0),
      messageCount: Number(totalRow?.messageCount ?? 0),
      totalInputTokens,
      totalOutputTokens,
      totalEstimatedCostUsd: Math.round(totalEstimatedCostUsd * 1_000_000) / 1_000_000,
      last30Days,
      byModel,
    };
  }

  private static memoryScopeFilter(params: {
    profileId: string;
    scope: AssistantScope;
    ownerUserId: string;
    includeLegacyUnscoped?: boolean;
  }) {
    if (params.scope === "org") {
      return and(
        eq(assistantMemories.scope, "org"),
        eq(assistantMemories.profileId, params.profileId),
        isNull(assistantMemories.roomId),
      )!;
    }
    if (params.includeLegacyUnscoped) {
      return and(
        eq(assistantMemories.scope, "personal"),
        eq(assistantMemories.ownerUserId, params.ownerUserId),
        isNull(assistantMemories.roomId),
        or(
          eq(assistantMemories.profileId, params.profileId),
          isNull(assistantMemories.profileId),
        )!,
      )!;
    }
    return and(
      eq(assistantMemories.scope, "personal"),
      eq(assistantMemories.ownerUserId, params.ownerUserId),
      eq(assistantMemories.profileId, params.profileId),
      isNull(assistantMemories.roomId),
    )!;
  }
}
