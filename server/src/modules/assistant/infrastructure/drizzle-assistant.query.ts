import { Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import {
  assistantApprovals,
  assistantMemories,
  assistantMessages,
  assistantThreads,
  llmProviders,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { AssistantQuery } from "../application/assistant.query";
import type {
  AssistantApprovalView,
  AssistantMemoryView,
  AssistantMessageView,
  AssistantThreadDetailView,
  AssistantThreadSummaryView,
  LlmProviderView,
} from "../application/assistant.views";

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
  ): Promise<AssistantThreadSummaryView[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(assistantThreads)
      .where(
        and(eq(assistantThreads.ownerUserId, ownerUserId), isNull(assistantThreads.deletedAt)),
      )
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
          isNull(assistantMemories.deletedAt),
        ),
      )
      .orderBy(desc(assistantMemories.importance), desc(assistantMemories.updatedAt))
      .limit(limit);

    return rows.map((row) => ({
      id: row.id,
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
}
