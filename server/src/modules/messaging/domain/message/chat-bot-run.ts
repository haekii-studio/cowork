import type { EntityData } from "../../../../shared/domain/entity-data";
import type { ChatBotRunStatus, ChatBotTriggerType } from "../../messaging.facade";

export class ChatBotRun {
  readonly id!: string;
  readonly roomId!: string;
  readonly botId!: string;
  readonly triggerType!: ChatBotTriggerType;
  readonly triggerMessageId!: string | null;
  readonly responseMessageId!: string | null;
  readonly scheduleId!: string | null;
  readonly status!: ChatBotRunStatus;
  readonly modelUsed!: string | null;
  readonly billingSource!: "org" | "personal";
  readonly inputTokens!: number;
  readonly outputTokens!: number;
  readonly estimatedCostUsd!: number;
  readonly errorMessage!: string | null;
  readonly startedAt!: Date;
  readonly finishedAt!: Date | null;

  private constructor(data: EntityData<ChatBotRun>) {
    Object.assign(this, data);
  }

  static start(params: {
    id: string;
    roomId: string;
    botId: string;
    triggerType: ChatBotTriggerType;
    triggerMessageId?: string | null;
    scheduleId?: string | null;
    billingSource?: "org" | "personal";
    now: Date;
  }): ChatBotRun {
    return new ChatBotRun({
      id: params.id,
      roomId: params.roomId,
      botId: params.botId,
      triggerType: params.triggerType,
      triggerMessageId: params.triggerMessageId ?? null,
      responseMessageId: null,
      scheduleId: params.scheduleId ?? null,
      status: "running",
      modelUsed: null,
      billingSource: params.billingSource ?? "org",
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      errorMessage: null,
      startedAt: params.now,
      finishedAt: null,
    });
  }

  static reconstitute(row: EntityData<ChatBotRun>): ChatBotRun {
    return new ChatBotRun({
      ...row,
      triggerMessageId: row.triggerMessageId ?? null,
      responseMessageId: row.responseMessageId ?? null,
      scheduleId: row.scheduleId ?? null,
      modelUsed: row.modelUsed ?? null,
      billingSource: row.billingSource ?? "org",
      errorMessage: row.errorMessage ?? null,
      finishedAt: row.finishedAt ?? null,
    });
  }

  complete(params: {
    responseMessageId: string;
    modelUsed: string;
    billingSource?: "org" | "personal";
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
    now: Date;
  }): void {
    this.assign({
      responseMessageId: params.responseMessageId,
      status: "completed",
      modelUsed: params.modelUsed,
      billingSource: params.billingSource ?? this.billingSource,
      inputTokens: params.inputTokens,
      outputTokens: params.outputTokens,
      estimatedCostUsd: params.estimatedCostUsd,
      finishedAt: params.now,
    });
  }

  fail(errorMessage: string, now: Date): void {
    this.assign({
      status: "failed",
      errorMessage: errorMessage.slice(0, 1000),
      finishedAt: now,
    });
  }

  private assign(patch: Partial<EntityData<ChatBotRun>>): void {
    Object.assign(this, patch);
  }
}
