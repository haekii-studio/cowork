import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { ASSISTANT_FACADE_TOKEN, type AssistantFacade } from "../../assistant";
import { IDENTITY_FACADE_TOKEN, type IdentityFacade } from "../../identity";
import { BotTurnOrchestrator } from "../application/runtime/bot-turn.orchestrator";
import { MessagingPresenter } from "../application/runtime/messaging-presenter";
import {
  REALTIME_BROKER_PORT,
  type RealtimeBrokerPort,
} from "../domain/ports/realtime-broker.port";
import {
  CHAT_ROOM_REPOSITORY,
  type ChatRoomRepository,
} from "../domain/room/chat-room.repository";
import {
  BOT_SCHEDULE_REPOSITORY,
  type BotScheduleRepository,
} from "../domain/schedule/bot-schedule.repository";

/**
 * 30초 주기로 실행 시각이 도래한 bot_schedules를 FOR UPDATE SKIP LOCKED로 점유해
 * 자율 봇 응답을 실행하는 서버 내장 스케줄 러너입니다.
 */
@Injectable()
export class BotScheduleRunner implements OnModuleInit, OnModuleDestroy {
  private static readonly POLL_INTERVAL_MS = 30_000;
  private static readonly BATCH_LIMIT = 5;

  private readonly logger = new Logger(BotScheduleRunner.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(BOT_SCHEDULE_REPOSITORY) private readonly scheduleRepo: BotScheduleRepository,
    @Inject(CHAT_ROOM_REPOSITORY) private readonly roomRepo: ChatRoomRepository,
    @Inject(IDENTITY_FACADE_TOKEN) private readonly identity: IdentityFacade,
    @Inject(ASSISTANT_FACADE_TOKEN) private readonly assistant: AssistantFacade,
    @Inject(BotTurnOrchestrator) private readonly orchestrator: BotTurnOrchestrator,
    @Inject(MessagingPresenter) private readonly presenter: MessagingPresenter,
    @Inject(REALTIME_BROKER_PORT) private readonly broker: RealtimeBrokerPort,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    if (
      process.env.NODE_ENV === "test" ||
      process.env.COWORK_DISABLE_SCHEDULER === "1" ||
      process.env.COOP_DISABLE_SCHEDULER === "1" ||
      process.env.DEN_DISABLE_SCHEDULER === "1"
    ) {
      return;
    }
    this.timer = setInterval(() => {
      void this.tick();
    }, BotScheduleRunner.POLL_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const now = this.clock.now();
      const due = await this.tx.inWriteTx(() =>
        this.scheduleRepo.claimDueSchedules(now, BotScheduleRunner.BATCH_LIMIT),
      );
      if (due.length === 0) return 0;

      for (const schedule of due) {
        await this.runSingleSchedule(schedule);
      }
      return due.length;
    } catch (err) {
      this.logger.warn(
        `봇 스케줄 폴링 중 오류 발생: ${err instanceof Error ? err.message : String(err)}`,
      );
      return 0;
    } finally {
      this.running = false;
    }
  }

  private async runSingleSchedule(
    schedule: Awaited<ReturnType<BotScheduleRepository["claimDueSchedules"]>>[number],
  ): Promise<void> {
    const [owner, membership, memberUserIds, bot] = await Promise.all([
      this.identity.findActiveUserById(schedule.ownerUserId),
      this.tx.inReadTx(() =>
        this.roomRepo.findActiveUserMember(schedule.roomId, schedule.ownerUserId),
      ),
      this.tx.inReadTx(() => this.roomRepo.listActiveUserIdsInRoom(schedule.roomId)),
      this.assistant.findReadableBot(schedule.botId, schedule.ownerUserId),
    ]);

    if (!owner || !membership || !bot) {
      schedule.markSkippedAndDisable(
        "일정 소유자·대화방 참여 또는 대상 봇이 비활성화되어 자동 중지되었습니다.",
        this.clock.now(),
      );
      await this.tx.inWriteTx(() => this.scheduleRepo.save(schedule));
      return;
    }

    try {
      await this.orchestrator.executeScheduledRun(schedule, owner);
      schedule.recordRunResult({ status: "ok", now: this.clock.now() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`예약 일정 실행 실패 (${schedule.id}): ${msg}`);
      schedule.recordRunResult({ status: "failed", error: msg, now: this.clock.now() });
    }

    await this.tx.inWriteTx(() => this.scheduleRepo.save(schedule));
    this.broker.publishToUsers(memberUserIds, {
      type: "schedule.updated",
      roomId: schedule.roomId,
      schedule: this.presenter.toScheduleView(schedule, bot.name),
    });
  }
}
