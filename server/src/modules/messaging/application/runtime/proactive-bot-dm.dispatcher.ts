import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { withPublicIdRetry } from "../../../../shared/domain/public-id";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { SystemAgentsPolicy, type BotSummary } from "../../../assistant";
import { ChatMessage } from "../../domain/message/chat-message";
import {
  CHAT_MESSAGE_REPOSITORY,
  type ChatMessageRepository,
} from "../../domain/message/chat-message.repository";
import {
  REALTIME_BROKER_PORT,
  type RealtimeBrokerPort,
} from "../../domain/ports/realtime-broker.port";
import { ChatRoom } from "../../domain/room/chat-room";
import { ChatRoomMember } from "../../domain/room/chat-room-member";
import {
  CHAT_ROOM_REPOSITORY,
  type ChatRoomRepository,
} from "../../domain/room/chat-room.repository";
import { MessagingPresenter } from "./messaging-presenter";

/**
 * 기본 에이전트 DM 방 생성/재사용과 선제(proactive) 메시지의 1회 멱등 게시를 담당합니다.
 * 온보딩 DM · 빌더 도우미 핸드오프 · 주간 점검 보고가 동일 경로를 공유해 중복 생성을 차단합니다.
 */
@Injectable()
export class ProactiveBotDmDispatcher {
  constructor(
    @Inject(CHAT_ROOM_REPOSITORY) private readonly roomRepo: ChatRoomRepository,
    @Inject(CHAT_MESSAGE_REPOSITORY) private readonly messageRepo: ChatMessageRepository,
    @Inject(REALTIME_BROKER_PORT) private readonly broker: RealtimeBrokerPort,
    @Inject(MessagingPresenter) private readonly presenter: MessagingPresenter,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  async ensureBotDmRoom(params: { userId: string; bot: BotSummary }): Promise<string> {
    const directKey = ChatRoom.botDmDirectKey(params.userId, params.bot.id);
    const now = this.clock.now();
    const shouldPin = SystemAgentsPolicy.isSystemHelper(params.bot);

    try {
      return await withPublicIdRetry((publicId) =>
        this.tx.inWriteTx(async () => {
          const existing = await this.roomRepo.findByDirectKey(directKey);
          if (existing) {
            const userMember = await this.roomRepo.findActiveUserMember(existing.id, params.userId);
            if (!userMember) {
              await this.roomRepo.saveMember(
                ChatRoomMember.createUser({
                  id: crypto.randomUUID(),
                  roomId: existing.id,
                  userId: params.userId,
                  role: "owner",
                  pinned: shouldPin,
                  now,
                }),
              );
            } else if (userMember.hidden) {
              userMember.updatePreferences({ hidden: false });
              await this.roomRepo.saveMember(userMember);
            }
            const botMember = await this.roomRepo.findActiveBotMember(existing.id, params.bot.id);
            if (!botMember) {
              await this.roomRepo.saveMember(
                ChatRoomMember.createBot({
                  id: crypto.randomUUID(),
                  roomId: existing.id,
                  botId: params.bot.id,
                  now,
                }),
              );
            }
            return existing.id;
          }

          const room = ChatRoom.createBotDm({
            id: crypto.randomUUID(),
            publicId,
            userId: params.userId,
            botId: params.bot.id,
            botName: params.bot.name,
            now,
          });
          await this.roomRepo.saveRoom(room);
          await this.roomRepo.saveMember(
            ChatRoomMember.createUser({
              id: crypto.randomUUID(),
              roomId: room.id,
              userId: params.userId,
              role: "owner",
              pinned: shouldPin,
              now,
            }),
          );
          await this.roomRepo.saveMember(
            ChatRoomMember.createBot({
              id: crypto.randomUUID(),
              roomId: room.id,
              botId: params.bot.id,
              now,
            }),
          );
          return room.id;
        }),
      );
    } catch (err) {
      // 동시 생성으로 unique(direct_key) 충돌이 발생하면 기존 방을 재조회해 멱등하게 반환합니다.
      const raced = await this.tx.inReadTx(() => this.roomRepo.findByDirectKey(directKey));
      if (raced) {
        return raced.id;
      }
      throw err;
    }
  }

  async postProactiveMessageOnce(params: {
    roomId: string;
    botId: string;
    userId: string;
    bodyText: string;
    clientMsgId: string;
  }): Promise<{ posted: boolean; roomId: string; messageId: string }> {
    const existingBefore = await this.tx.inReadTx(() =>
      this.messageRepo.findMessageByClientId(params.roomId, params.clientMsgId),
    );
    if (existingBefore) {
      return { posted: false, roomId: params.roomId, messageId: existingBefore.id };
    }

    const now = this.clock.now();
    let savedMessage: ChatMessage;
    try {
      const outcome = await this.tx.inWriteTx(async () => {
        const duplicate = await this.messageRepo.findMessageByClientId(
          params.roomId,
          params.clientMsgId,
        );
        if (duplicate) {
          return { posted: false as const, message: duplicate };
        }
        const seq = await this.roomRepo.allocateNextSeq(params.roomId);
        const created = ChatMessage.create({
          id: crypto.randomUUID(),
          roomId: params.roomId,
          seq,
          clientMsgId: params.clientMsgId,
          senderType: "bot",
          senderBotId: params.botId,
          messageKind: "proactive",
          bodyText: params.bodyText,
          now,
        });
        await this.messageRepo.saveMessage(created);
        const latestRoom = await this.roomRepo.findById(params.roomId);
        if (latestRoom) {
          latestRoom.recordMessage(seq, created.previewText(0), now);
          await this.roomRepo.saveRoom(latestRoom);
        }
        return { posted: true as const, message: created };
      });
      if (!outcome.posted) {
        return { posted: false, roomId: params.roomId, messageId: outcome.message.id };
      }
      savedMessage = outcome.message;
    } catch (err) {
      // 동시 로그인·재시도로 unique(room_id, client_msg_id) 충돌 시 기존 메시지를 반환합니다.
      const raced = await this.tx.inReadTx(() =>
        this.messageRepo.findMessageByClientId(params.roomId, params.clientMsgId),
      );
      if (raced) {
        return { posted: false, roomId: params.roomId, messageId: raced.id };
      }
      throw err;
    }

    const { users, bots } = await this.presenter.resolveActors({
      userIds: [params.userId],
      botIds: [params.botId],
    });
    const [view] = this.presenter.toMessageViews({
      messages: [savedMessage],
      viewerUserId: params.userId,
      users,
      bots,
      attachmentsByMessageId: new Map(),
      reactionsByMessageId: new Map(),
      approvalsByMessageId: new Map(),
      replyTargetsById: new Map(),
    });
    this.broker.publishToUser(params.userId, { type: "room.updated", roomId: params.roomId });
    if (view) {
      this.broker.publishToUser(params.userId, {
        type: "message.created",
        roomId: params.roomId,
        message: view,
      });
    }

    return { posted: true, roomId: params.roomId, messageId: savedMessage.id };
  }
}
