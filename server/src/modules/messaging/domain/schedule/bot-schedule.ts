import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { BotScheduleKind, BotScheduleLastStatus } from "../../messaging.facade";
import { CronSchedulePolicy } from "./cron-schedule.policy";

export class BotSchedule {
  private static readonly MAX_TITLE_LENGTH = 100;
  private static readonly MAX_PROMPT_LENGTH = 2000;

  readonly id!: string;
  readonly roomId!: string;
  readonly botId!: string;
  readonly ownerUserId!: string;
  readonly title!: string;
  readonly prompt!: string;
  readonly scheduleKind!: BotScheduleKind;
  readonly cronExpr!: string | null;
  readonly runAt!: Date | null;
  readonly timezone!: string;
  readonly enabled!: boolean;
  readonly nextRunAt!: Date | null;
  readonly lastRunAt!: Date | null;
  readonly lastStatus!: BotScheduleLastStatus | null;
  readonly lastError!: string | null;
  readonly notifyOnComplete!: boolean;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<BotSchedule>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    roomId: string;
    botId: string;
    ownerUserId: string;
    title: string;
    prompt: string;
    scheduleKind: BotScheduleKind;
    cronExpr?: string | null;
    runAt?: Date | null;
    timezone?: string;
    enabled?: boolean;
    notifyOnComplete?: boolean;
    now: Date;
  }): BotSchedule {
    const title = params.title.trim();
    const prompt = params.prompt.trim();
    if (!title || title.length > BotSchedule.MAX_TITLE_LENGTH) {
      throw new DomainRuleViolation(`일정 제목은 1~${BotSchedule.MAX_TITLE_LENGTH}자여야 합니다.`);
    }
    if (!prompt || prompt.length > BotSchedule.MAX_PROMPT_LENGTH) {
      throw new DomainRuleViolation(
        `실행 프롬프트는 1~${BotSchedule.MAX_PROMPT_LENGTH}자여야 합니다.`,
      );
    }

    const timezone = CronSchedulePolicy.validateTimezone(params.timezone ?? "Asia/Seoul");
    const enabled = params.enabled !== false;

    let cronExpr: string | null = null;
    let runAt: Date | null = null;
    let nextRunAt: Date | null;

    if (params.scheduleKind === "cron") {
      const expr = (params.cronExpr ?? "").trim();
      if (!expr) {
        throw new DomainRuleViolation("반복 일정(cron)에는 cron 표현식이 필요합니다.");
      }
      cronExpr = expr;
      nextRunAt = enabled ? CronSchedulePolicy.computeNextRun(expr, timezone, params.now) : null;
    } else {
      if (!params.runAt || Number.isNaN(params.runAt.getTime())) {
        throw new DomainRuleViolation("1회 일정(once)에는 실행 시각(runAt)이 필요합니다.");
      }
      if (params.runAt.getTime() <= params.now.getTime() - 60_000) {
        throw new DomainRuleViolation("1회 일정의 실행 시각은 현재 이후여야 합니다.");
      }
      runAt = params.runAt;
      nextRunAt = enabled ? params.runAt : null;
    }

    return new BotSchedule({
      id: params.id,
      roomId: params.roomId,
      botId: params.botId,
      ownerUserId: params.ownerUserId,
      title,
      prompt,
      scheduleKind: params.scheduleKind,
      cronExpr,
      runAt,
      timezone,
      enabled,
      nextRunAt,
      lastRunAt: null,
      lastStatus: null,
      lastError: null,
      notifyOnComplete: params.notifyOnComplete !== false,
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<BotSchedule>): BotSchedule {
    return new BotSchedule({
      ...row,
      cronExpr: row.cronExpr ?? null,
      runAt: row.runAt ?? null,
      nextRunAt: row.nextRunAt ?? null,
      lastRunAt: row.lastRunAt ?? null,
      lastStatus: row.lastStatus ?? null,
      lastError: row.lastError ?? null,
      deletedAt: row.deletedAt ?? null,
    });
  }

  update(params: {
    title?: string;
    prompt?: string;
    cronExpr?: string | null;
    runAt?: Date | null;
    timezone?: string;
    enabled?: boolean;
    notifyOnComplete?: boolean;
    now: Date;
  }): void {
    const nextTitle = params.title !== undefined ? params.title.trim() : this.title;
    const nextPrompt = params.prompt !== undefined ? params.prompt.trim() : this.prompt;
    if (!nextTitle || nextTitle.length > BotSchedule.MAX_TITLE_LENGTH) {
      throw new DomainRuleViolation(`일정 제목은 1~${BotSchedule.MAX_TITLE_LENGTH}자여야 합니다.`);
    }
    if (!nextPrompt || nextPrompt.length > BotSchedule.MAX_PROMPT_LENGTH) {
      throw new DomainRuleViolation(
        `실행 프롬프트는 1~${BotSchedule.MAX_PROMPT_LENGTH}자여야 합니다.`,
      );
    }

    const nextTimezone =
      params.timezone !== undefined
        ? CronSchedulePolicy.validateTimezone(params.timezone)
        : this.timezone;
    const nextEnabled = params.enabled !== undefined ? params.enabled : this.enabled;
    const nextCronExpr =
      this.scheduleKind === "cron"
        ? (params.cronExpr !== undefined ? params.cronExpr?.trim() || null : this.cronExpr)
        : null;
    const nextRunAtParam =
      this.scheduleKind === "once"
        ? (params.runAt !== undefined ? params.runAt : this.runAt)
        : null;

    let computedNext: Date | null = null;
    if (nextEnabled) {
      if (this.scheduleKind === "cron") {
        if (!nextCronExpr) {
          throw new DomainRuleViolation("반복 일정(cron)에는 cron 표현식이 필요합니다.");
        }
        computedNext = CronSchedulePolicy.computeNextRun(nextCronExpr, nextTimezone, params.now);
      } else {
        if (!nextRunAtParam) {
          throw new DomainRuleViolation("1회 일정(once)에는 실행 시각(runAt)이 필요합니다.");
        }
        computedNext = nextRunAtParam;
      }
    }

    this.assign({
      title: nextTitle,
      prompt: nextPrompt,
      cronExpr: nextCronExpr,
      runAt: nextRunAtParam,
      timezone: nextTimezone,
      enabled: nextEnabled,
      nextRunAt: computedNext,
      notifyOnComplete:
        params.notifyOnComplete !== undefined ? params.notifyOnComplete : this.notifyOnComplete,
      updatedAt: params.now,
    });
  }

  recordRunResult(params: { status: "ok" | "failed"; error?: string | null; now: Date }): void {
    let nextRunAt: Date | null = null;
    let enabled = this.enabled;

    if (this.scheduleKind === "once") {
      enabled = false;
      nextRunAt = null;
    } else if (this.enabled && this.cronExpr) {
      nextRunAt = CronSchedulePolicy.computeNextRun(this.cronExpr, this.timezone, params.now);
    }

    this.assign({
      enabled,
      nextRunAt,
      lastRunAt: params.now,
      lastStatus: params.status,
      lastError: params.error ? params.error.slice(0, 800) : null,
      updatedAt: params.now,
    });
  }

  recordManualRunResult(params: { status: "ok" | "failed"; error?: string | null; now: Date }): void {
    // 수동 즉시 실행은 예정된 활성화 상태와 다음 실행 시각을 유지하고 실행 이력만 갱신합니다.
    this.assign({
      lastRunAt: params.now,
      lastStatus: params.status,
      lastError: params.error ? params.error.slice(0, 800) : null,
      updatedAt: params.now,
    });
  }

  markSkippedAndDisable(reason: string, now: Date): void {
    this.assign({
      enabled: false,
      nextRunAt: null,
      lastRunAt: now,
      lastStatus: "skipped",
      lastError: reason.slice(0, 500),
      updatedAt: now,
    });
  }

  softDelete(now: Date): void {
    this.assign({
      enabled: false,
      nextRunAt: null,
      deletedAt: now,
      updatedAt: now,
    });
  }

  private assign(patch: Partial<EntityData<BotSchedule>>): void {
    Object.assign(this, patch);
  }
}
