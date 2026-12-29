import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { ASSISTANT_FACADE_TOKEN, type AssistantFacade } from "../../../assistant";
import type { AuthPrincipal } from "../../../identity";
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
import { MessagingErrorCode } from "../messaging.error-code";
import type { CreateBotScheduleRequest, UpdateBotScheduleRequest } from "../messaging.requests";
import type { BotScheduleView, ChatMessageView } from "../messaging.views";
import { BotTurnOrchestrator } from "../runtime/bot-turn.orchestrator";
import { MessagingPresenter } from "../runtime/messaging-presenter";

@Injectable()
export class SchedulesService {
  constructor(
    @Inject(BOT_SCHEDULE_REPOSITORY) private readonly scheduleRepo: BotScheduleRepository,
    @Inject(CHAT_ROOM_REPOSITORY) private readonly roomRepo: ChatRoomRepository,
    @Inject(ASSISTANT_FACADE_TOKEN) private readonly assistant: AssistantFacade,
    @Inject(BotTurnOrchestrator) private readonly botOrchestrator: BotTurnOrchestrator,
    @Inject(REALTIME_BROKER_PORT) private readonly broker: RealtimeBrokerPort,
    @Inject(MessagingPresenter) private readonly presenter: MessagingPresenter,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  async listSchedules(principal: AuthPrincipal, roomId: string): Promise<BotScheduleView[]> {
    const resolvedRoomId = await this.assertRoomMember(roomId, principal.userId);
    const schedules = await this.tx.inReadTx(() => this.scheduleRepo.listByRoom(resolvedRoomId));
    const bots = await this.assistant.findBotsByIds(schedules.map((s) => s.botId));
    return schedules.map((s) =>
      this.presenter.toScheduleView(s, bots.get(s.botId)?.name ?? "Cowork 봇"),
    );
  }

  async createSchedule(
    principal: AuthPrincipal,
    roomId: string,
    body: CreateBotScheduleRequest,
  ): Promise<BotScheduleView> {
    const { room, activeMembers } = await this.tx.inReadTx(async () => {
      const foundRoom = await this.roomRepo.findById(roomId);
      const membership = foundRoom
        ? await this.roomRepo.findActiveUserMember(foundRoom.id, principal.userId)
        : null;
      if (!foundRoom || !membership) {
        throw new BusinessException(MessagingErrorCode.ROOM_NOT_FOUND);
      }
      const members = await this.roomRepo.listActiveMembers(foundRoom.id);
      return { room: foundRoom, activeMembers: members };
    });

    const resolvedRoomId = room.id;
    const roomBotIds = activeMembers
      .filter((m) => m.memberType === "bot" && m.botId)
      .map((m) => m.botId!);
    const chosenBotId = body.botId ?? room.primaryBotId ?? roomBotIds[0];
    if (!chosenBotId || !roomBotIds.includes(chosenBotId)) {
      throw new BusinessException(
        MessagingErrorCode.TARGET_BOT_NOT_FOUND,
        "이 대화방에 참여 중인 봇을 먼저 초대하거나 선택해 주세요.",
      );
    }

    const bot = await this.assistant.findReadableBot(chosenBotId, principal.userId);
    if (!bot) {
      throw new BusinessException(MessagingErrorCode.TARGET_BOT_NOT_FOUND);
    }

    const schedule = BotSchedule.create({
      id: crypto.randomUUID(),
      roomId: resolvedRoomId,
      botId: bot.id,
      ownerUserId: principal.userId,
      title: body.title,
      prompt: body.prompt,
      scheduleKind: body.scheduleKind,
      cronExpr: body.cronExpr ?? null,
      runAt: body.runAt ? new Date(body.runAt) : null,
      timezone: body.timezone,
      enabled: body.enabled,
      notifyOnComplete: body.notifyOnComplete,
      now: this.clock.now(),
    });

    await this.tx.inWriteTx(() => this.scheduleRepo.save(schedule));
    const view = this.presenter.toScheduleView(schedule, bot.name);
    const memberUserIds = activeMembers
      .filter((m) => m.memberType === "user" && m.userId)
      .map((m) => m.userId!);
    this.broker.publishToUsers(memberUserIds, {
      type: "schedule.updated",
      roomId: resolvedRoomId,
      schedule: view,
    });
    return view;
  }

  async updateSchedule(
    principal: AuthPrincipal,
    roomId: string,
    scheduleId: string,
    body: UpdateBotScheduleRequest,
  ): Promise<BotScheduleView> {
    const resolvedRoomId = await this.assertRoomMember(roomId, principal.userId);
    const schedule = await this.tx.inReadTx(() => this.scheduleRepo.findById(scheduleId));
    if (!schedule || schedule.roomId !== resolvedRoomId) {
      throw new BusinessException(MessagingErrorCode.SCHEDULE_NOT_FOUND);
    }
    if (
      schedule.ownerUserId !== principal.userId &&
      principal.role !== "owner" &&
      principal.role !== "admin"
    ) {
      throw new BusinessException(MessagingErrorCode.ROOM_FORBIDDEN);
    }

    schedule.update({
      title: body.title,
      prompt: body.prompt,
      cronExpr: body.cronExpr,
      runAt: body.runAt !== undefined ? (body.runAt ? new Date(body.runAt) : null) : undefined,
      timezone: body.timezone,
      enabled: body.enabled,
      notifyOnComplete: body.notifyOnComplete,
      now: this.clock.now(),
    });

    const memberUserIds = await this.tx.inWriteTx(async () => {
      await this.scheduleRepo.save(schedule);
      return this.roomRepo.listActiveUserIdsInRoom(resolvedRoomId);
    });

    const bots = await this.assistant.findBotsByIds([schedule.botId]);
    const view = this.presenter.toScheduleView(schedule, bots.get(schedule.botId)?.name ?? "Cowork 봇");
    this.broker.publishToUsers(memberUserIds, {
      type: "schedule.updated",
      roomId: resolvedRoomId,
      schedule: view,
    });
    return view;
  }

  async deleteSchedule(
    principal: AuthPrincipal,
    roomId: string,
    scheduleId: string,
  ): Promise<void> {
    const resolvedRoomId = await this.assertRoomMember(roomId, principal.userId);
    const schedule = await this.tx.inReadTx(() => this.scheduleRepo.findById(scheduleId));
    if (!schedule || schedule.roomId !== resolvedRoomId) {
      throw new BusinessException(MessagingErrorCode.SCHEDULE_NOT_FOUND);
    }
    if (
      schedule.ownerUserId !== principal.userId &&
      principal.role !== "owner" &&
      principal.role !== "admin"
    ) {
      throw new BusinessException(MessagingErrorCode.ROOM_FORBIDDEN);
    }

    schedule.softDelete(this.clock.now());
    const memberUserIds = await this.tx.inWriteTx(async () => {
      await this.scheduleRepo.save(schedule);
      return this.roomRepo.listActiveUserIdsInRoom(resolvedRoomId);
    });

    this.broker.publishToUsers(memberUserIds, {
      type: "schedule.deleted",
      roomId: resolvedRoomId,
      scheduleId: schedule.id,
    });
  }

  async runNow(
    principal: AuthPrincipal,
    roomId: string,
    scheduleId: string,
  ): Promise<{ schedule: BotScheduleView; message: ChatMessageView | null }> {
    const resolvedRoomId = await this.assertRoomMember(roomId, principal.userId);
    const schedule = await this.tx.inReadTx(() => this.scheduleRepo.findById(scheduleId));
    if (!schedule || schedule.roomId !== resolvedRoomId) {
      throw new BusinessException(MessagingErrorCode.SCHEDULE_NOT_FOUND);
    }

    const message = await this.botOrchestrator.executeScheduledRun(schedule, {
      id: principal.userId,
      email: principal.email,
      displayName: principal.displayName,
      role: principal.role,
    });

    schedule.recordManualRunResult({ status: "ok", now: this.clock.now() });
    const memberUserIds = await this.tx.inWriteTx(async () => {
      await this.scheduleRepo.save(schedule);
      return this.roomRepo.listActiveUserIdsInRoom(resolvedRoomId);
    });

    const bots = await this.assistant.findBotsByIds([schedule.botId]);
    const view = this.presenter.toScheduleView(schedule, bots.get(schedule.botId)?.name ?? "Cowork 봇");
    this.broker.publishToUsers(memberUserIds, {
      type: "schedule.updated",
      roomId: resolvedRoomId,
      schedule: view,
    });
    return { schedule: view, message };
  }

  private async assertRoomMember(roomId: string, userId: string): Promise<string> {
    const resolvedRoomId = await this.tx.inReadTx(async () => {
      const room = await this.roomRepo.findById(roomId);
      if (!room) return null;
      const membership = await this.roomRepo.findActiveUserMember(room.id, userId);
      return membership ? room.id : null;
    });
    if (!resolvedRoomId) {
      throw new BusinessException(MessagingErrorCode.ROOM_NOT_FOUND);
    }
    return resolvedRoomId;
  }
}
