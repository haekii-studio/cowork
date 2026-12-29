import crypto from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { ASSISTANT_FACADE_TOKEN, type AssistantFacade } from "../../../assistant";
import type { UserOnboardingEvent, UserOnboardingHook } from "../../../identity";
import { OnboardingMessagePolicy } from "../../domain/onboarding/onboarding-message.policy";
import { BotSchedule } from "../../domain/schedule/bot-schedule";
import {
  BOT_SCHEDULE_REPOSITORY,
  type BotScheduleRepository,
} from "../../domain/schedule/bot-schedule.repository";
import { WeeklyKnowledgeAuditPolicy } from "../../domain/schedule/weekly-knowledge-audit.policy";
import { ProactiveBotDmDispatcher } from "../runtime/proactive-bot-dm.dispatcher";

/**
 * 최초 소유자 설정 · 로그인 · 초대 수락 직후 대상별 선제 온보딩 DM을 1회 멱등 발송합니다.
 * 소유자에게는 시스템 도우미의 주간 지식베이스 점검 기본 스케줄도 함께 멱등 등록합니다.
 */
@Injectable()
export class OnboardingDmHook implements UserOnboardingHook {
  private readonly logger = new Logger(OnboardingDmHook.name);

  constructor(
    @Inject(ASSISTANT_FACADE_TOKEN) private readonly assistant: AssistantFacade,
    @Inject(ProactiveBotDmDispatcher) private readonly proactiveDm: ProactiveBotDmDispatcher,
    @Inject(BOT_SCHEDULE_REPOSITORY) private readonly scheduleRepo: BotScheduleRepository,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  async onUserAuthenticated(event: UserOnboardingEvent): Promise<void> {
    const ensured = await this.assistant.ensureSystemAgents(
      event.role === "owner" ? event.userId : undefined,
    );
    if (!ensured) {
      this.logger.warn("기본 에이전트 2종을 아직 보장할 수 없어 온보딩 DM을 건너뜁니다.");
      return;
    }

    const systemHelper = ensured.systemHelper;
    const roomId = await this.proactiveDm.ensureBotDmRoom({
      userId: event.userId,
      bot: systemHelper,
    });

    const clientMsgId = OnboardingMessagePolicy.onboardingClientMsgId(event.userId);
    const bodyText = OnboardingMessagePolicy.buildOnboardingDm({
      displayName: event.displayName,
      role: event.role,
      roleNames: event.roleNames,
      permissions: event.permissions,
    });

    await this.proactiveDm.postProactiveMessageOnce({
      roomId,
      botId: systemHelper.id,
      userId: event.userId,
      bodyText,
      clientMsgId,
    });

    if (event.role === "owner") {
      await this.ensureWeeklyKnowledgeAuditSchedule({
        roomId,
        botId: systemHelper.id,
        ownerUserId: event.userId,
      });
    }
  }

  async ensureWeeklyKnowledgeAuditSchedule(params: {
    roomId: string;
    botId: string;
    ownerUserId: string;
  }): Promise<boolean> {
    const existing = await this.tx.inReadTx(() => this.scheduleRepo.listByRoom(params.roomId));
    if (existing.some((s) => WeeklyKnowledgeAuditPolicy.isWeeklyAuditSchedule(s))) {
      return false;
    }

    const schedule = BotSchedule.create({
      id: crypto.randomUUID(),
      roomId: params.roomId,
      botId: params.botId,
      ownerUserId: params.ownerUserId,
      title: WeeklyKnowledgeAuditPolicy.SCHEDULE_TITLE,
      prompt: WeeklyKnowledgeAuditPolicy.SCHEDULE_PROMPT,
      scheduleKind: "cron",
      cronExpr: WeeklyKnowledgeAuditPolicy.DEFAULT_CRON_EXPR,
      timezone: WeeklyKnowledgeAuditPolicy.DEFAULT_TIMEZONE,
      enabled: true,
      notifyOnComplete: true,
      now: this.clock.now(),
    });

    await this.tx.inWriteTx(async () => {
      const doubleCheck = await this.scheduleRepo.listByRoom(params.roomId);
      if (doubleCheck.some((s) => WeeklyKnowledgeAuditPolicy.isWeeklyAuditSchedule(s))) {
        return;
      }
      await this.scheduleRepo.save(schedule);
    });
    return true;
  }
}
