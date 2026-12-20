import type { EntityData } from "../../../../shared/domain/entity-data";
import type { ChatApprovalStatus } from "../../messaging.facade";

export class ChatApproval {
  readonly id!: string;
  readonly roomId!: string;
  readonly messageId!: string | null;
  readonly botId!: string | null;
  readonly requestedByUserId!: string;
  readonly decidedByUserId!: string | null;
  readonly toolName!: string;
  readonly title!: string;
  readonly summary!: string;
  readonly toolArgs!: Readonly<Record<string, unknown>>;
  readonly status!: ChatApprovalStatus;
  readonly resultSummary!: string | null;
  readonly decidedAt!: Date | null;
  readonly createdAt!: Date;

  private constructor(data: EntityData<ChatApproval>) {
    Object.assign(this, data);
  }

  static createPending(params: {
    id: string;
    roomId: string;
    botId: string | null;
    requestedByUserId: string;
    toolName: string;
    title: string;
    summary: string;
    toolArgs: Record<string, unknown>;
    now: Date;
  }): ChatApproval {
    return new ChatApproval({
      id: params.id,
      roomId: params.roomId,
      messageId: null,
      botId: params.botId,
      requestedByUserId: params.requestedByUserId,
      decidedByUserId: null,
      toolName: params.toolName,
      title: params.title.trim().slice(0, 160),
      summary: params.summary.trim().slice(0, 600),
      toolArgs: structuredClone(params.toolArgs),
      status: "pending",
      resultSummary: null,
      decidedAt: null,
      createdAt: params.now,
    });
  }

  static reconstitute(row: EntityData<ChatApproval>): ChatApproval {
    return new ChatApproval({
      ...row,
      messageId: row.messageId ?? null,
      botId: row.botId ?? null,
      decidedByUserId: row.decidedByUserId ?? null,
      resultSummary: row.resultSummary ?? null,
      decidedAt: row.decidedAt ?? null,
    });
  }

  canBeDecidedBy(userId: string): boolean {
    return this.requestedByUserId === userId;
  }

  attachMessage(messageId: string): void {
    this.assign({ messageId });
  }

  markExecuted(decidedByUserId: string, resultSummary: string, now: Date): void {
    this.assign({
      decidedByUserId,
      status: "executed",
      resultSummary: resultSummary.slice(0, 800),
      decidedAt: now,
    });
  }

  markRejected(decidedByUserId: string, reason: string | undefined, now: Date): void {
    this.assign({
      decidedByUserId,
      status: "rejected",
      resultSummary: reason?.trim() || "사용자가 거절했습니다.",
      decidedAt: now,
    });
  }

  markFailed(decidedByUserId: string, errorMessage: string, now: Date): void {
    this.assign({
      decidedByUserId,
      status: "failed",
      resultSummary: errorMessage.slice(0, 800),
      decidedAt: now,
    });
  }

  private assign(patch: Partial<EntityData<ChatApproval>>): void {
    Object.assign(this, patch);
  }
}
