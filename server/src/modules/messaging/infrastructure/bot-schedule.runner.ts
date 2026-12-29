import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { ASSISTANT_FACADE_TOKEN, type AssistantFacade } from "../../assistant";
import { IDENTITY_FACADE_TOKEN, type IdentityFacade } from "../../identity";
import { ONTOLOGY_FACADE_TOKEN, type OntologyFacade } from "../../ontology";
import { OnboardingDmHook } from "../application/onboarding/onboarding-dm.hook";
import { BotTurnOrchestrator } from "../application/runtime/bot-turn.orchestrator";
import { MessagingPresenter } from "../application/runtime/messaging-presenter";
import { ProactiveBotDmDispatcher } from "../application/runtime/proactive-bot-dm.dispatcher";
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
import { WeeklyKnowledgeAuditPolicy } from "../domain/schedule/weekly-knowledge-audit.policy";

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
    @Optional() @Inject(ONTOLOGY_FACADE_TOKEN) private readonly ontology?: OntologyFacade,
    @Optional()
    @Inject(ProactiveBotDmDispatcher)
    private readonly proactiveDm?: ProactiveBotDmDispatcher,
    @Optional()
    @Inject(OnboardingDmHook)
    private readonly onboardingHook?: OnboardingDmHook,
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
    void this.ensureDefaultWeeklyAuditSchedule();
    this.timer = setInterval(() => {
      void this.tick();
    }, BotScheduleRunner.POLL_INTERVAL_MS);
    this.timer.unref();
  }

  async ensureDefaultWeeklyAuditSchedule(): Promise<boolean> {
    if (!this.onboardingHook || !this.proactiveDm) return false;
    try {
      const users =
        typeof this.identity.listActiveUsers === "function"
          ? await this.identity.listActiveUsers()
          : [];
      let ownerUserId = users.find((u) => u.role === "owner")?.id;
      if (!ownerUserId) {
        const adminIds = await this.identity.listAdminUserIds();
        ownerUserId = adminIds[0];
      }
      if (!ownerUserId) return false;
      const ensured = await this.assistant.ensureSystemAgents(ownerUserId);
      if (!ensured) return false;
      const roomId = await this.proactiveDm.ensureBotDmRoom({
        userId: ownerUserId,
        bot: ensured.systemHelper,
      });
      return this.onboardingHook.ensureWeeklyKnowledgeAuditSchedule({
        roomId,
        botId: ensured.systemHelper.id,
        ownerUserId,
      });
    } catch (err) {
      this.logger.warn(
        `주간 지식베이스 점검 기본 스케줄 보장을 건너뛰었습니다: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return false;
    }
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
      if (
        WeeklyKnowledgeAuditPolicy.isWeeklyAuditSchedule(schedule) &&
        this.ontology &&
        this.proactiveDm
      ) {
        const now = this.clock.now();
        const report = await this.ontology.getReviewCandidates({
          asOf: now.toISOString(),
          expiringWithinDays: 14,
        });
        const bodyText = WeeklyKnowledgeAuditPolicy.formatReport(report);
        await this.proactiveDm.postProactiveMessageOnce({
          roomId: schedule.roomId,
          botId: schedule.botId,
          userId: schedule.ownerUserId,
          bodyText,
          clientMsgId: WeeklyKnowledgeAuditPolicy.dailyClientMsgId(schedule.id, now),
        });
      } else {
        await this.orchestrator.executeScheduledRun(schedule, owner);
      }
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
