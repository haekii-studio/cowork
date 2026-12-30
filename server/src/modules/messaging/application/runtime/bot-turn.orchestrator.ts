import crypto from "node:crypto";
import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import {
  ASSISTANT_FACADE_TOKEN,
  SystemAgentsPolicy,
  type AssistantFacade,
  type BotExtraTool,
  type BotSummary,
} from "../../../assistant";
import {
  IDENTITY_FACADE_TOKEN,
  type IdentityFacade,
  type UserSummary,
} from "../../../identity";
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
import { OnboardingMessagePolicy } from "../../domain/onboarding/onboarding-message.policy";
import {
  REALTIME_BROKER_PORT,
  type RealtimeBrokerPort,
} from "../../domain/ports/realtime-broker.port";
import type { ChatRoom } from "../../domain/room/chat-room";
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
import { MESSAGING_QUERY, type MessagingQuery } from "../messaging.query";
import type { ChatMessageView } from "../messaging.views";
import { MessagingPresenter } from "./messaging-presenter";
import { ProactiveBotDmDispatcher } from "./proactive-bot-dm.dispatcher";

/**
 * 대화방 내 봇 응답 실행(1:1 DM · 그룹 @멘션/답장 · 자율 스케줄)을 단일 파이프라인으로 조율합니다.
 * 외부 LLM 호출은 트랜잭션 밖에서 스트리밍하며, 완료 후 메시지와 실행 로그를 원자적으로 기록합니다.
 */
@Injectable()
export class BotTurnOrchestrator {
  private static readonly MAX_REPLY_CHAIN_DEPTH = 8;
  private static readonly COMPACT_THRESHOLD_GROUP = 12;
  private static readonly COMPACT_THRESHOLD_DM = 10;
  private static readonly RECENT_CONTEXT_LIMIT = 20;

  private readonly logger = new Logger(BotTurnOrchestrator.name);
  private readonly compactingRoomIds = new Set<string>();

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
    @Optional() @Inject(MESSAGING_QUERY) private readonly query?: MessagingQuery,
    @Optional() @Inject(IDENTITY_FACADE_TOKEN) private readonly identity?: IdentityFacade,
    @Optional()
    @Inject(ProactiveBotDmDispatcher)
    private readonly proactiveDm?: ProactiveBotDmDispatcher,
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
        limit: BotTurnOrchestrator.RECENT_CONTEXT_LIMIT,
      }),
    );

    const { mergedMessages, hasReplyChain } = await this.mergeReplyChainContext(
      room,
      recentMessages,
      params.triggerMessageId,
    );

    const userIdsToResolve = [
      ...new Set(
        mergedMessages
          .map((m) => m.senderUserId)
          .filter((id): id is string => typeof id === "string"),
      ),
    ];
    const botIdsToResolve = [
      ...new Set([
        bot.id,
        ...mergedMessages
          .map((m) => m.senderBotId)
          .filter((id): id is string => typeof id === "string"),
      ]),
    ];
    const { users, bots } = await this.presenter.resolveActors({
      userIds: userIdsToResolve,
      botIds: botIdsToResolve,
    });

    const llmMessages: Array<{ role: "user" | "assistant"; content: string }> = [];
    for (const msg of mergedMessages) {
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
    const channelTools = this.buildChannelTools({
      room,
      actor: params.actor,
      botId: bot.id,
      botName: bot.name,
      memberUserIds,
      onApprovalCreated: (approval) => {
        createdApprovals.push(approval);
      },
      runId: run.id,
    });
    const handoffTools = this.buildHandoffTools({
      bot,
      actor: params.actor,
      runId: run.id,
    });

    const isSystemHelper = SystemAgentsPolicy.isSystemHelper(bot);
    const roomContextLines = [
      room.kind === "group"
        ? `현재 대화방은 팀 그룹 채팅방("${room.name}")입니다. 여러 팀원이 함께 보고 있으므로 간결하고 구조적으로 답변하세요.`
        : `현재 대화방은 ${params.actor.displayName}님과의 1:1 상시 대화방입니다.`,
      ...(hasReplyChain
        ? ["사용자가 이전 메시지에 답장(Reply)하며 호출했습니다. 답장 대상 대화 흐름을 최우선 맥락으로 참고하세요."]
        : []),
      ...(params.commandDirective ? [`실행 명령 지시: ${params.commandDirective}`] : []),
      ...(isSystemHelper
        ? [
            "대화 말미에 사용자가 플러그인 제작 또는 로컬 에이전트(Antigravity · Claude Code · Codex) 연결에 관심이 있는지 가볍게 물어보고, 사용자가 동의했을 때만 handoff_to_builder_agent 도구를 호출하세요.",
            "handoff_to_builder_agent 도구 결과로 받은 이동 링크(/messages/<roomId>)는 답변에 반드시 그대로 안내하세요.",
          ]
        : []),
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
        extraTools: [...scheduleTools, ...channelTools, ...handoffTools],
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
          this.notifyApprovalRequested({
            room,
            botName: bot.name,
            memberUserIds,
            approval,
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

      const roomLinkId = room.publicId ?? room.id;
      if (params.notifyOnComplete && params.triggerType === "schedule") {
        await Promise.resolve(
          this.notifications.send({
            userIds: memberUserIds,
            appSlug: null,
            title: `[${bot.name}] ${params.scheduleTitle ?? "예약 작업 완료"}`,
            body: savedMessage.previewText(0),
            deepLinkPath: `/messages/${roomLinkId}`,
            roomId: room.id,
            roomPublicId: room.publicId,
            tag: `cowork:msg:${savedMessage.id}`,
          }),
        ).catch((err: unknown) => {
          this.logger.warn(
            `예약 완료 알림 발송 실패: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
      } else if (
        room.kind === "bot_dm" &&
        typeof this.notifications.dispatchChatPush === "function"
      ) {
        const recipients = await this.resolveBotDmPushRecipients(room.id, memberUserIds);
        if (recipients.length > 0) {
          void Promise.resolve(
            this.notifications.dispatchChatPush({
              recipients,
              roomKind: "bot_dm",
              bodyText: savedMessage.bodyText,
              title: bot.name,
              body: savedMessage.previewText(0),
              deepLinkPath: `/messages/${roomLinkId}`,
              roomId: room.id,
              roomPublicId: room.publicId,
              tag: `cowork:msg:${savedMessage.id}`,
            }),
          ).catch((err: unknown) => {
            this.logger.warn(
              `봇 DM 웹 푸시 발송 실패: ${err instanceof Error ? err.message : String(err)}`,
            );
          });
        }
      }

      const oldestWindowSeq = recentMessages[0]?.seq ?? savedMessage.seq;
      this.scheduleCompactionIfNeeded(room, bot.id, oldestWindowSeq);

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

  private async mergeReplyChainContext(
    room: ChatRoom,
    recentMessages: ReadonlyArray<ChatMessage>,
    triggerMessageId: string | null,
  ): Promise<{ mergedMessages: ChatMessage[]; hasReplyChain: boolean }> {
    if (!triggerMessageId) {
      return { mergedMessages: [...recentMessages], hasReplyChain: false };
    }
    const byId = new Map<string, ChatMessage>(recentMessages.map((m) => [m.id, m]));
    let current = byId.get(triggerMessageId) ?? null;
    if (!current) {
      current = await this.tx.inReadTx(() => this.messageRepo.findMessageById(triggerMessageId));
      if (current && current.roomId === room.id && current.seq > room.contextResetSeq) {
        byId.set(current.id, current);
      } else {
        return { mergedMessages: [...recentMessages], hasReplyChain: false };
      }
    }

    const hasReplyChain = Boolean(current.replyToMessageId);
    let nextReplyId = current.replyToMessageId;
    for (let depth = 0; depth < BotTurnOrchestrator.MAX_REPLY_CHAIN_DEPTH && nextReplyId; depth++) {
      if (byId.has(nextReplyId)) {
        nextReplyId = byId.get(nextReplyId)?.replyToMessageId ?? null;
        continue;
      }
      const targetId = nextReplyId;
      const ancestor = await this.tx.inReadTx(() => this.messageRepo.findMessageById(targetId));
      if (!ancestor || ancestor.roomId !== room.id || ancestor.seq <= room.contextResetSeq) {
        break;
      }
      byId.set(ancestor.id, ancestor);
      nextReplyId = ancestor.replyToMessageId;
    }

    const merged = Array.from(byId.values()).sort((a, b) => a.seq - b.seq);
    return { mergedMessages: merged, hasReplyChain };
  }

  private scheduleCompactionIfNeeded(room: ChatRoom, botId: string, oldestWindowSeq: number): void {
    if (
      typeof this.messageRepo.listMessagesBySeqRange !== "function" ||
      typeof this.assistant.summarizeConversation !== "function"
    ) {
      return;
    }
    if (this.compactingRoomIds.has(room.id)) return;
    const fromSeq = Math.max(room.contextResetSeq, room.summarizedUntilSeq);
    const toSeq = oldestWindowSeq - 1;
    const threshold =
      room.kind === "group"
        ? BotTurnOrchestrator.COMPACT_THRESHOLD_GROUP
        : BotTurnOrchestrator.COMPACT_THRESHOLD_DM;
    if (toSeq - fromSeq + 1 < threshold) return;

    this.compactingRoomIds.add(room.id);
    void this.compactRoomSummaryInBackground(room.id, botId, room.contextResetSeq, fromSeq, toSeq)
      .catch((err: unknown) => {
        this.logger.warn(
          `대화방 롤링 요약 압축 실패 (room=${room.id}): ${err instanceof Error ? err.message : String(err)}`,
        );
      })
      .finally(() => {
        this.compactingRoomIds.delete(room.id);
      });
  }

  private async compactRoomSummaryInBackground(
    roomId: string,
    botId: string,
    expectedResetSeq: number,
    fromSeq: number,
    toSeq: number,
  ): Promise<void> {
    if (!this.messageRepo.listMessagesBySeqRange) return;
    const [room, olderMessages] = await this.tx.inReadTx(async () => {
      const r = await this.roomRepo.findById(roomId);
      const msgs = await this.messageRepo.listMessagesBySeqRange!({
        roomId,
        afterSeq: fromSeq,
        upToSeq: toSeq,
        limit: 40,
      });
      return [r, msgs] as const;
    });
    if (!room || room.contextResetSeq !== expectedResetSeq || olderMessages.length === 0) return;

    const userIds = [
      ...new Set(
        olderMessages
          .map((m) => m.senderUserId)
          .filter((id): id is string => typeof id === "string"),
      ),
    ];
    const botIds = [
      ...new Set(
        olderMessages
          .map((m) => m.senderBotId)
          .filter((id): id is string => typeof id === "string"),
      ),
    ];
    const { users, bots } = await this.presenter.resolveActors({ userIds, botIds });

    const payload = olderMessages
      .filter((m) => m.messageKind !== "system" && m.messageKind !== "context_reset" && m.bodyText.trim())
      .map((m) => ({
        speaker:
          m.senderType === "bot"
            ? (m.senderBotId ? bots.get(m.senderBotId)?.name : null) ?? "에이전트"
            : (m.senderUserId ? users.get(m.senderUserId)?.displayName : null) ?? "팀원",
        content: m.bodyText,
      }));
    if (payload.length === 0) return;

    const nextSummary = await this.assistant.summarizeConversation({
      botId,
      existingSummary: room.rollingSummary,
      messages: payload,
      maxChars: 1200,
    });
    const lastCompactedSeq = olderMessages[olderMessages.length - 1]!.seq;
    await this.tx.inWriteTx(async () => {
      const latest = await this.roomRepo.findById(roomId);
      if (!latest || latest.contextResetSeq !== expectedResetSeq) return;
      if (latest.summarizedUntilSeq >= lastCompactedSeq) return;
      latest.applySummary(nextSummary, lastCompactedSeq, this.clock.now());
      await this.roomRepo.saveRoom(latest);
    });
  }

  private buildChannelTools(params: {
    room: ChatRoom;
    actor: UserSummary;
    botId: string;
    botName: string;
    memberUserIds: ReadonlyArray<string>;
    runId: string;
    onApprovalCreated: (approval: ChatApproval) => void;
  }): BotExtraTool[] {
    const createRoomApproval = async (proposal: {
      toolName: string;
      title: string;
      summary: string;
      toolArgs: Record<string, unknown>;
    }): Promise<string> => {
      const approval = ChatApproval.createPending({
        id: crypto.randomUUID(),
        roomId: params.room.id,
        botId: params.botId,
        requestedByUserId: params.actor.id,
        toolName: proposal.toolName,
        title: proposal.title,
        summary: proposal.summary,
        toolArgs: proposal.toolArgs,
        now: this.clock.now(),
      });
      await this.tx.inWriteTx(() => this.approvalRepo.save(approval));
      params.onApprovalCreated(approval);
      this.broker.publishToUsers(params.memberUserIds, {
        type: "bot.approval",
        roomId: params.room.id,
        runId: params.runId,
        approval: this.presenter.toApprovalView(approval),
      });
      this.notifyApprovalRequested({
        room: params.room,
        botName: params.botName,
        memberUserIds: params.memberUserIds,
        approval,
      });
      return approval.id;
    };

    const tools: BotExtraTool[] = [
      {
        name: "channel_list",
        description: "현재 사용자가 참여 중인 활성 채널 및 그룹 대화방 목록을 조회합니다.",
        inputJsonSchema: { type: "object", properties: {} },
        execute: async () => {
          if (!this.query) return [];
          const records = await this.tx.inReadTx(() => this.query!.listRoomsForUser(params.actor.id));
          return records
            .filter((r) => r.room.kind === "group")
            .map((r) => ({
              id: r.room.id,
              name: r.room.name,
              description: r.room.description,
              roomType: r.room.roomType,
              memberCount: r.activeMembers.length,
              isDefaultChannel: r.room.isDefaultChannel(),
            }));
        },
      },
      {
        name: "channel_create",
        description:
          "새 공개 또는 비공개 채널 생성을 요청합니다. 즉시 생성되지 않고 승인 카드가 생성됩니다.",
        inputJsonSchema: {
          type: "object",
          properties: {
            name: { type: "string", description: "새 채널 이름" },
            description: { type: "string", description: "채널 설명 (선택)" },
            roomType: { type: "string", enum: ["channel_public", "channel_private", "group"] },
            inviteBotIds: {
              type: "array",
              items: { type: "string" },
              description: "함께 초대할 조직 에이전트 ID 목록 (선택)",
            },
            inviteUserIds: {
              type: "array",
              items: { type: "string" },
              description: "함께 초대할 멤버 ID 목록 (선택)",
            },
          },
          required: ["name"],
        },
        execute: async (args) => {
          const name = String(args.name ?? "").trim();
          const description = typeof args.description === "string" ? args.description.trim() : "";
          const roomType =
            args.roomType === "channel_private" || args.roomType === "group"
              ? args.roomType
              : "channel_public";
          const inviteBotIds = Array.isArray(args.inviteBotIds)
            ? args.inviteBotIds.map((x) => String(x)).filter(Boolean)
            : [];
          const inviteUserIds = Array.isArray(args.inviteUserIds)
            ? args.inviteUserIds.map((x) => String(x)).filter(Boolean)
            : [];
          const approvalId = await createRoomApproval({
            toolName: "channel_create",
            title: `채널 생성 요청: #${name}`,
            summary: description || `${roomType === "channel_private" ? "비공개" : "공개"} 채널 '#${name}'을(를) 만듭니다.`,
            toolArgs: { name, description, roomType, inviteBotIds, inviteUserIds },
          });
          return {
            __coworkApprovalRequired: true,
            approvalId,
            message: `새 채널 '#${name}' 생성 승인 카드를 만들었어요. 승인하면 바로 만들어집니다.`,
          };
        },
      },
      {
        name: "channel_invite_members",
        description:
          "채널(생략 시 현재 대화방)에 팀원이나 조직 에이전트 초대를 요청합니다. 승인 카드가 생성됩니다.",
        inputJsonSchema: {
          type: "object",
          properties: {
            roomId: { type: "string", description: "대상 채널 ID (생략 시 현재 대화방)" },
            userIds: { type: "array", items: { type: "string" } },
            botIds: { type: "array", items: { type: "string" } },
          },
        },
        execute: async (args) => {
          const targetRoomId =
            typeof args.roomId === "string" && args.roomId.trim()
              ? args.roomId.trim()
              : params.room.id;
          const userIds = Array.isArray(args.userIds)
            ? args.userIds.map((x) => String(x)).filter(Boolean)
            : [];
          const botIds = Array.isArray(args.botIds)
            ? args.botIds.map((x) => String(x)).filter(Boolean)
            : [];
          const approvalId = await createRoomApproval({
            toolName: "channel_invite_members",
            title: "채널 멤버·에이전트 초대 요청",
            summary: `멤버 ${userIds.length}명 · 에이전트 ${botIds.length}명을 초대합니다.`,
            toolArgs: { roomId: targetRoomId, userIds, botIds },
          });
          return {
            __coworkApprovalRequired: true,
            approvalId,
            message: "초대 승인 카드를 만들었어요. 승인하면 바로 참여합니다.",
          };
        },
      },
    ];

    if (params.room.kind === "group" && (params.actor.role === "owner" || params.actor.role === "admin")) {
      tools.push({
        name: "channel_update_info",
        description:
          "그룹 채널의 이름이나 설명 변경을 요청합니다. 승인 카드가 생성되며 승인 후 반영됩니다.",
        inputJsonSchema: {
          type: "object",
          properties: {
            roomId: { type: "string", description: "대상 채널 ID (생략 시 현재 대화방)" },
            name: { type: "string", description: "새 채널 이름" },
            description: { type: "string", description: "새 채널 설명" },
          },
        },
        execute: async (args) => {
          const targetRoomId =
            typeof args.roomId === "string" && args.roomId.trim()
              ? args.roomId.trim()
              : params.room.id;
          const name = typeof args.name === "string" ? args.name.trim() : undefined;
          const description = typeof args.description === "string" ? args.description.trim() : undefined;
          const approvalId = await createRoomApproval({
            toolName: "channel_update_info",
            title: "채널 정보 변경 요청",
            summary: [name ? `이름 → "${name}"` : "", description !== undefined ? `설명 변경` : ""]
              .filter(Boolean)
              .join(" · ") || "채널 정보를 변경합니다.",
            toolArgs: { roomId: targetRoomId, name, description },
          });
          return {
            __coworkApprovalRequired: true,
            approvalId,
            message: "채널 정보 변경 승인 카드를 만들었어요. 승인하면 바로 반영됩니다.",
          };
        },
      });
    }

    // identity 주입이 없으면 기존과 동일하게 동작하도록 유지합니다.
    void this.identity;
    return tools;
  }

  private buildHandoffTools(params: {
    bot: BotSummary;
    actor: UserSummary;
    runId: string;
  }): BotExtraTool[] {
    if (!SystemAgentsPolicy.isSystemHelper(params.bot) || !this.proactiveDm) {
      return [];
    }

    return [
      {
        name: "handoff_to_builder_agent",
        description:
          "사용자가 플러그인 제작이나 로컬 에이전트(Antigravity · Claude Code · Codex) 연결에 동의했을 때만 호출합니다. (사용자, 빌더 도우미) DM 방을 열어 빌더 도우미가 먼저 첫 인사와 0단계 온보딩 안내를 보내고, 이동 링크(/messages/<roomId>)를 반환합니다.",
        inputJsonSchema: {
          type: "object",
          properties: {
            contextSummary: {
              type: "string",
              description: "사용자가 원하는 플러그인 제작·로컬 에이전트 연결 맥락 요약 (1~3문장)",
            },
            preferredTool: {
              type: "string",
              description: "선택: Antigravity, Claude Code, Codex 등 사용자가 언급한 도구",
            },
          },
          required: ["contextSummary"],
        },
        execute: async (args) => {
          const contextSummary = String(args.contextSummary ?? "").trim();
          const preferredTool =
            typeof args.preferredTool === "string" && args.preferredTool.trim()
              ? args.preferredTool.trim()
              : null;

          const ensured = await this.assistant.ensureSystemAgents(params.actor.id);
          if (!ensured) {
            return {
              handedOff: false,
              reason: "빌더 도우미를 아직 준비할 수 없습니다. 잠시 후 다시 시도해 주세요.",
            };
          }

          const builderBot = ensured.builderHelper;
          const roomId = await this.proactiveDm!.ensureBotDmRoom({
            userId: params.actor.id,
            bot: builderBot,
          });
          const bodyText = OnboardingMessagePolicy.buildBuilderHandoffGreeting({
            displayName: params.actor.displayName,
            contextSummary,
            preferredTool,
            publicUrl: getEnv().COWORK_PUBLIC_URL,
          });
          await this.proactiveDm!.postProactiveMessageOnce({
            roomId,
            botId: builderBot.id,
            userId: params.actor.id,
            bodyText,
            clientMsgId: OnboardingMessagePolicy.handoffClientMsgId(params.runId),
          });

          const dmLink = `/messages/${roomId}`;
          return {
            handedOff: true,
            builderBotId: builderBot.id,
            builderBotName: builderBot.name,
            roomId,
            dmLink,
            message: `${builderBot.name}가 DM(${dmLink})에 첫 인사와 0단계 온보딩 안내를 먼저 보냈습니다. 사용자 응답에 이동 링크(${dmLink})를 반드시 포함하세요.`,
          };
        },
      },
    ];
  }

  private notifyApprovalRequested(params: {
    room: ChatRoom;
    botName: string;
    memberUserIds: ReadonlyArray<string>;
    approval: ChatApproval;
  }): void {
    if (params.memberUserIds.length === 0 || typeof this.notifications.send !== "function") {
      return;
    }
    const roomLinkId = params.room.publicId ?? params.room.id;
    void Promise.resolve(
      this.notifications.send({
        userIds: params.memberUserIds,
        appSlug: null,
        title: `[${params.botName}] 승인 요청: ${params.approval.title}`,
        body: params.approval.summary,
        deepLinkPath: `/messages/${roomLinkId}`,
        priority: "approval",
        roomId: params.room.id,
        roomPublicId: params.room.publicId,
        tag: `cowork:approval:${params.approval.id}`,
      }),
    ).catch((err: unknown) => {
      this.logger.warn(
        `승인 요청 알림 발송 실패: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  private async resolveBotDmPushRecipients(
    roomId: string,
    memberUserIds: ReadonlyArray<string>,
  ): Promise<Array<{ userId: string; notifyMode: "all" | "mentions" | "mute" }>> {
    if (typeof this.roomRepo.listActiveMembers === "function") {
      try {
        const members = await this.tx.inReadTx(() => this.roomRepo.listActiveMembers(roomId));
        return members
          .filter((m) => m.memberType === "user" && m.userId && !m.muted && m.notifyMode !== "mute")
          .map((m) => ({
            userId: m.userId!,
            notifyMode: m.notifyMode,
          }));
      } catch (err: unknown) {
        this.logger.warn(
          `봇 DM 푸시 수신자 조회 실패: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    return memberUserIds.map((userId) => ({ userId, notifyMode: "mentions" as const }));
  }
}
