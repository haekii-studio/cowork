import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { botSchedules } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { BotSchedule } from "../domain/schedule/bot-schedule";
import type { BotScheduleRepository } from "../domain/schedule/bot-schedule.repository";
import type { BotScheduleKind, BotScheduleLastStatus } from "../messaging.facade";

@Injectable()
export class DrizzleBotScheduleRepository implements BotScheduleRepository {
  private static readonly CLAIM_LEASE_MS = 5 * 60_000;

  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findById(scheduleId: string): Promise<BotSchedule | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(botSchedules)
      .where(and(eq(botSchedules.id, scheduleId), isNull(botSchedules.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? BotSchedule.reconstitute(row) : null;
  }

  async listByRoom(roomId: string): Promise<BotSchedule[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(botSchedules)
      .where(and(eq(botSchedules.roomId, roomId), isNull(botSchedules.deletedAt)))
      .orderBy(desc(botSchedules.createdAt));
    return rows.map((row) => BotSchedule.reconstitute(row));
  }

  async claimDueSchedules(now: Date, limit: number): Promise<BotSchedule[]> {
    const leaseUntil = new Date(now.getTime() + DrizzleBotScheduleRepository.CLAIM_LEASE_MS);
    const res = await this.tx.current().execute(sql`
      WITH due AS (
        SELECT id
        FROM bot_schedules
        WHERE enabled = true
          AND deleted_at IS NULL
          AND next_run_at IS NOT NULL
          AND next_run_at <= ${now}
        ORDER BY next_run_at ASC
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE bot_schedules bs
      SET next_run_at = ${leaseUntil},
          updated_at = ${now}
      FROM due
      WHERE bs.id = due.id
      RETURNING
        bs.id,
        bs.room_id,
        bs.bot_id,
        bs.owner_user_id,
        bs.title,
        bs.prompt,
        bs.schedule_kind,
        bs.cron_expr,
        bs.run_at,
        bs.timezone,
        bs.enabled,
        bs.next_run_at,
        bs.last_run_at,
        bs.last_status,
        bs.last_error,
        bs.notify_on_complete,
        bs.created_at,
        bs.updated_at,
        bs.deleted_at
    `);

    const rows = (res.rows ?? []) as unknown as RawScheduleRow[];
    return rows.map((row) =>
      BotSchedule.reconstitute({
        id: row.id,
        roomId: row.room_id,
        botId: row.bot_id,
        ownerUserId: row.owner_user_id,
        title: row.title,
        prompt: row.prompt,
        scheduleKind: row.schedule_kind,
        cronExpr: row.cron_expr,
        runAt: row.run_at ? new Date(row.run_at) : null,
        timezone: row.timezone,
        enabled: row.enabled,
        nextRunAt: row.next_run_at ? new Date(row.next_run_at) : null,
        lastRunAt: row.last_run_at ? new Date(row.last_run_at) : null,
        lastStatus: row.last_status,
        lastError: row.last_error,
        notifyOnComplete: row.notify_on_complete,
        createdAt: new Date(row.created_at),
        updatedAt: new Date(row.updated_at),
        deletedAt: row.deleted_at ? new Date(row.deleted_at) : null,
      }),
    );
  }

  async save(schedule: BotSchedule): Promise<void> {
    await this.tx
      .current()
      .insert(botSchedules)
      .values({
        id: schedule.id,
        roomId: schedule.roomId,
        botId: schedule.botId,
        ownerUserId: schedule.ownerUserId,
        title: schedule.title,
        prompt: schedule.prompt,
        scheduleKind: schedule.scheduleKind,
        cronExpr: schedule.cronExpr,
        runAt: schedule.runAt,
        timezone: schedule.timezone,
        enabled: schedule.enabled,
        nextRunAt: schedule.nextRunAt,
        lastRunAt: schedule.lastRunAt,
        lastStatus: schedule.lastStatus,
        lastError: schedule.lastError,
        notifyOnComplete: schedule.notifyOnComplete,
        createdAt: schedule.createdAt,
        updatedAt: schedule.updatedAt,
        deletedAt: schedule.deletedAt,
      })
      .onConflictDoUpdate({
        target: botSchedules.id,
        set: {
          title: schedule.title,
          prompt: schedule.prompt,
          cronExpr: schedule.cronExpr,
          runAt: schedule.runAt,
          timezone: schedule.timezone,
          enabled: schedule.enabled,
          nextRunAt: schedule.nextRunAt,
          lastRunAt: schedule.lastRunAt,
          lastStatus: schedule.lastStatus,
          lastError: schedule.lastError,
          notifyOnComplete: schedule.notifyOnComplete,
          updatedAt: schedule.updatedAt,
          deletedAt: schedule.deletedAt,
        },
      });
  }
}

interface RawScheduleRow {
  id: string;
  room_id: string;
  bot_id: string;
  owner_user_id: string;
  title: string;
  prompt: string;
  schedule_kind: BotScheduleKind;
  cron_expr: string | null;
  run_at: string | Date | null;
  timezone: string;
  enabled: boolean;
  next_run_at: string | Date | null;
  last_run_at: string | Date | null;
  last_status: BotScheduleLastStatus | null;
  last_error: string | null;
  notify_on_complete: boolean;
  created_at: string | Date;
  updated_at: string | Date;
  deleted_at: string | Date | null;
}
