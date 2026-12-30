import { Inject, Injectable } from "@nestjs/common";
import { ASSISTANT_FACADE_TOKEN, type AssistantFacade, type BotSummary } from "../../../assistant";
import { IDENTITY_FACADE_TOKEN, type IdentityFacade, type UserSummary } from "../../../identity";
import type { ChatApproval } from "../../domain/approval/chat-approval";
import type { ChatAttachment } from "../../domain/message/chat-attachment";
import type { ChatMessage } from "../../domain/message/chat-message";
import type { ChatRoom } from "../../domain/room/chat-room";
import type { ChatRoomMember } from "../../domain/room/chat-room-member";
import type { BotSchedule } from "../../domain/schedule/bot-schedule";
import type {
  BotScheduleView,
  ChatApprovalView,
  ChatAttachmentView,
  ChatMessageView,
  ChatReactionSummaryView,
  ChatRoomMemberView,
  ChatRoomSummaryView,
} from "../messaging.views";

/**
 * 도메인 엔티티를 프론트엔드 응답 뷰(방 요약·멤버·메시지·승인·일정)로 일관되게 조합합니다.
 */
@Injectable()
export class MessagingPresenter {
  constructor(
    @Inject(IDENTITY_FACADE_TOKEN) private readonly identity: IdentityFacade,
    @Inject(ASSISTANT_FACADE_TOKEN) private readonly assistant: AssistantFacade,
  ) {}

  async resolveActors(params: {
    userIds: ReadonlyArray<string>;
    botIds: ReadonlyArray<string>;
    includeDeletedBots?: boolean;
  }): Promise<{ users: Map<string, UserSummary>; bots: Map<string, BotSummary> }> {
    const [users, bots] = await Promise.all([
      this.identity.findUsersByIds(params.userIds),
      params.includeDeletedBots
        ? this.assistant.findBotsByIds(params.botIds, { includeDeleted: true })
        : this.assistant.findBotsByIds(params.botIds),
    ]);
    return { users, bots };
  }

  toAttachmentView(att: ChatAttachment): ChatAttachmentView {
    const baseUrl = `/api/v1/messages/attachments/${att.id}/raw`;
    return {
      id: att.id,
      roomId: att.roomId,
      messageId: att.messageId,
      fileName: att.fileName,
      mimeType: att.mimeType,
      sizeBytes: att.sizeBytes,
      width: att.width,
      height: att.height,
      dominantColor: att.dominantColor,
      url: baseUrl,
      thumbnailUrl: att.hasThumbnail ? `${baseUrl}?variant=thumb_400.webp` : null,
      displayUrl: att.hasDisplayVariant ? `${baseUrl}?variant=display_1280.webp` : null,
      isImage: att.mimeType.toLowerCase().startsWith("image/"),
      createdAt: att.createdAt.toISOString(),
    };
  }

  toApprovalView(approval: ChatApproval): ChatApprovalView {
    return {
      id: approval.id,
      roomId: approval.roomId,
      messageId: approval.messageId,
      botId: approval.botId,
      requestedByUserId: approval.requestedByUserId,
      decidedByUserId: approval.decidedByUserId,
      toolName: approval.toolName,
      title: approval.title,
      summary: approval.summary,
      toolArgs: structuredClone(approval.toolArgs as Record<string, unknown>),
      status: approval.status,
      resultSummary: approval.resultSummary,
      decidedAt: approval.decidedAt?.toISOString() ?? null,
      createdAt: approval.createdAt.toISOString(),
    };
  }

  toScheduleView(schedule: BotSchedule, botName: string): BotScheduleView {
    return {
      id: schedule.id,
      roomId: schedule.roomId,
      botId: schedule.botId,
      botName,
      ownerUserId: schedule.ownerUserId,
      title: schedule.title,
      prompt: schedule.prompt,
      scheduleKind: schedule.scheduleKind,
      cronExpr: schedule.cronExpr,
      runAt: schedule.runAt?.toISOString() ?? null,
      timezone: schedule.timezone,
      enabled: schedule.enabled,
      nextRunAt: schedule.nextRunAt?.toISOString() ?? null,
      lastRunAt: schedule.lastRunAt?.toISOString() ?? null,
      lastStatus: schedule.lastStatus,
      lastError: schedule.lastError,
      notifyOnComplete: schedule.notifyOnComplete,
      createdAt: schedule.createdAt.toISOString(),
      updatedAt: schedule.updatedAt.toISOString(),
    };
  }

  toMemberViews(
    members: ReadonlyArray<ChatRoomMember>,
    users: Map<string, UserSummary>,
    bots: Map<string, BotSummary>,
  ): ChatRoomMemberView[] {
    return members.map((m) => {
      if (m.memberType === "user" && m.userId) {
        const user = users.get(m.userId);
        return {
          id: m.id,
          memberType: "user",
          role: m.role,
          userId: m.userId,
          botId: null,
          botHandle: null,
          displayName: user?.displayName ?? "알 수 없는 사용자",
          email: user?.email ?? null,
          botScope: null,
          avatarShape: user?.avatarMember ?? null,
          avatarColor: user?.avatarBgColor ?? null,
          avatarStyle: user?.avatarStyle ?? "3d",
          avatarUrl: user?.avatarUrl ?? null,
          avatarDominantColor: user?.avatarDominantColor ?? null,
          presenceStatus: user?.presenceStatus ?? "offline",
          lastReadSeq: m.lastReadSeq,
          joinedAt: m.joinedAt.toISOString(),
        };
      }
      const bot = m.botId ? bots.get(m.botId) : undefined;
      return {
        id: m.id,
        memberType: "bot",
        role: m.role,
        userId: null,
        botId: m.botId,
        botHandle: bot?.handle ?? null,
        displayName: MessagingPresenter.formatBotDisplayName(bot),
        email: null,
        botScope: bot?.scope ?? null,
        avatarShape: bot?.avatarShape ?? "asterisk",
        avatarColor: bot?.avatarColor ?? "#7C5CE7",
        avatarStyle: bot?.avatarStyle ?? "3d",
        avatarUrl: bot?.avatarUrl ?? null,
        avatarDominantColor: bot?.avatarDominantColor ?? null,
        presenceStatus: null,
        lastReadSeq: m.lastReadSeq,
        joinedAt: m.joinedAt.toISOString(),
      };
    });
  }

  toRoomSummaryView(params: {
    room: ChatRoom;
    membership: ChatRoomMember;
    activeMembers: ReadonlyArray<ChatRoomMember>;
    viewerUserId: string;
    users: Map<string, UserSummary>;
    bots: Map<string, BotSummary>;
  }): ChatRoomSummaryView {
    const { room, membership, activeMembers, viewerUserId, users, bots } = params;
    const botMembers = activeMembers.filter((m) => m.memberType === "bot");
    let title: string;
    let avatarLabel: string;
    let avatarShape: string | null = null;
    let avatarColor: string | null = null;
    let avatarStyle: "3d" | "2d" | "pixel" | null = null;
    let avatarUrl: string | null = null;
    let avatarDominantColor: string | null = null;
    let isDefaultPersonalBot = false;
    let peerUserId: string | null = null;
    let peerPresenceStatus: "online" | "away" | "dnd" | "offline" | null = null;

    if (room.kind === "bot_dm") {
      const botId = room.primaryBotId ?? botMembers[0]?.botId ?? null;
      const bot = botId ? bots.get(botId) : undefined;
      title = bot
        ? MessagingPresenter.formatBotDisplayName(bot)
        : room.name || "삭제된 에이전트";
      avatarLabel = title.slice(0, 1);
      avatarShape = bot?.avatarShape ?? "asterisk";
      avatarColor = bot?.avatarColor ?? "#7C5CE7";
      avatarStyle = bot?.avatarStyle ?? "3d";
      avatarUrl = bot?.avatarUrl ?? null;
      avatarDominantColor = bot?.avatarDominantColor ?? null;
      isDefaultPersonalBot = Boolean(bot && bot.scope === "personal" && bot.isDefault);
    } else if (room.kind === "dm") {
      const peer = activeMembers.find(
        (m) => m.memberType === "user" && m.userId && m.userId !== viewerUserId,
      );
      peerUserId = peer?.userId ?? null;
      const peerUser = peerUserId ? users.get(peerUserId) : undefined;
      title = peerUser?.displayName ?? "대화 상대";
      avatarLabel = title.slice(0, 1);
      avatarShape = peerUser?.avatarMember ?? null;
      avatarColor = peerUser?.avatarBgColor ?? null;
      avatarStyle = peerUser?.avatarStyle ?? "3d";
      avatarUrl = peerUser?.avatarUrl ?? null;
      avatarDominantColor = peerUser?.avatarDominantColor ?? null;
      peerPresenceStatus = peerUser?.presenceStatus ?? "offline";
    } else {
      title = room.name || "그룹 대화";
      avatarLabel = title.slice(0, 1);
    }

    const unreadCount = Math.max(0, room.lastSeq - membership.lastReadSeq);

    return {
      id: room.id,
      publicId: room.publicId,
      kind: room.kind,
      roomType: room.roomType,
      title,
      description: room.description,
      primaryBotId: room.primaryBotId,
      defaultBotIds: [...room.defaultBotIds],
      overrideModel: room.overrideModel,
      overrideThinking: room.overrideThinking,
      approvalPolicy: room.approvalPolicy,
      retentionDays: room.retentionDays,
      avatarLabel,
      avatarShape,
      avatarColor,
      avatarStyle,
      avatarUrl,
      avatarDominantColor,
      isDefaultPersonalBot,
      isDefaultChannel: room.isDefaultChannel(),
      memberCount: activeMembers.length,
      botCount: botMembers.length,
      lastSeq: room.lastSeq,
      contextResetSeq: room.contextResetSeq,
      lastReadSeq: membership.lastReadSeq,
      unreadCount,
      pinned: membership.pinned,
      muted: membership.muted,
      notifyMode: membership.notifyMode,
      hidden: membership.hidden,
      archived: room.archivedAt !== null,
      lastMessagePreview: room.lastMessagePreview,
      lastMessageAt: room.lastMessageAt.toISOString(),
      peerUserId,
      peerPresenceStatus,
    };
  }

  toMessageViews(params: {
    messages: ReadonlyArray<ChatMessage>;
    viewerUserId: string;
    users: Map<string, UserSummary>;
    bots: Map<string, BotSummary>;
    attachmentsByMessageId: Map<string, ChatAttachment[]>;
    reactionsByMessageId: Map<string, Array<{ userId: string; emoji: string }>>;
    approvalsByMessageId: Map<string, ChatApproval[]>;
    replyTargetsById: Map<string, ChatMessage>;
  }): ChatMessageView[] {
    const {
      messages,
      viewerUserId,
      users,
      bots,
      attachmentsByMessageId,
      reactionsByMessageId,
      approvalsByMessageId,
      replyTargetsById,
    } = params;

    return messages.map((msg) => {
      const sender = MessagingPresenter.resolveSenderMeta(msg, users, bots);
      const replyTarget = msg.replyToMessageId
        ? replyTargetsById.get(msg.replyToMessageId) ?? null
        : null;
      const replyTo = replyTarget
        ? {
            id: replyTarget.id,
            seq: replyTarget.seq,
            senderName: MessagingPresenter.resolveSenderMeta(replyTarget, users, bots).name,
            bodyText: replyTarget.deletedAt ? "삭제된 메시지입니다." : replyTarget.bodyText.slice(0, 140),
            deleted: replyTarget.deletedAt !== null,
          }
        : null;

      const rawReactions = reactionsByMessageId.get(msg.id) ?? [];
      const reactions = MessagingPresenter.summarizeReactions(rawReactions, viewerUserId);
      const attachments = (attachmentsByMessageId.get(msg.id) ?? []).map((a) =>
        this.toAttachmentView(a),
      );
      const approvals = (approvalsByMessageId.get(msg.id) ?? []).map((a) =>
        this.toApprovalView(a),
      );

      return {
        id: msg.id,
        roomId: msg.roomId,
        seq: msg.seq,
        clientMsgId: msg.clientMsgId,
        senderType: msg.senderType,
        senderUserId: msg.senderUserId,
        senderBotId: msg.senderBotId,
        senderName: sender.name,
        senderAvatarShape: sender.avatarShape,
        senderAvatarColor: sender.avatarColor,
        senderAvatarStyle: sender.avatarStyle,
        senderAvatarUrl: sender.avatarUrl,
        senderAvatarDominantColor: sender.avatarDominantColor,
        senderPresenceStatus: sender.presenceStatus,
        messageKind: msg.messageKind,
        bodyText: msg.deletedAt ? "" : msg.bodyText,
        bodyDoc: msg.deletedAt ? null : msg.bodyDoc,
        replyTo,
        mentions: [...msg.mentionsJson],
        toolCalls: [...msg.toolCallsJson],
        modelUsed: msg.modelUsed,
        attachments,
        reactions,
        approvals,
        createdAt: msg.createdAt.toISOString(),
        editedAt: msg.editedAt?.toISOString() ?? null,
        deleted: msg.deletedAt !== null,
      };
    });
  }

  summarizeReactionsForViewer(
    rows: ReadonlyArray<{ userId: string; emoji: string }>,
    viewerUserId: string,
  ): ChatReactionSummaryView[] {
    return MessagingPresenter.summarizeReactions(rows, viewerUserId);
  }

  private static formatBotDisplayName(bot: BotSummary | undefined): string {
    if (!bot) return "삭제된 에이전트";
    return bot.deletedAt ? `${bot.name} (삭제됨)` : bot.name;
  }

  private static resolveSenderMeta(
    msg: ChatMessage,
    users: Map<string, UserSummary>,
    bots: Map<string, BotSummary>,
  ): {
    name: string;
    avatarShape: string | null;
    avatarColor: string | null;
    avatarStyle: "3d" | "2d" | "pixel" | null;
    avatarUrl: string | null;
    avatarDominantColor: string | null;
    presenceStatus: "online" | "away" | "dnd" | "offline" | null;
  } {
    if (msg.senderType === "system") {
      return {
        name: "시스템",
        avatarShape: null,
        avatarColor: null,
        avatarStyle: null,
        avatarUrl: null,
        avatarDominantColor: null,
        presenceStatus: null,
      };
    }
    // 하드 삭제로 senderBotId가 null이 된 경우에도 사용자 fallback으로 오표시하지 않습니다.
    if (msg.senderType === "bot") {
      const bot = msg.senderBotId ? bots.get(msg.senderBotId) : undefined;
      return {
        name: MessagingPresenter.formatBotDisplayName(bot),
        avatarShape: bot?.avatarShape ?? "asterisk",
        avatarColor: bot?.avatarColor ?? "#7C5CE7",
        avatarStyle: bot?.avatarStyle ?? "3d",
        avatarUrl: bot?.avatarUrl ?? null,
        avatarDominantColor: bot?.avatarDominantColor ?? null,
        presenceStatus: null,
      };
    }
    const user = msg.senderUserId ? users.get(msg.senderUserId) : undefined;
    return {
      name: user?.displayName ?? "사용자",
      avatarShape: user?.avatarMember ?? null,
      avatarColor: user?.avatarBgColor ?? null,
      avatarStyle: user?.avatarStyle ?? "3d",
      avatarUrl: user?.avatarUrl ?? null,
      avatarDominantColor: user?.avatarDominantColor ?? null,
      presenceStatus: user?.presenceStatus ?? "offline",
    };
  }

  private static summarizeReactions(
    rows: ReadonlyArray<{ userId: string; emoji: string }>,
    viewerUserId: string,
  ): ChatReactionSummaryView[] {
    const grouped = new Map<string, string[]>();
    for (const row of rows) {
      const list = grouped.get(row.emoji) ?? [];
      list.push(row.userId);
      grouped.set(row.emoji, list);
    }
    return Array.from(grouped.entries()).map(([emoji, userIds]) => ({
      emoji,
      count: userIds.length,
      reactedByMe: userIds.includes(viewerUserId),
      userIds,
    }));
  }
}
