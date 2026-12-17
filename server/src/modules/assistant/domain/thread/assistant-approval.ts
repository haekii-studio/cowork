import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { AssistantApprovalStatus } from "../../assistant.facade";

export class AssistantApproval {
  readonly id!: string;
  readonly ownerUserId!: string;
  readonly threadId!: string;
  readonly messageId!: string | null;
  readonly toolName!: string;
  readonly title!: string;
  readonly summary!: string;
  readonly toolArgs!: Readonly<Record<string, unknown>>;
  readonly status!: AssistantApprovalStatus;
  readonly resultSummary!: string | null;
  readonly decidedAt!: Date | null;
  readonly createdAt!: Date;

  private constructor(data: EntityData<AssistantApproval>) {
    Object.assign(this, data);
  }

  static createPending(params: {
    id: string;
    ownerUserId: string;
    threadId: string;
    messageId?: string | null;
    toolName: string;
    title: string;
    summary: string;
    toolArgs: Record<string, unknown>;
    now: Date;
  }): AssistantApproval {
    return new AssistantApproval({
      id: params.id,
      ownerUserId: params.ownerUserId,
      threadId: params.threadId,
      messageId: params.messageId ?? null,
      toolName: params.toolName.trim(),
      title: params.title.trim().slice(0, 160),
      summary: params.summary.trim().slice(0, 600),
      toolArgs: structuredClone(params.toolArgs),
      status: "pending",
      resultSummary: null,
      decidedAt: null,
      createdAt: params.now,
    });
  }

  static reconstitute(row: EntityData<AssistantApproval>): AssistantApproval {
    return new AssistantApproval(row);
  }

  isOwnedBy(userId: string): boolean {
    return this.ownerUserId === userId;
  }

  assertPending(): void {
    if (this.status !== "pending") {
      throw new DomainRuleViolation("이미 처리된 승인 요청입니다.");
    }
  }

  attachMessage(messageId: string): void {
    this.assign({ messageId });
  }

  markExecuted(resultSummary: string, now: Date): void {
    this.assertPending();
    this.assign({
      status: "executed",
      resultSummary: resultSummary.trim().slice(0, 1000),
      decidedAt: now,
    });
  }

  markRejected(reason: string | undefined, now: Date): void {
    this.assertPending();
    this.assign({
      status: "rejected",
      resultSummary: (reason?.trim() || "사용자가 실행을 거절했습니다.").slice(0, 1000),
      decidedAt: now,
    });
  }

  markFailed(errorMessage: string, now: Date): void {
    this.assertPending();
    this.assign({
      status: "failed",
      resultSummary: errorMessage.trim().slice(0, 1000),
      decidedAt: now,
    });
  }

  private assign(patch: Partial<EntityData<AssistantApproval>>): void {
    Object.assign(this, patch);
  }
}
