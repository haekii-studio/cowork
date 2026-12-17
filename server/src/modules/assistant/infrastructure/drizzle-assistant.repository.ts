import { Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import {
  assistantApprovals,
  assistantEquipments,
  assistantMemories,
  assistantMessages,
  assistantProfiles,
  assistantThreads,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { AssistantEquipmentType } from "../assistant.facade";
import type {
  AssistantRepository,
  StoredAssistantEquipment,
  StoredAssistantMessage,
} from "../domain/assistant.repository";
import { AssistantMemory } from "../domain/memory/assistant-memory";
import { AssistantProfile } from "../domain/profile/assistant-profile";
import { AssistantApproval } from "../domain/thread/assistant-approval";
import { AssistantThread } from "../domain/thread/assistant-thread";

@Injectable()
export class DrizzleAssistantRepository implements AssistantRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findPersonalProfileByOwner(ownerUserId: string): Promise<AssistantProfile | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(assistantProfiles)
      .where(
        and(
          eq(assistantProfiles.scope, "personal"),
          eq(assistantProfiles.ownerUserId, ownerUserId),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? AssistantProfile.reconstitute(row) : null;
  }

  async saveProfile(profile: AssistantProfile): Promise<void> {
    await this.tx
      .current()
      .insert(assistantProfiles)
      .values({
        id: profile.id,
        scope: profile.scope,
        ownerUserId: profile.ownerUserId,
        name: profile.name,
        systemInstructions: profile.systemInstructions,
        preferredProviderId: profile.preferredProviderId,
        preferredModel: profile.preferredModel,
        createdAt: profile.createdAt,
        updatedAt: profile.updatedAt,
      })
      .onConflictDoUpdate({
        target: assistantProfiles.id,
        set: {
          name: profile.name,
          systemInstructions: profile.systemInstructions,
          preferredProviderId: profile.preferredProviderId,
          preferredModel: profile.preferredModel,
          updatedAt: profile.updatedAt,
        },
      });
  }

  async listEquipments(profileId: string): Promise<StoredAssistantEquipment[]> {
    return this.tx
      .current()
      .select()
      .from(assistantEquipments)
      .where(eq(assistantEquipments.profileId, profileId))
      .orderBy(asc(assistantEquipments.createdAt));
  }

  async upsertEquipment(params: {
    id: string;
    profileId: string;
    itemType: AssistantEquipmentType;
    canonicalKey: string;
    now: Date;
  }): Promise<void> {
    await this.tx
      .current()
      .insert(assistantEquipments)
      .values({
        id: params.id,
        profileId: params.profileId,
        itemType: params.itemType,
        canonicalKey: params.canonicalKey,
        enabled: true,
        createdAt: params.now,
      })
      .onConflictDoUpdate({
        target: [assistantEquipments.profileId, assistantEquipments.canonicalKey],
        set: { enabled: true },
      });
  }

  async removeEquipment(profileId: string, canonicalKey: string): Promise<boolean> {
    const deleted = await this.tx
      .current()
      .delete(assistantEquipments)
      .where(
        and(
          eq(assistantEquipments.profileId, profileId),
          eq(assistantEquipments.canonicalKey, canonicalKey),
        ),
      )
      .returning({ id: assistantEquipments.id });
    return deleted.length > 0;
  }

  async findMemoryById(memoryId: string): Promise<AssistantMemory | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(assistantMemories)
      .where(and(eq(assistantMemories.id, memoryId), isNull(assistantMemories.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? AssistantMemory.reconstitute(row) : null;
  }

  async listPersonalMemories(ownerUserId: string, limit: number): Promise<AssistantMemory[]> {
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
    return rows.map((row) => AssistantMemory.reconstitute(row));
  }

  async searchPersonalMemories(
    ownerUserId: string,
    query: string,
    limit: number,
  ): Promise<AssistantMemory[]> {
    const terms = query
      .replace(/[^\p{L}\p{N}._-]+/gu, " ")
      .trim()
      .split(/\s+/)
      .filter((w) => w.length >= 2)
      .slice(0, 5);

    if (terms.length === 0) {
      return this.listPersonalMemories(ownerUserId, limit);
    }

    const matchers = terms.map((term) => ilike(assistantMemories.content, `%${term}%`));
    const rows = await this.tx
      .current()
      .select()
      .from(assistantMemories)
      .where(
        and(
          eq(assistantMemories.scope, "personal"),
          eq(assistantMemories.ownerUserId, ownerUserId),
          isNull(assistantMemories.deletedAt),
          or(...matchers)!,
        ),
      )
      .orderBy(desc(assistantMemories.importance), desc(assistantMemories.updatedAt))
      .limit(limit);
    return rows.map((row) => AssistantMemory.reconstitute(row));
  }

  async saveMemory(memory: AssistantMemory): Promise<void> {
    await this.tx
      .current()
      .insert(assistantMemories)
      .values({
        id: memory.id,
        scope: memory.scope,
        ownerUserId: memory.ownerUserId,
        category: memory.category,
        content: memory.content,
        importance: memory.importance,
        sourceThreadId: memory.sourceThreadId,
        createdAt: memory.createdAt,
        updatedAt: memory.updatedAt,
        deletedAt: memory.deletedAt,
      })
      .onConflictDoUpdate({
        target: assistantMemories.id,
        set: {
          category: memory.category,
          content: memory.content,
          importance: memory.importance,
          updatedAt: memory.updatedAt,
          deletedAt: memory.deletedAt,
        },
      });
  }

  async findThreadById(threadId: string): Promise<AssistantThread | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(assistantThreads)
      .where(and(eq(assistantThreads.id, threadId), isNull(assistantThreads.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? AssistantThread.reconstitute(row) : null;
  }

  async saveThread(thread: AssistantThread): Promise<void> {
    await this.tx
      .current()
      .insert(assistantThreads)
      .values({
        id: thread.id,
        profileId: thread.profileId,
        ownerUserId: thread.ownerUserId,
        title: thread.title,
        rollingSummary: thread.rollingSummary,
        summarizedUntilSeq: thread.summarizedUntilSeq,
        lastMessageAt: thread.lastMessageAt,
        createdAt: thread.createdAt,
        updatedAt: thread.updatedAt,
        deletedAt: thread.deletedAt,
      })
      .onConflictDoUpdate({
        target: assistantThreads.id,
        set: {
          title: thread.title,
          rollingSummary: thread.rollingSummary,
          summarizedUntilSeq: thread.summarizedUntilSeq,
          lastMessageAt: thread.lastMessageAt,
          updatedAt: thread.updatedAt,
          deletedAt: thread.deletedAt,
        },
      });
  }

  async listThreadMessages(threadId: string): Promise<StoredAssistantMessage[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(assistantMessages)
      .where(eq(assistantMessages.threadId, threadId))
      .orderBy(asc(assistantMessages.seq));
    return rows.map((row) => ({
      id: row.id,
      threadId: row.threadId,
      seq: row.seq,
      role: row.role,
      content: row.content,
      toolCalls: row.toolCalls,
      modelUsed: row.modelUsed,
      createdAt: row.createdAt,
    }));
  }

  async getNextMessageSeq(threadId: string): Promise<number> {
    const rows = await this.tx
      .current()
      .select({
        maxSeq: sql<number>`COALESCE(MAX(${assistantMessages.seq}), 0)`,
      })
      .from(assistantMessages)
      .where(eq(assistantMessages.threadId, threadId));
    return Number(rows[0]?.maxSeq ?? 0) + 1;
  }

  async appendMessage(message: StoredAssistantMessage): Promise<void> {
    await this.tx.current().insert(assistantMessages).values({
      id: message.id,
      threadId: message.threadId,
      seq: message.seq,
      role: message.role,
      content: message.content,
      toolCalls: structuredClone(message.toolCalls),
      modelUsed: message.modelUsed,
      createdAt: message.createdAt,
    });
  }

  async findApprovalById(approvalId: string): Promise<AssistantApproval | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(assistantApprovals)
      .where(eq(assistantApprovals.id, approvalId))
      .limit(1);
    const row = rows[0];
    return row ? AssistantApproval.reconstitute(row) : null;
  }

  async saveApproval(approval: AssistantApproval): Promise<void> {
    await this.tx
      .current()
      .insert(assistantApprovals)
      .values({
        id: approval.id,
        ownerUserId: approval.ownerUserId,
        threadId: approval.threadId,
        messageId: approval.messageId,
        toolName: approval.toolName,
        title: approval.title,
        summary: approval.summary,
        toolArgs: structuredClone(approval.toolArgs as Record<string, unknown>),
        status: approval.status,
        resultSummary: approval.resultSummary,
        decidedAt: approval.decidedAt,
        createdAt: approval.createdAt,
      })
      .onConflictDoUpdate({
        target: assistantApprovals.id,
        set: {
          messageId: approval.messageId,
          status: approval.status,
          resultSummary: approval.resultSummary,
          decidedAt: approval.decidedAt,
        },
      });
  }

  async countPendingApprovals(ownerUserId: string): Promise<number> {
    const rows = await this.tx
      .current()
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(assistantApprovals)
      .where(
        and(
          eq(assistantApprovals.ownerUserId, ownerUserId),
          eq(assistantApprovals.status, "pending"),
        ),
      );
    return Number(rows[0]?.count ?? 0);
  }
}
