import crypto from "node:crypto";
import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { emitUserRoomAcknowledged } from "../../../../shared/security/presence-tracker";
import type { AuthPrincipal } from "../../../identity";
import {
  NOTIFICATIONS_FACADE_TOKEN,
  type NotificationsFacade,
} from "../../../notifications";
import {
  STORAGE_FACADE_TOKEN,
  type ImageVariantDigest,
  type StorageFacade,
} from "../../../storage";
import type { ChatApproval } from "../../domain/approval/chat-approval";
import {
  CHAT_APPROVAL_REPOSITORY,
  type ChatApprovalRepository,
} from "../../domain/approval/chat-approval.repository";
import { ChatAttachment } from "../../domain/message/chat-attachment";
import { ChatMessage } from "../../domain/message/chat-message";
import {
  CHAT_MESSAGE_REPOSITORY,
  type ChatMessageRepository,
} from "../../domain/message/chat-message.repository";
import { RoomCommandPolicy } from "../../domain/message/room-command.policy";
import { WorkspaceMessagingPolicy } from "../../domain/policy/workspace-messaging-policy";
import {
  WORKSPACE_MESSAGING_POLICY_REPOSITORY,
  type WorkspaceMessagingPolicyRepository,
} from "../../domain/policy/workspace-messaging-policy.repository";
import {
  REALTIME_BROKER_PORT,
  type RealtimeBrokerPort,
} from "../../domain/ports/realtime-broker.port";
import {
  CHAT_ROOM_REPOSITORY,
  type ChatRoomRepository,
} from "../../domain/room/chat-room.repository";
import { MessagingErrorCode } from "../messaging.error-code";
import { MESSAGING_QUERY, type MessagingQuery } from "../messaging.query";
import type {
  EditMessageRequest,
  ListMessagesQuery,
  SendMessageRequest,
  SyncLocalRunRequest,
  ToggleReactionRequest,
  UploadAttachmentRequest,
} from "../messaging.requests";
import type {
  ChatAttachmentView,
  ChatMessagesPageView,
  ChatMessageView,
  ChatReactionSummaryView,
  SyncLocalRunResultView,
} from "../messaging.views";
import { BotTurnOrchestrator } from "../runtime/bot-turn.orchestrator";
import { MessagingPresenter } from "../runtime/messaging-presenter";

@Injectable()
export class MessagesService {
  private readonly logger = new Logger(MessagesService.name);

  constructor(
    @Inject(CHAT_ROOM_REPOSITORY) private readonly roomRepo: ChatRoomRepository,
    @Inject(CHAT_MESSAGE_REPOSITORY) private readonly messageRepo: ChatMessageRepository,
    @Inject(CHAT_APPROVAL_REPOSITORY) private readonly approvalRepo: ChatApprovalRepository,
    @Inject(MESSAGING_QUERY) private readonly query: MessagingQuery,
    @Inject(STORAGE_FACADE_TOKEN) private readonly storage: StorageFacade,
    @Inject(REALTIME_BROKER_PORT) private readonly broker: RealtimeBrokerPort,
    @Inject(NOTIFICATIONS_FACADE_TOKEN) private readonly notifications: NotificationsFacade,
    @Inject(BotTurnOrchestrator) private readonly botOrchestrator: BotTurnOrchestrator,
    @Inject(MessagingPresenter) private readonly presenter: MessagingPresenter,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Optional()
    @Inject(WORKSPACE_MESSAGING_POLICY_REPOSITORY)
    private readonly policyRepo?: WorkspaceMessagingPolicyRepository,
  ) {}

  async listMessages(
    principal: AuthPrincipal,
    roomId: string,
    query: ListMessagesQuery,
  ): Promise<ChatMessagesPageView> {
    const resolvedRoomId = await this.assertRoomMember(roomId, principal.userId);

    const [page, roomApprovals] = await this.tx.inReadTx(() =>
      Promise.all([
        this.query.listRoomMessages({
          roomId: resolvedRoomId,
          beforeSeq: query.beforeSeq,
          afterSeq: query.afterSeq,
          q: query.q,
          limit: query.limit,
        }),
        this.approvalRepo.listByRoom(resolvedRoomId, 100),
      ]),
    );

    const approvalsByMessageId = new Map<string, ChatApproval[]>();
    for (const approval of roomApprovals) {
      if (!approval.messageId) continue;
      const list = approvalsByMessageId.get(approval.messageId) ?? [];
      list.push(approval);
      approvalsByMessageId.set(approval.messageId, list);
    }

    const userIds = new Set<string>();
    const botIds = new Set<string>();
    for (const msg of [...page.messages, ...page.replyTargetsById.values()]) {
      if (msg.senderUserId) userIds.add(msg.senderUserId);
      if (msg.senderBotId) botIds.add(msg.senderBotId);
    }
    const { users, bots } = await this.presenter.resolveActors({
      userIds: [...userIds],
      botIds: [...botIds],
      includeDeletedBots: true,
    });

    const items = this.presenter.toMessageViews({
      messages: page.messages,
      viewerUserId: principal.userId,
      users,
      bots,
      attachmentsByMessageId: page.attachmentsByMessageId,
      reactionsByMessageId: page.reactionsByMessageId,
      approvalsByMessageId,
      replyTargetsById: page.replyTargetsById,
    });

    return {
      roomId: resolvedRoomId,
      items,
      hasMoreBefore: page.hasMoreBefore,
      oldestSeq: items[0]?.seq ?? null,
      newestSeq: items[items.length - 1]?.seq ?? null,
    };
  }

  async sendMessage(
    principal: AuthPrincipal,
    roomId: string,
    body: SendMessageRequest,
  ): Promise<ChatMessageView> {
    const now = this.clock.now();

    const writeResult = await this.tx.inWriteTx(async () => {
      const room = await this.roomRepo.findById(roomId);
      const membership = room
        ? await this.roomRepo.findActiveUserMember(room.id, principal.userId)
        : null;
      if (!room || !membership) {
        throw new BusinessException(MessagingErrorCode.ROOM_NOT_FOUND);
      }
      const resolvedRoomId = room.id;

      if (body.clientMsgId) {
        const duplicate = await this.messageRepo.findMessageByClientId(
          resolvedRoomId,
          body.clientMsgId,
        );
        if (duplicate) {
          const existingAtts = await this.messageRepo.findAttachmentsByIds(
            resolvedRoomId,
            body.attachmentIds,
          );
          return {
            duplicate: true,
            room,
            message: duplicate,
            attachments: existingAtts.filter((a) => a.messageId === duplicate.id),
            replyTarget: null as ChatMessage | null,
            activeMembers: await this.roomRepo.listActiveMembers(resolvedRoomId),
          };
        }
      }

      const replyTarget = body.replyToMessageId
        ? await this.messageRepo.findMessageById(body.replyToMessageId)
        : null;
      // 다른 대화방(예: 타인의 개인 봇 방) 메시지를 답장으로 인용해 원문이 유출되는 IDOR를 차단합니다.
      if (body.replyToMessageId && (!replyTarget || replyTarget.roomId !== resolvedRoomId)) {
        throw new BusinessException(
          MessagingErrorCode.MESSAGE_NOT_FOUND,
          "답장 대상 메시지를 이 대화방에서 찾을 수 없습니다.",
        );
      }

      const attachments =
        body.attachmentIds.length > 0
          ? (await this.messageRepo.findAttachmentsByIds(resolvedRoomId, body.attachmentIds)).filter(
              (a) => a.messageId === null,
            )
          : [];

      const seq = await this.roomRepo.allocateNextSeq(resolvedRoomId);
      const message = ChatMessage.create({
        id: crypto.randomUUID(),
        roomId: resolvedRoomId,
        seq,
        clientMsgId: body.clientMsgId ?? null,
        senderType: "user",
        senderUserId: principal.userId,
        messageKind: "text",
        bodyText: body.bodyText,
        bodyDoc: body.bodyDoc ?? null,
        replyToMessageId: body.replyToMessageId ?? null,
        mentions: body.mentions,
        allowEmptyBody: attachments.length > 0,
        now,
      });

      await this.messageRepo.saveMessage(message);
      if (attachments.length > 0) {
        await this.messageRepo.bindAttachmentsToMessage(
          resolvedRoomId,
          attachments.map((a) => a.id),
          message.id,
        );
        for (const att of attachments) {
          att.attachToMessage(message.id);
        }
      }

      room.recordMessage(seq, message.previewText(attachments.length), now);
      await this.roomRepo.saveRoom(room);
      membership.markRead(seq);
      await this.roomRepo.saveMember(membership);

      const activeMembers = await this.roomRepo.listActiveMembers(resolvedRoomId);

      return {
        duplicate: false,
        room,
        message,
        attachments,
        replyTarget,
        activeMembers,
      };
    });

    const resolvedRoomId = writeResult.room.id;
    const userIds = [
      principal.userId,
      ...(writeResult.replyTarget?.senderUserId ? [writeResult.replyTarget.senderUserId] : []),
    ];
    const botIds = [
      ...writeResult.activeMembers
        .map((m) => m.botId)
        .filter((id): id is string => typeof id === "string"),
      ...(writeResult.replyTarget?.senderBotId ? [writeResult.replyTarget.senderBotId] : []),
    ];
    const { users, bots } = await this.presenter.resolveActors({ userIds, botIds });

    const attachmentsMap = new Map<string, ChatAttachment[]>();
    if (writeResult.attachments.length > 0) {
      attachmentsMap.set(writeResult.message.id, writeResult.attachments);
    }
    const replyMap = new Map<string, ChatMessage>();
    if (writeResult.replyTarget) {
      replyMap.set(writeResult.replyTarget.id, writeResult.replyTarget);
    }

    const [view] = this.presenter.toMessageViews({
      messages: [writeResult.message],
      viewerUserId: principal.userId,
      users,
      bots,
      attachmentsByMessageId: attachmentsMap,
      reactionsByMessageId: new Map(),
      approvalsByMessageId: new Map(),
      replyTargetsById: replyMap,
    });

    if (writeResult.duplicate) {
      return view!;
    }

    const activeUserMembers = writeResult.activeMembers.filter(
      (m) => m.memberType === "user" && m.userId,
    );
    const memberUserIds = activeUserMembers.map((m) => m.userId!);

    emitUserRoomAcknowledged(principal.userId, resolvedRoomId);

    this.broker.publishToUsers(memberUserIds, {
      type: "message.created",
      roomId: resolvedRoomId,
      message: view,
    });

    const actorSummary = {
      id: principal.userId,
      email: principal.email,
      displayName: principal.displayName,
      role: principal.role,
    };

    // 봇 응답 트리거 (1:1 봇 방 자동 응답 / 그룹 방 @멘션 응답)
    const activeBotIds = writeResult.activeMembers
      .filter((m) => m.memberType === "bot" && m.botId)
      .map((m) => m.botId!);

    if (writeResult.room.kind === "bot_dm") {
      const targetBotId = writeResult.room.primaryBotId ?? activeBotIds[0];
      if (targetBotId) {
        this.botOrchestrator.triggerReplyInBackground({
          roomId: resolvedRoomId,
          botId: targetBotId,
          actor: actorSummary,
          triggerType: "dm",
          triggerMessageId: writeResult.message.id,
        });
      }
    } else if (writeResult.room.kind === "group" && activeBotIds.length > 0) {
      const botCandidates = activeBotIds
        .map((id) => bots.get(id))
        .filter((b): b is NonNullable<typeof b> => Boolean(b))
        .map((b) => ({
          id: b.id,
          name: b.name,
          handle: b.handle,
          scope: b.scope,
        }));
      const triggers = RoomCommandPolicy.resolveGroupBotTriggers({
        bodyText: writeResult.message.bodyText,
        mentions: body.mentions,
        bots: botCandidates,
        primaryBotId: writeResult.room.primaryBotId,
        defaultBotIds: writeResult.room.defaultBotIds,
        replyToBotId: writeResult.replyTarget?.senderBotId ?? null,
      });
      for (const trigger of triggers) {
        this.botOrchestrator.triggerReplyInBackground({
          roomId: resolvedRoomId,
          botId: trigger.botId,
          actor: actorSummary,
          triggerType: trigger.triggerType,
          triggerMessageId: writeResult.message.id,
          commandDirective: trigger.commandDirective,
        });
      }
    }

    // 그룹 멘션 알림 (음소거가 아닌 대상 팀원에게 발송)
    const roomLinkId = writeResult.room.publicId ?? resolvedRoomId;
    const messagePreview = writeResult.message.previewText(writeResult.attachments.length);
    const messageTag = `cowork:msg:${writeResult.message.id}`;

    const mentionedUserIds = body.mentions
      .filter((m) => m.kind === "user" && m.id !== principal.userId)
      .map((m) => m.id);
    const notifyTargets = activeUserMembers
      .filter(
        (m) =>
          !m.muted &&
          m.notifyMode !== "mute" &&
          m.userId &&
          mentionedUserIds.includes(m.userId),
      )
      .map((m) => m.userId!);
    if (notifyTargets.length > 0) {
      void Promise.resolve(
        this.notifications.send({
          userIds: notifyTargets,
          appSlug: null,
          title: `${principal.displayName}님이 멘션했습니다`,
          body: messagePreview,
          deepLinkPath: `/messages/${roomLinkId}`,
          roomId: resolvedRoomId,
          roomPublicId: writeResult.room.publicId,
          tag: messageTag,
        }),
      ).catch((err: unknown) => {
        this.logger.warn(
          `멘션 알림 발송 실패: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    }

    // 1:1 DM · all 채널 · 키워드 매칭 메시지는 받은함 저장 없이 웹 푸시만 비동기로 전송합니다.
    const notifyTargetSet = new Set(notifyTargets);
    const pushRecipients = activeUserMembers
      .filter(
        (m) =>
          !m.muted &&
          m.notifyMode !== "mute" &&
          m.userId &&
          m.userId !== principal.userId &&
          !notifyTargetSet.has(m.userId),
      )
      .map((m) => ({
        userId: m.userId!,
        notifyMode: m.notifyMode,
      }));
    if (
      pushRecipients.length > 0 &&
      typeof this.notifications.dispatchChatPush === "function"
    ) {
      const pushRoomKind =
        writeResult.room.kind === "dm"
          ? "user_dm"
          : writeResult.room.kind === "bot_dm"
            ? "bot_dm"
            : "group";
      const pushTitle =
        pushRoomKind === "group" && writeResult.room.name
          ? `${principal.displayName} · #${writeResult.room.name}`
          : principal.displayName;
      void Promise.resolve(
        this.notifications.dispatchChatPush({
          recipients: pushRecipients,
          roomKind: pushRoomKind,
          bodyText: writeResult.message.bodyText,
          title: pushTitle,
          body: messagePreview,
          deepLinkPath: `/messages/${roomLinkId}`,
          roomId: resolvedRoomId,
          roomPublicId: writeResult.room.publicId,
          tag: `cowork:room:${resolvedRoomId}`,
        }),
      ).catch((err: unknown) => {
        this.logger.warn(
          `채팅 웹 푸시 발송 실패: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    }

    return view!;
  }

  /**
   * 데스크톱 로컬 프로바이더에서 실행을 마친 질문·응답 쌍을 1:1 에이전트 대화방에 멱등 저장합니다.
   * 서버 봇 자동 응답은 중복 실행되지 않도록 의도적으로 트리거하지 않습니다.
   */
  async syncLocalRun(
    principal: AuthPrincipal,
    roomId: string,
    body: SyncLocalRunRequest,
  ): Promise<SyncLocalRunResultView> {
    const now = this.clock.now();
    const userClientMsgId = `local-run-user:${body.clientRunId}`;
    const botClientMsgId = `local-run-bot:${body.clientRunId}`;

    const writeResult = await this.tx.inWriteTx(async () => {
      const room = await this.roomRepo.findById(roomId);
      const membership = room
        ? await this.roomRepo.findActiveUserMember(room.id, principal.userId)
        : null;
      if (!room || !membership) {
        throw new BusinessException(MessagingErrorCode.ROOM_NOT_FOUND);
      }
      const resolvedRoomId = room.id;
      if (room.kind !== "bot_dm") {
        throw new BusinessException(
          MessagingErrorCode.MESSAGE_FORBIDDEN,
          "로컬 프로바이더 대화 동기화는 1:1 에이전트 대화방에서만 지원됩니다.",
        );
      }

      const [existingUser, existingBot] = await Promise.all([
        this.messageRepo.findMessageByClientId(resolvedRoomId, userClientMsgId),
        this.messageRepo.findMessageByClientId(resolvedRoomId, botClientMsgId),
      ]);
      const activeMembers = await this.roomRepo.listActiveMembers(resolvedRoomId);
      if (existingUser && existingBot) {
        return {
          duplicate: true,
          resolvedRoomId,
          userMessage: existingUser,
          assistantMessage: existingBot,
          replyTarget: null as ChatMessage | null,
          activeMembers,
        };
      }

      const replyTarget = body.replyToMessageId
        ? await this.messageRepo.findMessageById(body.replyToMessageId)
        : null;
      // 타 대화방 메시지를 답장 대상으로 인용해 원문이 노출되는 IDOR를 차단합니다.
      if (body.replyToMessageId && (!replyTarget || replyTarget.roomId !== resolvedRoomId)) {
        throw new BusinessException(
          MessagingErrorCode.MESSAGE_NOT_FOUND,
          "답장 대상 메시지를 이 대화방에서 찾을 수 없습니다.",
        );
      }

      const activeBotIds = activeMembers
        .filter((m) => m.memberType === "bot" && m.botId)
        .map((m) => m.botId!);
      const primaryBotId = room.primaryBotId ?? activeBotIds[0] ?? null;

      const userSeq = await this.roomRepo.allocateNextSeq(resolvedRoomId);
      const userMessage = ChatMessage.create({
        id: crypto.randomUUID(),
        roomId: resolvedRoomId,
        seq: userSeq,
        clientMsgId: userClientMsgId,
        senderType: "user",
        senderUserId: principal.userId,
        messageKind: "text",
        bodyText: body.promptText,
        replyToMessageId: body.replyToMessageId ?? null,
        now,
      });

      const botSeq = await this.roomRepo.allocateNextSeq(resolvedRoomId);
      const mappedToolCalls = body.toolCalls.map((call) => ({
        callId: call.callId,
        toolName: call.toolName,
        source: "mcp" as const,
        args: call.inputPreview ? { preview: call.inputPreview } : {},
        resultPreview: call.outputPreview ?? call.summary ?? "",
        status:
          call.status === "failed"
            ? ("error" as const)
            : ("ok" as const),
      }));

      const assistantMessage = ChatMessage.create({
        id: crypto.randomUUID(),
        roomId: resolvedRoomId,
        seq: botSeq,
        clientMsgId: botClientMsgId,
        senderType: "bot",
        senderBotId: primaryBotId,
        messageKind: "text",
        bodyText: body.replyText,
        replyToMessageId: null,
        toolCalls: mappedToolCalls,
        modelUsed: `local:${body.providerKind}/${body.modelId}`,
        now,
      });

      await this.messageRepo.saveMessage(userMessage);
      await this.messageRepo.saveMessage(assistantMessage);

      room.recordMessage(botSeq, assistantMessage.previewText(0), now);
      await this.roomRepo.saveRoom(room);
      membership.markRead(botSeq);
      await this.roomRepo.saveMember(membership);

      return {
        duplicate: false,
        resolvedRoomId,
        userMessage,
        assistantMessage,
        replyTarget,
        activeMembers,
      };
    });

    const userIds = [
      principal.userId,
      ...(writeResult.replyTarget?.senderUserId ? [writeResult.replyTarget.senderUserId] : []),
    ];
    const botIds = [
      ...(writeResult.assistantMessage.senderBotId ? [writeResult.assistantMessage.senderBotId] : []),
      ...(writeResult.replyTarget?.senderBotId ? [writeResult.replyTarget.senderBotId] : []),
    ];
    const { users, bots } = await this.presenter.resolveActors({ userIds, botIds });

    const replyMap = new Map<string, ChatMessage>();
    if (writeResult.replyTarget) {
      replyMap.set(writeResult.replyTarget.id, writeResult.replyTarget);
    }

    const [userView, assistantView] = this.presenter.toMessageViews({
      messages: [writeResult.userMessage, writeResult.assistantMessage],
      viewerUserId: principal.userId,
      users,
      bots,
      attachmentsByMessageId: new Map(),
      reactionsByMessageId: new Map(),
      approvalsByMessageId: new Map(),
      replyTargetsById: replyMap,
    });

    if (!writeResult.duplicate) {
      const memberUserIds = writeResult.activeMembers
        .filter((m) => m.memberType === "user" && m.userId)
        .map((m) => m.userId!);
      this.broker.publishToUsers(memberUserIds, {
        type: "message.created",
        roomId: writeResult.resolvedRoomId,
        message: userView,
      });
      this.broker.publishToUsers(memberUserIds, {
        type: "message.created",
        roomId: writeResult.resolvedRoomId,
        message: assistantView,
      });
    }

    return {
      userMessage: userView!,
      assistantMessage: assistantView!,
      duplicate: writeResult.duplicate,
    };
  }

  async editMessage(
    principal: AuthPrincipal,
    roomId: string,
    messageId: string,
    body: EditMessageRequest,
  ): Promise<ChatMessageView> {
    const now = this.clock.now();

    const writeResult = await this.tx.inWriteTx(async () => {
      const room = await this.roomRepo.findById(roomId);
      const membership = room
        ? await this.roomRepo.findActiveUserMember(room.id, principal.userId)
        : null;
      if (!room || !membership) {
        throw new BusinessException(MessagingErrorCode.ROOM_NOT_FOUND);
      }
      const resolvedRoomId = room.id;
      const message = await this.messageRepo.findMessageById(messageId);
      if (!message || message.roomId !== resolvedRoomId) {
        throw new BusinessException(MessagingErrorCode.MESSAGE_NOT_FOUND);
      }
      if (!message.canBeEditedBy(principal.userId)) {
        throw new BusinessException(
          MessagingErrorCode.MESSAGE_FORBIDDEN,
          "본인이 작성한 텍스트 메시지만 수정할 수 있습니다.",
        );
      }

      const storedPolicy = this.policyRepo ? await this.policyRepo.findSingleton() : null;
      const policy = storedPolicy ?? WorkspaceMessagingPolicy.createDefault(now);
      if (policy.isEditWindowExpired(message.createdAt, now)) {
        throw new BusinessException(
          MessagingErrorCode.MESSAGE_FORBIDDEN,
          `메시지 수정 가능 시간(${policy.editWindowHours}시간)이 지났습니다.`,
        );
      }

      const attachments = await this.messageRepo.listAttachmentsByMessageId(messageId);
      // bodyDoc 생략 시 null로 초기화해 이전 리치 문서가 수정된 평문 본문을 가리지 않도록 합니다.
      message.edit({
        bodyText: body.bodyText,
        bodyDoc: body.bodyDoc ?? null,
        mentions: body.mentions,
        allowEmptyBody: attachments.length > 0,
        now,
      });
      await this.messageRepo.saveMessage(message);

      let previewUpdated = false;
      if (message.seq >= room.lastSeq) {
        room.replaceLatestPreview(message.previewText(attachments.length), now);
        await this.roomRepo.saveRoom(room);
        previewUpdated = true;
      }

      const [reactionRows, replyTargetRaw, memberUserIds] = await Promise.all([
        this.messageRepo.listReactionsForMessage(messageId),
        message.replyToMessageId
          ? this.messageRepo.findMessageById(message.replyToMessageId)
          : Promise.resolve(null),
        this.roomRepo.listActiveUserIdsInRoom(resolvedRoomId),
      ]);
      const replyTarget =
        replyTargetRaw && replyTargetRaw.roomId === resolvedRoomId ? replyTargetRaw : null;

      return {
        resolvedRoomId,
        message,
        attachments,
        reactionRows,
        replyTarget,
        memberUserIds,
        previewUpdated,
      };
    });

    const userIds = [
      principal.userId,
      ...(writeResult.replyTarget?.senderUserId ? [writeResult.replyTarget.senderUserId] : []),
    ];
    const botIds = [
      ...(writeResult.replyTarget?.senderBotId ? [writeResult.replyTarget.senderBotId] : []),
    ];
    const { users, bots } = await this.presenter.resolveActors({
      userIds,
      botIds,
      includeDeletedBots: true,
    });

    const attachmentsMap = new Map<string, ChatAttachment[]>();
    if (writeResult.attachments.length > 0) {
      attachmentsMap.set(writeResult.message.id, writeResult.attachments);
    }
    const reactionsMap = new Map<string, Array<{ userId: string; emoji: string }>>();
    if (writeResult.reactionRows.length > 0) {
      reactionsMap.set(
        writeResult.message.id,
        writeResult.reactionRows.map((row) => ({ userId: row.userId, emoji: row.emoji })),
      );
    }
    const replyMap = new Map<string, ChatMessage>();
    if (writeResult.replyTarget) {
      replyMap.set(writeResult.replyTarget.id, writeResult.replyTarget);
    }

    const [baseView] = this.presenter.toMessageViews({
      messages: [writeResult.message],
      viewerUserId: principal.userId,
      users,
      bots,
      attachmentsByMessageId: attachmentsMap,
      reactionsByMessageId: reactionsMap,
      approvalsByMessageId: new Map(),
      replyTargetsById: replyMap,
    });

    for (const uid of writeResult.memberUserIds) {
      const viewForUser =
        uid === principal.userId
          ? baseView!
          : {
              ...baseView!,
              reactions: this.presenter.summarizeReactionsForViewer(writeResult.reactionRows, uid),
            };
      this.broker.publishToUser(uid, {
        type: "message.updated",
        roomId: writeResult.resolvedRoomId,
        message: viewForUser,
      });
    }
    if (writeResult.previewUpdated) {
      this.broker.publishToUsers(writeResult.memberUserIds, {
        type: "room.updated",
        roomId: writeResult.resolvedRoomId,
      });
    }

    return baseView!;
  }

  async deleteMessage(
    principal: AuthPrincipal,
    roomId: string,
    messageId: string,
  ): Promise<void> {
    const now = this.clock.now();
    const { resolvedRoomId, memberUserIds, previewUpdated } = await this.tx.inWriteTx(async () => {
      const room = await this.roomRepo.findById(roomId);
      const membership = room
        ? await this.roomRepo.findActiveUserMember(room.id, principal.userId)
        : null;
      if (!room || !membership) {
        throw new BusinessException(MessagingErrorCode.ROOM_NOT_FOUND);
      }
      const message = await this.messageRepo.findMessageById(messageId);
      if (!message || message.roomId !== room.id) {
        throw new BusinessException(MessagingErrorCode.MESSAGE_NOT_FOUND);
      }
      if (!message.canBeDeletedBy(principal.userId)) {
        throw new BusinessException(MessagingErrorCode.MESSAGE_FORBIDDEN);
      }
      message.softDelete(now);
      await this.messageRepo.saveMessage(message);

      let updatedPreview = false;
      if (message.seq >= room.lastSeq) {
        room.replaceLatestPreview("삭제된 메시지입니다.", now);
        await this.roomRepo.saveRoom(room);
        updatedPreview = true;
      }

      const userIds = await this.roomRepo.listActiveUserIdsInRoom(room.id);
      return { resolvedRoomId: room.id, memberUserIds: userIds, previewUpdated: updatedPreview };
    });

    this.broker.publishToUsers(memberUserIds, {
      type: "message.deleted",
      roomId: resolvedRoomId,
      messageId,
    });
    if (previewUpdated) {
      this.broker.publishToUsers(memberUserIds, {
        type: "room.updated",
        roomId: resolvedRoomId,
      });
    }
  }

  async toggleReaction(
    principal: AuthPrincipal,
    roomId: string,
    messageId: string,
    body: ToggleReactionRequest,
  ): Promise<ChatReactionSummaryView[]> {
    const now = this.clock.now();
    const { resolvedRoomId, rows, memberUserIds } = await this.tx.inWriteTx(async () => {
      const room = await this.roomRepo.findById(roomId);
      const membership = room
        ? await this.roomRepo.findActiveUserMember(room.id, principal.userId)
        : null;
      if (!room || !membership) {
        throw new BusinessException(MessagingErrorCode.ROOM_NOT_FOUND);
      }
      const message = await this.messageRepo.findMessageById(messageId);
      if (!message || message.roomId !== room.id || message.deletedAt !== null) {
        throw new BusinessException(MessagingErrorCode.MESSAGE_NOT_FOUND);
      }
      await this.messageRepo.toggleReaction({
        messageId,
        userId: principal.userId,
        emoji: body.emoji,
        now,
      });
      const updatedRows = await this.messageRepo.listReactionsForMessage(messageId);
      const userIds = await this.roomRepo.listActiveUserIdsInRoom(room.id);
      return { resolvedRoomId: room.id, rows: updatedRows, memberUserIds: userIds };
    });

    for (const uid of memberUserIds) {
      this.broker.publishToUser(uid, {
        type: "reaction.updated",
        roomId: resolvedRoomId,
        messageId,
        reactions: this.presenter.summarizeReactionsForViewer(rows, uid),
      });
    }

    return this.presenter.summarizeReactionsForViewer(rows, principal.userId);
  }

  async listRoomAttachments(
    principal: AuthPrincipal,
    roomId: string,
    limit: number,
  ): Promise<ChatAttachmentView[]> {
    const resolvedRoomId = await this.assertRoomMember(roomId, principal.userId);
    const items = await this.tx.inReadTx(() =>
      this.query.listRoomAttachments(resolvedRoomId, limit),
    );
    return items.map((a) => this.presenter.toAttachmentView(a));
  }

  async uploadAttachment(
    principal: AuthPrincipal,
    roomId: string,
    body: UploadAttachmentRequest,
  ): Promise<ChatAttachmentView> {
    const resolvedRoomId = await this.assertRoomMember(roomId, principal.userId);

    const policy = this.policyRepo
      ? await this.tx.inReadTx(() => this.policyRepo!.findSingleton())
      : null;
    const maxBytes = policy
      ? Math.min(ChatAttachment.MAX_SIZE_BYTES, policy.maxAttachmentMb * 1024 * 1024)
      : ChatAttachment.MAX_SIZE_BYTES;
    const maxMb = Math.floor(maxBytes / (1024 * 1024));

    const stripped = body.contentBase64.replace(/^data:[^;]+;base64,/, "").trim();
    const buffer = Buffer.from(stripped, "base64");
    if (buffer.length === 0 || buffer.length > maxBytes) {
      throw new BusinessException(
        MessagingErrorCode.ATTACHMENT_INVALID,
        `첨부 파일 크기는 1바이트~${maxMb}MB 사이여야 합니다.`,
      );
    }

    const attachmentId = crypto.randomUUID();
    // Active Storage 3계층(storage_blobs · variants · attachments)에 바이너리·지배적 색상·WebP 변형을 저장합니다.
    const ingested = await this.storage.ingestMedia({
      buffer,
      fileName: body.fileName,
      mimeType: body.mimeType,
      fallbackWidth: body.width ?? null,
      fallbackHeight: body.height ?? null,
      owner: {
        ownerType: "chat_attachment",
        ownerId: attachmentId,
        name: "attachment",
        uploadedByUserId: principal.userId,
      },
    });

    const attachment = ChatAttachment.createStaged({
      id: attachmentId,
      roomId: resolvedRoomId,
      uploadedByUserId: principal.userId,
      fileName: body.fileName,
      mimeType: ingested.mimeType,
      sizeBytes: ingested.sizeBytes,
      storageDriver: ingested.storageDriver,
      storageKey: ingested.storageKey,
      blobId: ingested.blobId,
      width: ingested.width,
      height: ingested.height,
      dominantColor: ingested.dominantColor,
      hasThumbnail: ingested.variants.includes("thumb_400.webp"),
      hasDisplayVariant: ingested.variants.includes("display_1280.webp"),
      now: this.clock.now(),
    });

    await this.tx.inWriteTx(() => this.messageRepo.saveAttachment(attachment));
    return this.presenter.toAttachmentView(attachment);
  }

  async downloadAttachment(
    principal: AuthPrincipal,
    attachmentId: string,
    variant?: ImageVariantDigest,
  ): Promise<{ attachment: ChatAttachment; buffer: Buffer; mimeType: string; etag: string }> {
    const attachment = await this.tx.inReadTx(() =>
      this.messageRepo.findAttachmentById(attachmentId),
    );
    if (!attachment) {
      throw new BusinessException(MessagingErrorCode.ATTACHMENT_NOT_FOUND);
    }
    await this.assertRoomMember(attachment.roomId, principal.userId);

    const content = await this.storage.readMediaContent({
      blobId: attachment.blobId,
      fallbackStorageKey: attachment.storageKey,
      fallbackMimeType: attachment.mimeType,
      variant: variant ?? null,
    });
    if (!content) {
      throw new BusinessException(MessagingErrorCode.ATTACHMENT_NOT_FOUND);
    }
    return {
      attachment,
      buffer: content.buffer,
      mimeType: content.mimeType,
      etag: content.etag,
    };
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
