import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { AssistantMemoryCategory, AssistantScope } from "../../assistant.facade";

export class AssistantMemory {
  private static readonly MAX_CONTENT_LENGTH = 1200;

  readonly id!: string;
  readonly scope!: AssistantScope;
  readonly profileId!: string | null;
  readonly roomId!: string | null;
  readonly ownerUserId!: string;
  readonly category!: AssistantMemoryCategory;
  readonly content!: string;
  readonly importance!: number;
  readonly sourceThreadId!: string | null;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<AssistantMemory>) {
    Object.assign(this, data);
  }

  static createPersonal(params: {
    id: string;
    ownerUserId: string;
    profileId?: string | null;
    category: AssistantMemoryCategory;
    content: string;
    importance?: number;
    sourceThreadId?: string | null;
    now: Date;
  }): AssistantMemory {
    return AssistantMemory.createForBot({
      id: params.id,
      scope: "personal",
      profileId: params.profileId ?? null,
      ownerUserId: params.ownerUserId,
      category: params.category,
      content: params.content,
      importance: params.importance,
      sourceThreadId: params.sourceThreadId,
      now: params.now,
    });
  }

  static createForBot(params: {
    id: string;
    scope: "personal" | "org";
    profileId: string | null;
    ownerUserId: string;
    category: AssistantMemoryCategory;
    content: string;
    importance?: number;
    sourceThreadId?: string | null;
    now: Date;
  }): AssistantMemory {
    const content = params.content.trim();
    if (!content || content.length > AssistantMemory.MAX_CONTENT_LENGTH) {
      throw new DomainRuleViolation(
        `기억 내용은 1~${AssistantMemory.MAX_CONTENT_LENGTH}자여야 합니다.`,
      );
    }
    const importance = Math.min(5, Math.max(1, Math.round(params.importance ?? 3)));

    return new AssistantMemory({
      id: params.id,
      scope: params.scope,
      profileId: params.profileId,
      roomId: null,
      ownerUserId: params.ownerUserId,
      category: params.category,
      content,
      importance,
      sourceThreadId: params.sourceThreadId ?? null,
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  /**
   * 팀 채팅방 전용 공유 기억을 생성합니다. 개인 기억·조직 기억 목록과 항상 격리됩니다.
   */
  static createRoomShared(params: {
    id: string;
    roomId: string;
    profileId?: string | null;
    ownerUserId: string;
    category: AssistantMemoryCategory;
    content: string;
    importance?: number;
    sourceThreadId?: string | null;
    now: Date;
  }): AssistantMemory {
    const roomId = params.roomId.trim();
    if (!roomId) {
      throw new DomainRuleViolation("방 공유 기억에는 대화방 ID가 필수입니다.");
    }
    const content = params.content.trim();
    if (!content || content.length > AssistantMemory.MAX_CONTENT_LENGTH) {
      throw new DomainRuleViolation(
        `기억 내용은 1~${AssistantMemory.MAX_CONTENT_LENGTH}자여야 합니다.`,
      );
    }
    const importance = Math.min(5, Math.max(1, Math.round(params.importance ?? 3)));

    return new AssistantMemory({
      id: params.id,
      scope: "team",
      profileId: params.profileId ?? null,
      roomId,
      ownerUserId: params.ownerUserId,
      category: params.category,
      content,
      importance,
      sourceThreadId: params.sourceThreadId ?? null,
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<AssistantMemory>): AssistantMemory {
    return new AssistantMemory({
      ...row,
      profileId: row.profileId ?? null,
      roomId: row.roomId ?? null,
    });
  }

  canBeAccessedBy(userId: string, role?: "owner" | "admin" | "member"): boolean {
    if (this.deletedAt !== null) return false;
    // 방 공유 기억은 개인·조직 기억 API에서 노출하지 않고 대화방 멤버십 검증 경로로만 접근합니다.
    if (this.scope === "team" || this.roomId !== null) return false;
    if (this.scope === "org") {
      return role === "owner" || role === "admin";
    }
    return this.scope === "personal" && this.ownerUserId === userId;
  }

  isRoomMemoryOf(roomId: string): boolean {
    return this.deletedAt === null && this.scope === "team" && this.roomId === roomId;
  }

  softDelete(now: Date): void {
    this.assign({ deletedAt: now, updatedAt: now });
  }

  private assign(patch: Partial<EntityData<AssistantMemory>>): void {
    Object.assign(this, patch);
  }
}
