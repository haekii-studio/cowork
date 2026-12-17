import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";

export class AssistantThread {
  private static readonly MAX_TITLE_LENGTH = 120;

  readonly id!: string;
  readonly profileId!: string;
  readonly ownerUserId!: string;
  readonly title!: string;
  readonly rollingSummary!: string;
  readonly summarizedUntilSeq!: number;
  readonly lastMessageAt!: Date;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<AssistantThread>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    profileId: string;
    ownerUserId: string;
    title?: string;
    now: Date;
  }): AssistantThread {
    const title = (params.title ?? "").trim() || "새 대화";
    if (title.length > AssistantThread.MAX_TITLE_LENGTH) {
      throw new DomainRuleViolation(
        `대화 제목은 최대 ${AssistantThread.MAX_TITLE_LENGTH}자까지 입력할 수 있습니다.`,
      );
    }

    return new AssistantThread({
      id: params.id,
      profileId: params.profileId,
      ownerUserId: params.ownerUserId,
      title,
      rollingSummary: "",
      summarizedUntilSeq: 0,
      lastMessageAt: params.now,
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<AssistantThread>): AssistantThread {
    return new AssistantThread(row);
  }

  isOwnedBy(userId: string): boolean {
    return this.deletedAt === null && this.ownerUserId === userId;
  }

  autoTitleIfDefault(firstUserMessage: string, now: Date): void {
    if (this.title !== "새 대화") return;
    const firstLine = firstUserMessage.trim().split(/\r?\n/)[0]?.trim() ?? "";
    if (!firstLine) return;
    const nextTitle = firstLine.length > 48 ? `${firstLine.slice(0, 48)}…` : firstLine;
    this.assign({ title: nextTitle, updatedAt: now });
  }

  recordActivity(now: Date): void {
    this.assign({ lastMessageAt: now, updatedAt: now });
  }

  applySummary(rollingSummary: string, summarizedUntilSeq: number, now: Date): void {
    this.assign({
      rollingSummary: rollingSummary.trim().slice(0, 4000),
      summarizedUntilSeq,
      updatedAt: now,
    });
  }

  softDelete(now: Date): void {
    this.assign({ deletedAt: now, updatedAt: now });
  }

  private assign(patch: Partial<EntityData<AssistantThread>>): void {
    Object.assign(this, patch);
  }
}
