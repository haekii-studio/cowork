import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { AssistantMemoryCategory, AssistantScope } from "../../assistant.facade";

export class AssistantMemory {
  private static readonly MAX_CONTENT_LENGTH = 1200;

  readonly id!: string;
  readonly scope!: AssistantScope;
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
      scope: "personal",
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
    return new AssistantMemory(row);
  }

  canBeAccessedBy(userId: string): boolean {
    return this.deletedAt === null && this.scope === "personal" && this.ownerUserId === userId;
  }

  softDelete(now: Date): void {
    this.assign({ deletedAt: now, updatedAt: now });
  }

  private assign(patch: Partial<EntityData<AssistantMemory>>): void {
    Object.assign(this, patch);
  }
}
