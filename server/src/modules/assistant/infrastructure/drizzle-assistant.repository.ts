import { Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { isPublicId, isUuid } from "../../../shared/domain/public-id";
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
import type {
  AssistantEquipmentType,
  AssistantPermissionMode,
  AssistantScope,
} from "../assistant.facade";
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
          isNull(assistantProfiles.deletedAt),
        ),
      )
      .orderBy(desc(assistantProfiles.isDefault), asc(assistantProfiles.createdAt))
      .limit(1);
    const row = rows[0];
    return row
      ? AssistantProfile.reconstitute({
          ...row,
          coreConnections: row.coreConnectionsJson,
        })
      : null;
  }

  async findProfileById(profileId: string): Promise<AssistantProfile | null> {
    const trimmed = profileId.trim();
    if (!trimmed) return null;
    // 외부 12자 public_id를 우선 조회하고, 기존 36자 UUID는 하위호환 경로로 유지합니다.
    const condition = isPublicId(trimmed)
      ? eq(assistantProfiles.publicId, trimmed)
      : isUuid(trimmed)
        ? eq(assistantProfiles.id, trimmed)
        : null;
    if (!condition) return null;
    const rows = await this.tx
      .current()
      .select()
      .from(assistantProfiles)
      .where(and(condition, isNull(assistantProfiles.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row
      ? AssistantProfile.reconstitute({
          ...row,
          coreConnections: row.coreConnectionsJson,
        })
      : null;
  }

  async findProfilesByIds(
    profileIds: ReadonlyArray<string>,
    options?: { includeDeleted?: boolean },
  ): Promise<AssistantProfile[]> {
    const uniqueIds = [...new Set(profileIds.filter((id) => id.length > 0))];
    if (uniqueIds.length === 0) return [];
    const whereClause = options?.includeDeleted
      ? inArray(assistantProfiles.id, uniqueIds)
      : and(inArray(assistantProfiles.id, uniqueIds), isNull(assistantProfiles.deletedAt));
    const rows = await this.tx
      .current()
      .select()
      .from(assistantProfiles)
      .where(whereClause);
    return rows.map((row) =>
      AssistantProfile.reconstitute({
        ...row,
        coreConnections: row.coreConnectionsJson,
      }),
    );
  }

  async listAccessibleProfiles(userId: string): Promise<AssistantProfile[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(assistantProfiles)
      .where(
        and(
          isNull(assistantProfiles.deletedAt),
          or(
            eq(assistantProfiles.scope, "org"),
            and(
              eq(assistantProfiles.scope, "personal"),
              eq(assistantProfiles.ownerUserId, userId),
            ),
          )!,
        ),
      )
      .orderBy(
        desc(assistantProfiles.isDefault),
        asc(assistantProfiles.scope),
        asc(assistantProfiles.createdAt),
      );
    return rows.map((row) =>
      AssistantProfile.reconstitute({
        ...row,
        coreConnections: row.coreConnectionsJson,
      }),
    );
  }

  async listOrgProfiles(): Promise<AssistantProfile[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(assistantProfiles)
      .where(and(eq(assistantProfiles.scope, "org"), isNull(assistantProfiles.deletedAt)))
      .orderBy(desc(assistantProfiles.isDefault), asc(assistantProfiles.createdAt));
    return rows.map((row) =>
      AssistantProfile.reconstitute({
        ...row,
        coreConnections: row.coreConnectionsJson,
      }),
    );
  }

  async saveProfile(profile: AssistantProfile): Promise<void> {
    await this.tx
      .current()
      .insert(assistantProfiles)
      .values({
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
        coreConnectionsJson: { ...profile.coreConnections },
        disabledEquipmentKeys: [...profile.disabledEquipmentKeys],
        routines: structuredClone([...profile.routines]),
        isDefault: profile.isDefault,
        systemInstructions: profile.systemInstructions,
        preferredProviderId: profile.preferredProviderId,
        preferredModel: profile.preferredModel,
        createdAt: profile.createdAt,
        updatedAt: profile.updatedAt,
        deletedAt: profile.deletedAt,
      })
      .onConflictDoUpdate({
        target: assistantProfiles.id,
        set: {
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
          coreConnectionsJson: { ...profile.coreConnections },
          disabledEquipmentKeys: [...profile.disabledEquipmentKeys],
          routines: structuredClone([...profile.routines]),
          isDefault: profile.isDefault,
          systemInstructions: profile.systemInstructions,
          preferredProviderId: profile.preferredProviderId,
          preferredModel: profile.preferredModel,
          updatedAt: profile.updatedAt,
          deletedAt: profile.deletedAt,
        },
      });
  }

  async ensureSystemProfileIfMissing(
    profile: AssistantProfile,
  ): Promise<{ profile: AssistantProfile; created: boolean }> {
    const existingById = await this.findProfileById(profile.id);
    if (existingById) {
      return { profile: existingById, created: false };
    }
    if (profile.handle) {
      const byHandleRows = await this.tx
        .current()
        .select()
        .from(assistantProfiles)
        .where(
          and(
            eq(assistantProfiles.scope, "org"),
            eq(assistantProfiles.handle, profile.handle),
            isNull(assistantProfiles.deletedAt),
          ),
        )
        .limit(1);
      const byHandle = byHandleRows[0];
      if (byHandle) {
        return {
          profile: AssistantProfile.reconstitute({
            ...byHandle,
            coreConnections: byHandle.coreConnectionsJson,
          }),
          created: false,
        };
      }
    }

    const inserted = await this.tx
      .current()
      .insert(assistantProfiles)
      .values({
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
        coreConnectionsJson: { ...profile.coreConnections },
        disabledEquipmentKeys: [...profile.disabledEquipmentKeys],
        routines: structuredClone([...profile.routines]),
        isDefault: true,
        systemInstructions: profile.systemInstructions,
        preferredProviderId: profile.preferredProviderId,
        preferredModel: profile.preferredModel,
        createdAt: profile.createdAt,
        updatedAt: profile.updatedAt,
        deletedAt: null,
      })
      .onConflictDoNothing({ target: assistantProfiles.id })
      .returning({ id: assistantProfiles.id });

    if (inserted.length > 0) {
      return { profile, created: true };
    }

    // 고정 ID가 과거에 소프트 삭제된 상태로 남아 있다면 복구해 기본 에이전트 2종 보장을 유지합니다.
    await this.tx
      .current()
      .update(assistantProfiles)
      .set({ deletedAt: null, isDefault: true, updatedAt: profile.updatedAt })
      .where(
        and(eq(assistantProfiles.id, profile.id), isNotNull(assistantProfiles.deletedAt)),
      );

    const reloaded = await this.findProfileById(profile.id);
    return { profile: reloaded ?? profile, created: false };
  }

  async listEquipments(profileId: string): Promise<StoredAssistantEquipment[]> {
    return this.tx
      .current()
      .select()
      .from(assistantEquipments)
      .where(eq(assistantEquipments.profileId, profileId))
      .orderBy(asc(assistantEquipments.createdAt));
  }

  async listEquipmentsByCanonicalKey(canonicalKey: string): Promise<StoredAssistantEquipment[]> {
    return this.tx
      .current()
      .select()
      .from(assistantEquipments)
      .where(eq(assistantEquipments.canonicalKey, canonicalKey))
      .orderBy(asc(assistantEquipments.createdAt));
  }

  async listEquipmentsByProfileIds(
    profileIds: ReadonlyArray<string>,
  ): Promise<Map<string, StoredAssistantEquipment[]>> {
    const map = new Map<string, StoredAssistantEquipment[]>();
    const uniqueIds = [...new Set(profileIds.filter((id) => id.length > 0))];
    if (uniqueIds.length === 0) return map;
    const rows = await this.tx
      .current()
      .select()
      .from(assistantEquipments)
      .where(inArray(assistantEquipments.profileId, uniqueIds))
      .orderBy(asc(assistantEquipments.createdAt));
    for (const row of rows) {
      const list = map.get(row.profileId) ?? [];
      list.push(row);
      map.set(row.profileId, list);
    }
    return map;
  }

  async upsertEquipment(params: {
    id: string;
    profileId: string;
    itemType: AssistantEquipmentType;
    canonicalKey: string;
    enabled?: boolean;
    permissionMode?: AssistantPermissionMode;
    now: Date;
  }): Promise<void> {
    const enabled = params.enabled ?? true;
    const permissionMode = params.permissionMode ?? "ask_write";
    await this.tx
      .current()
      .insert(assistantEquipments)
      .values({
        id: params.id,
        profileId: params.profileId,
        itemType: params.itemType,
        canonicalKey: params.canonicalKey,
        enabled,
        permissionMode,
        createdAt: params.now,
        updatedAt: params.now,
      })
      .onConflictDoUpdate({
        target: [assistantEquipments.profileId, assistantEquipments.canonicalKey],
        set: {
          itemType: params.itemType,
          enabled,
          permissionMode,
          updatedAt: params.now,
        },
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
          isNull(assistantMemories.roomId),
          isNull(assistantMemories.deletedAt),
        ),
      )
      .orderBy(desc(assistantMemories.importance), desc(assistantMemories.updatedAt))
      .limit(limit);
    return rows.map((row) => AssistantMemory.reconstitute(row));
  }

  async listMemoriesByProfile(params: {
    profileId: string;
    scope: AssistantScope;
    ownerUserId: string;
    includeLegacyUnscoped?: boolean;
    limit: number;
  }): Promise<AssistantMemory[]> {
    const scopeFilter = DrizzleAssistantRepository.memoryScopeFilter(params);
    const rows = await this.tx
      .current()
      .select()
      .from(assistantMemories)
      .where(and(scopeFilter, isNull(assistantMemories.deletedAt)))
      .orderBy(desc(assistantMemories.importance), desc(assistantMemories.updatedAt))
      .limit(params.limit);
    return rows.map((row) => AssistantMemory.reconstitute(row));
  }

  async countMemoriesByProfiles(params: {
    profiles: ReadonlyArray<{
      id: string;
      scope: AssistantScope;
      includeLegacyUnscoped?: boolean;
    }>;
    ownerUserId: string;
  }): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (params.profiles.length === 0) return map;

    const orgIds = params.profiles.filter((p) => p.scope === "org").map((p) => p.id);
    const personalIds = params.profiles.filter((p) => p.scope !== "org").map((p) => p.id);
    const hasLegacyPersonal = params.profiles.some(
      (p) => p.scope !== "org" && p.includeLegacyUnscoped,
    );

    const clauses = [];
    if (orgIds.length > 0) {
      clauses.push(
        and(eq(assistantMemories.scope, "org"), inArray(assistantMemories.profileId, orgIds))!,
      );
    }
    if (personalIds.length > 0) {
      const profileMatch = hasLegacyPersonal
        ? or(
            inArray(assistantMemories.profileId, personalIds),
            isNull(assistantMemories.profileId),
          )!
        : inArray(assistantMemories.profileId, personalIds);
      clauses.push(
        and(
          eq(assistantMemories.scope, "personal"),
          eq(assistantMemories.ownerUserId, params.ownerUserId),
          profileMatch,
        )!,
      );
    }
    if (clauses.length === 0) return map;

    const rows = await this.tx
      .current()
      .select({
        scope: assistantMemories.scope,
        profileId: assistantMemories.profileId,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(assistantMemories)
      .where(
        and(
          isNull(assistantMemories.roomId),
          isNull(assistantMemories.deletedAt),
          or(...clauses)!,
        ),
      )
      .groupBy(assistantMemories.scope, assistantMemories.profileId);

    const orgCounts = new Map<string, number>();
    const personalCounts = new Map<string, number>();
    let legacyPersonalNullCount = 0;

    for (const row of rows) {
      const count = Number(row.count ?? 0);
      if (row.scope === "org" && row.profileId) {
        orgCounts.set(row.profileId, count);
      } else if (row.scope === "personal") {
        if (row.profileId === null) {
          legacyPersonalNullCount = count;
        } else {
          personalCounts.set(row.profileId, count);
        }
      }
    }

    for (const profile of params.profiles) {
      if (profile.scope === "org") {
        map.set(profile.id, orgCounts.get(profile.id) ?? 0);
      } else {
        map.set(
          profile.id,
          (personalCounts.get(profile.id) ?? 0) +
            (profile.includeLegacyUnscoped ? legacyPersonalNullCount : 0),
        );
      }
    }
    return map;
  }

  async searchPersonalMemories(
    ownerUserId: string,
    query: string,
    limit: number,
  ): Promise<AssistantMemory[]> {
    const terms = DrizzleAssistantRepository.extractTerms(query);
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
          isNull(assistantMemories.roomId),
          isNull(assistantMemories.deletedAt),
          or(...matchers)!,
        ),
      )
      .orderBy(desc(assistantMemories.importance), desc(assistantMemories.updatedAt))
      .limit(limit);
    return rows.map((row) => AssistantMemory.reconstitute(row));
  }

  async searchMemoriesByProfile(params: {
    profileId: string;
    scope: AssistantScope;
    ownerUserId: string;
    includeLegacyUnscoped?: boolean;
    query: string;
    limit: number;
  }): Promise<AssistantMemory[]> {
    const terms = DrizzleAssistantRepository.extractTerms(params.query);
    if (terms.length === 0) {
      return this.listMemoriesByProfile(params);
    }

    const scopeFilter = DrizzleAssistantRepository.memoryScopeFilter(params);
    const matchers = terms.map((term) => ilike(assistantMemories.content, `%${term}%`));
    const rows = await this.tx
      .current()
      .select()
      .from(assistantMemories)
      .where(and(scopeFilter, isNull(assistantMemories.deletedAt), or(...matchers)!))
      .orderBy(desc(assistantMemories.importance), desc(assistantMemories.updatedAt))
      .limit(params.limit);
    return rows.map((row) => AssistantMemory.reconstitute(row));
  }

  async listRoomMemories(roomId: string, limit: number): Promise<AssistantMemory[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(assistantMemories)
      .where(
        and(
          eq(assistantMemories.scope, "team"),
          eq(assistantMemories.roomId, roomId),
          isNull(assistantMemories.deletedAt),
        ),
      )
      .orderBy(desc(assistantMemories.importance), desc(assistantMemories.updatedAt))
      .limit(limit);
    return rows.map((row) => AssistantMemory.reconstitute(row));
  }

  async searchRoomMemories(
    roomId: string,
    query: string,
    limit: number,
  ): Promise<AssistantMemory[]> {
    const terms = DrizzleAssistantRepository.extractTerms(query);
    if (terms.length === 0) {
      return this.listRoomMemories(roomId, limit);
    }
    const matchers = terms.map((term) => ilike(assistantMemories.content, `%${term}%`));
    const rows = await this.tx
      .current()
      .select()
      .from(assistantMemories)
      .where(
        and(
          eq(assistantMemories.scope, "team"),
          eq(assistantMemories.roomId, roomId),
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
        profileId: memory.profileId,
        roomId: memory.roomId,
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
          profileId: memory.profileId,
          roomId: memory.roomId,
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
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      estimatedCostUsd: row.estimatedCostUsd,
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
      inputTokens: message.inputTokens ?? 0,
      outputTokens: message.outputTokens ?? 0,
      estimatedCostUsd: message.estimatedCostUsd ?? 0,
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

  private static extractTerms(query: string): string[] {
    return query
      .replace(/[^\p{L}\p{N}._-]+/gu, " ")
      .trim()
      .split(/\s+/)
      .filter((w) => w.length >= 2)
      .slice(0, 5);
  }
}
