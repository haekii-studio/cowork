import crypto from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import {
  ASSISTANT_FACADE_TOKEN,
  type AssistantFacade,
  type BotExtraTool,
} from "../../../assistant";
import type { UserSummary } from "../../../identity";
import {
  NOTIFICATIONS_FACADE_TOKEN,
  type NotificationsFacade,
} from "../../../notifications";
import { ChatApproval } from "../../domain/approval/chat-approval";
import {
  CHAT_APPROVAL_REPOSITORY,
  type ChatApprovalRepository,
} from "../../domain/approval/chat-approval.repository";
import { ChatBotRun } from "../../domain/message/chat-bot-run";
import { ChatMessage } from "../../domain/message/chat-message";
import {
  CHAT_MESSAGE_REPOSITORY,
  type ChatMessageRepository,
} from "../../domain/message/chat-message.repository";
import {
  REALTIME_BROKER_PORT,
  type RealtimeBrokerPort,
} from "../../domain/ports/realtime-broker.port";
import {
  CHAT_ROOM_REPOSITORY,
  type ChatRoomRepository,
} from "../../domain/room/chat-room.repository";
import { BotSchedule } from "../../domain/schedule/bot-schedule";
import {
  BOT_SCHEDULE_REPOSITORY,
  type BotScheduleRepository,
} from "../../domain/schedule/bot-schedule.repository";
import type { ChatBotTriggerType } from "../../messaging.facade";
import type { ChatMessageView } from "../messaging.views";
import { MessagingPresenter } from "./messaging-presenter";

/**
 * 대화방 내 봇 응답 실행(1:1 DM · 그룹 @멘션 · 자율 스케줄)을 단일 파이프라인으로 조율합니다.
 * 외부 LLM 호출은 트랜잭션 밖에서 스트리밍하며, 완료 후 메시지와 실행 로그를 원자적으로 기록합니다.
 */
@Injectable()
export class BotTurnOrchestrator {
  private readonly logger = new Logger(BotTurnOrchestrator.name);

  constructor(
    @Inject(CHAT_ROOM_REPOSITORY) private readonly roomRepo: ChatRoomRepository,
    @Inject(CHAT_MESSAGE_REPOSITORY) private readonly messageRepo: ChatMessageRepository,
    @Inject(CHAT_APPROVAL_REPOSITORY) private readonly approvalRepo: ChatApprovalRepository,
    @Inject(BOT_SCHEDULE_REPOSITORY) private readonly scheduleRepo: BotScheduleRepository,
    @Inject(ASSISTANT_FACADE_TOKEN) private readonly assistant: AssistantFacade,
    @Inject(NOTIFICATIONS_FACADE_TOKEN) private readonly notifications: NotificationsFacade,
    @Inject(REALTIME_BROKER_PORT) private readonly broker: RealtimeBrokerPort,
    @Inject(MessagingPresenter) private readonly presenter: MessagingPresenter,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  /**
   * 사용자 메시지에 의해 트리거된 봇 응답을 비동기로 실행하고 WebSocket으로 실시간 스트리밍합니다.
   */
  triggerReplyInBackground(params: {
    roomId: string;
    botId: string;
    actor: UserSummary;
    triggerType: Exclude<ChatBotTriggerType, "schedule">;
    triggerMessageId: string;
    commandDirective?: string | null;
  }): void {
    void this.executeBotTurn({
      roomId: params.roomId,
      botId: params.botId,
      actor: params.actor,
      triggerType: params.triggerType,
      triggerMessageId: params.triggerMessageId,
      commandDirective: params.commandDirective ?? null,
      scheduleId: null,
      overridePrompt: null,
      notifyOnComplete: false,
      scheduleTitle: null,
    }).catch((err: unknown) => {
      this.logger.error(
        `봇 응답 백그라운드 실행 실패 (room=${params.roomId}, bot=${params.botId}): ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  /**
   * 스케줄(예약 실행 또는 즉시 시험 실행)에 의해 봇이 선제 메시지를 생성·게시합니다.
   */
  async executeScheduledRun(
    schedule: BotSchedule,
    owner: UserSummary,
  ): Promise<ChatMessageView | null> {
    return this.executeBotTurn({
      roomId: schedule.roomId,
      botId: schedule.botId,
      actor: owner,
      triggerType: "schedule",
      triggerMessageId: null,
      commandDirective: null,
      scheduleId: schedule.id,
      overridePrompt: `[예약 일정: ${schedule.title}]\n${schedule.prompt}`,
      notifyOnComplete: schedule.notifyOnComplete,
      scheduleTitle: schedule.title,
    });
  }

  private async executeBotTurn(params: {
    roomId: string;
    botId: string;
    actor: UserSummary;
    triggerType: ChatBotTriggerType;
    triggerMessageId: string | null;
    commandDirective: string | null;
    scheduleId: string | null;
    overridePrompt: string | null;
    notifyOnComplete: boolean;
    scheduleTitle: string | null;
  }): Promise<ChatMessageView | null> {
    const [room, memberUserIds, bot] = await Promise.all([
      this.tx.inReadTx(() => this.roomRepo.findById(params.roomId)),
      this.tx.inReadTx(() => this.roomRepo.listActiveUserIdsInRoom(params.roomId)),
      this.assistant.findReadableBot(params.botId, params.actor.id),
    ]);

    if (!room || !bot || memberUserIds.length === 0) {
      return null;
    }

    const startedAt = this.clock.now();
    const run = ChatBotRun.start({
      id: crypto.randomUUID(),
      roomId: room.id,
      botId: bot.id,
      triggerType: params.triggerType,
      triggerMessageId: params.triggerMessageId,
      scheduleId: params.scheduleId,
      billingSource: "org",
      now: startedAt,
    });

    await this.tx.inWriteTx(() => this.messageRepo.saveBotRun(run));

    this.broker.publishToUsers(memberUserIds, {
      type: "bot.start",
      roomId: room.id,
      runId: run.id,
      botId: bot.id,
      botName: bot.name,
      botAvatarShape: bot.avatarShape,
      botAvatarColor: bot.avatarColor,
      botAvatarUrl: bot.avatarUrl,
      triggerType: params.triggerType,
    });

    const recentMessages = await this.tx.inReadTx(() =>
      this.messageRepo.listRecentForBotContext({
        roomId: room.id,
        afterSeq: room.contextResetSeq,
        limit: 20,
      }),
    );

    const userIdsToResolve = [
      ...new Set(
        recentMessages
          .map((m) => m.senderUserId)
          .filter((id): id is string => typeof id === "string"),
      ),
    ];
    const botIdsToResolve = [
      ...new Set([
        bot.id,
        ...recentMessages
          .map((m) => m.senderBotId)
          .filter((id): id is string => typeof id === "string"),
      ]),
    ];
    const { users, bots } = await this.presenter.resolveActors({
      userIds: userIdsToResolve,
      botIds: botIdsToResolve,
    });

    const llmMessages: Array<{ role: "user" | "assistant"; content: string }> = [];
    for (const msg of recentMessages) {
      if (msg.messageKind === "context_reset" || msg.messageKind === "system") continue;
      if (!msg.bodyText.trim()) continue;
      if (msg.senderType === "bot" && msg.senderBotId === bot.id) {
        llmMessages.push({ role: "assistant", content: msg.bodyText });
      } else {
        const speakerName =
          msg.senderType === "bot"
            ? (msg.senderBotId ? bots.get(msg.senderBotId)?.name : null) ?? "다른 봇"
            : (msg.senderUserId ? users.get(msg.senderUserId)?.displayName : null) ?? "팀원";
        const content =
          room.kind === "group" ? `[${speakerName}]: ${msg.bodyText}` : msg.bodyText;
        llmMessages.push({ role: "user", content });
      }
    }

    if (params.overridePrompt) {
      llmMessages.push({ role: "user", content: params.overridePrompt });
    }
    if (llmMessages.length === 0) {
      llmMessages.push({ role: "user", content: "안녕하세요." });
    }

    const createdApprovals: ChatApproval[] = [];
    const scheduleTools = this.buildScheduleTools({
      roomId: room.id,
      botId: bot.id,
      botName: bot.name,
      ownerUserId: params.actor.id,
      memberUserIds,
    });

    const roomContextLines = [
      room.kind === "group"
        ? `현재 대화방은 팀 그룹 채팅방("${room.name}")입니다. 여러 팀원이 함께 보고 있으므로 간결하고 구조적으로 답변하세요.`
        : `현재 대화방은 ${params.actor.displayName}님과의 1:1 상시 대화방입니다.`,
      ...(params.commandDirective ? [`실행 명령 지시: ${params.commandDirective}`] : []),
      "사용자가 특정 시각이나 반복 주기로 미리 실행해 달라고 부탁하면 schedule_create 도구를 사용해 일정을 등록하고 결과를 안내하세요.",
      `현재 기준 시각(UTC): ${startedAt.toISOString()} (기본 사용자 타임존: Asia/Seoul).`,
    ];

    try {
      const turnResult = await this.assistant.runBotTurn({
        botId: bot.id,
        roomId: room.id,
        roomKind: room.kind,
        actor: {
          userId: params.actor.id,
          email: params.actor.email,
          displayName: params.actor.displayName,
          role: params.actor.role,
        },
        roomContextNote: roomContextLines.join("\n"),
        rollingSummary: room.rollingSummary,
        messages: llmMessages,
        extraTools: scheduleTools,
        allowWriteApprovals: true,
        onTextDelta: (text) => {
          this.broker.publishToUsers(memberUserIds, {
            type: "bot.delta",
            roomId: room.id,
            runId: run.id,
            botId: bot.id,
            text,
          });
        },
        onToolCall: (toolCall) => {
          this.broker.publishToUsers(memberUserIds, {
            type: "bot.tool",
            roomId: room.id,
            runId: run.id,
            botId: bot.id,
            toolCall,
          });
        },
        onToolResult: (toolCall) => {
          this.broker.publishToUsers(memberUserIds, {
            type: "bot.tool",
            roomId: room.id,
            runId: run.id,
            botId: bot.id,
            toolCall,
          });
        },
        onApprovalProposal: async (proposal) => {
          const approval = ChatApproval.createPending({
            id: crypto.randomUUID(),
            roomId: room.id,
            botId: bot.id,
            requestedByUserId: params.actor.id,
            toolName: proposal.toolName,
            title: proposal.title,
            summary: proposal.summary,
            toolArgs: proposal.toolArgs,
            now: this.clock.now(),
          });
          await this.tx.inWriteTx(() => this.approvalRepo.save(approval));
          createdApprovals.push(approval);
          this.broker.publishToUsers(memberUserIds, {
            type: "bot.approval",
            roomId: room.id,
            runId: run.id,
            approval: this.presenter.toApprovalView(approval),
          });
          return approval.id;
        },
      });

      const finishedAt = this.clock.now();
      const responseMsgId = crypto.randomUUID();

      const savedMessage = await this.tx.inWriteTx(async () => {
        const seq = await this.roomRepo.allocateNextSeq(room.id);
        const message = ChatMessage.create({
          id: responseMsgId,
          roomId: room.id,
          seq,
          senderType: "bot",
          senderBotId: bot.id,
          messageKind: params.triggerType === "schedule" ? "proactive" : "text",
          bodyText: turnResult.text,
          replyToMessageId: params.triggerMessageId,
          toolCalls: turnResult.toolCalls,
          modelUsed: turnResult.modelUsed,
          now: finishedAt,
        });
        await this.messageRepo.saveMessage(message);

        for (const approval of createdApprovals) {
          approval.attachMessage(message.id);
          await this.approvalRepo.save(approval);
        }

        const latestRoom = await this.roomRepo.findById(room.id);
        if (latestRoom) {
          latestRoom.recordMessage(seq, message.previewText(0), finishedAt);
          await this.roomRepo.saveRoom(latestRoom);
        }

        run.complete({
          responseMessageId: message.id,
          modelUsed: turnResult.modelUsed,
          billingSource: turnResult.billingSource ?? "org",
          inputTokens: turnResult.inputTokens,
          outputTokens: turnResult.outputTokens,
          estimatedCostUsd: turnResult.estimatedCostUsd,
          now: finishedAt,
        });
        await this.messageRepo.saveBotRun(run);
        return message;
      });

      const approvalsMap = new Map<string, ChatApproval[]>();
      if (createdApprovals.length > 0) {
        approvalsMap.set(savedMessage.id, createdApprovals);
      }

      const [view] = this.presenter.toMessageViews({
        messages: [savedMessage],
        viewerUserId: params.actor.id,
        users,
        bots,
        attachmentsByMessageId: new Map(),
        reactionsByMessageId: new Map(),
        approvalsByMessageId: approvalsMap,
        replyTargetsById: new Map(),
      });

      this.broker.publishToUsers(memberUserIds, {
        type: "bot.done",
        roomId: room.id,
        runId: run.id,
        botId: bot.id,
        message: view,
      });

      if (params.notifyOnComplete && params.triggerType === "schedule") {
        await this.notifications
          .send({
            userIds: memberUserIds,
            appSlug: null,
            title: `[${bot.name}] ${params.scheduleTitle ?? "예약 작업 완료"}`,
            body: savedMessage.previewText(0),
            deepLinkPath: `/messages/${room.id}`,
          })
          .catch((err: unknown) => {
            this.logger.warn(
              `예약 완료 알림 발송 실패: ${err instanceof Error ? err.message : String(err)}`,
            );
          });
      }

      return view ?? null;
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "봇 응답 생성 중 알 수 없는 오류가 발생했습니다.";
      run.fail(errorMessage, this.clock.now());
      await this.tx.inWriteTx(() => this.messageRepo.saveBotRun(run));

      this.broker.publishToUsers(memberUserIds, {
        type: "bot.error",
        roomId: room.id,
        runId: run.id,
        botId: bot.id,
        error: errorMessage,
      });

      if (params.triggerType === "schedule") {
        throw err;
      }
      return null;
    }
  }

  private buildScheduleTools(params: {
    roomId: string;
    botId: string;
    botName: string;
    ownerUserId: string;
    memberUserIds: ReadonlyArray<string>;
  }): BotExtraTool[] {
    return [
      {
        name: "schedule_create",
        description:
          "이 대화방에 봇 자율 예약 일정을 등록합니다. 지정된 시각(once) 또는 반복 주기(5필드 cron)에 봇이 자동으로 작업을 실행해 이 방에 먼저 메시지를 보냅니다.",
        inputJsonSchema: {
          type: "object",
          properties: {
            title: { type: "string", description: "일정 이름 (예: 평일 오전 9시 온톨로지 브리핑)" },
            prompt: { type: "string", description: "예약 시각에 봇이 실행할 구체적 지시 프롬프트" },
            scheduleKind: {
              type: "string",
              enum: ["once", "cron"],
              description: "1회 예약은 once, 반복 예약은 cron",
            },
            cronExpr: {
              type: "string",
              description: "scheduleKind='cron'일 때 필수. 5필드 cron (예: '0 9 * * 1-5')",
            },
            runAt: {
              type: "string",
              description:
                "scheduleKind='once'일 때 필수. ISO-8601 시각 문자열 (예: '2026-12-21T09:00:00+09:00')",
            },
            timezone: {
              type: "string",
              description: "IANA 타임존 (기본값 Asia/Seoul)",
            },
          },
          required: ["title", "prompt", "scheduleKind"],
        },
        execute: async (args) => {
          const scheduleKind = args.scheduleKind === "once" ? "once" : "cron";
          const runAt =
            typeof args.runAt === "string" && args.runAt.trim() ? new Date(args.runAt) : null;
          const schedule = BotSchedule.create({
            id: crypto.randomUUID(),
            roomId: params.roomId,
            botId: params.botId,
            ownerUserId: params.ownerUserId,
            title: String(args.title ?? "").trim(),
            prompt: String(args.prompt ?? "").trim(),
            scheduleKind,
            cronExpr: typeof args.cronExpr === "string" ? args.cronExpr : null,
            runAt,
            timezone: typeof args.timezone === "string" ? args.timezone : "Asia/Seoul",
            enabled: true,
            notifyOnComplete: true,
            now: this.clock.now(),
          });
          await this.tx.inWriteTx(() => this.scheduleRepo.save(schedule));
          const view = this.presenter.toScheduleView(schedule, params.botName);
          this.broker.publishToUsers(params.memberUserIds, {
            type: "schedule.updated",
            roomId: params.roomId,
            schedule: view,
          });
          return {
            created: true,
            id: schedule.id,
            title: schedule.title,
            scheduleKind: schedule.scheduleKind,
            cronExpr: schedule.cronExpr,
            nextRunAt: schedule.nextRunAt?.toISOString() ?? null,
            timezone: schedule.timezone,
          };
        },
      },
      {
        name: "schedule_list",
        description: "현재 대화방에 등록된 봇 자율 예약 일정 목록을 조회합니다.",
        inputJsonSchema: { type: "object", properties: {} },
        execute: async () => {
          const list = await this.tx.inReadTx(() => this.scheduleRepo.listByRoom(params.roomId));
          return list.map((s) => ({
            id: s.id,
            title: s.title,
            scheduleKind: s.scheduleKind,
            cronExpr: s.cronExpr,
            runAt: s.runAt?.toISOString() ?? null,
            timezone: s.timezone,
            enabled: s.enabled,
            nextRunAt: s.nextRunAt?.toISOString() ?? null,
            lastRunAt: s.lastRunAt?.toISOString() ?? null,
            lastStatus: s.lastStatus,
          }));
        },
      },
      {
        name: "schedule_cancel",
        description: "현재 대화방에 등록된 특정 예약 일정을 취소(삭제)합니다.",
        inputJsonSchema: {
          type: "object",
          properties: {
            scheduleId: { type: "string", description: "취소할 일정 ID" },
          },
          required: ["scheduleId"],
        },
        execute: async (args) => {
          const scheduleId = String(args.scheduleId ?? "").trim();
          const schedule = await this.tx.inReadTx(() => this.scheduleRepo.findById(scheduleId));
          if (!schedule || schedule.roomId !== params.roomId) {
            return { cancelled: false, reason: "해당 일정을 찾을 수 없습니다." };
          }
          schedule.softDelete(this.clock.now());
          await this.tx.inWriteTx(() => this.scheduleRepo.save(schedule));
          this.broker.publishToUsers(params.memberUserIds, {
            type: "schedule.deleted",
            roomId: params.roomId,
            scheduleId: schedule.id,
          });
          return { cancelled: true, id: schedule.id, title: schedule.title };
        },
      },
    ];
  }
}
