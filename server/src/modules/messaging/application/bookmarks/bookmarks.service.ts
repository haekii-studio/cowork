import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { ASSISTANT_FACADE_TOKEN, type AssistantFacade, type BotSummary } from "../../../assistant";
import {
  IDENTITY_FACADE_TOKEN,
  type AuthPrincipal,
  type IdentityFacade,
} from "../../../identity";
import {
  CHAT_MESSAGE_BOOKMARK_REPOSITORY,
  type ChatMessageBookmarkRepository,
} from "../../domain/bookmark/chat-message-bookmark.repository";
import {
  CHAT_MESSAGE_REPOSITORY,
  type ChatMessageRepository,
} from "../../domain/message/chat-message.repository";
import {
  CHAT_ROOM_REPOSITORY,
  type ChatRoomRepository,
} from "../../domain/room/chat-room.repository";
import { MessagingErrorCode } from "../messaging.error-code";
import type { ChatMessageBookmarkView } from "../messaging.views";

@Injectable()
export class BookmarksService {
  constructor(
    @Inject(CHAT_MESSAGE_BOOKMARK_REPOSITORY)
    private readonly bookmarkRepo: ChatMessageBookmarkRepository,
    @Inject(CHAT_MESSAGE_REPOSITORY)
    private readonly messageRepo: ChatMessageRepository,
    @Inject(CHAT_ROOM_REPOSITORY)
    private readonly roomRepo: ChatRoomRepository,
    @Inject(IDENTITY_FACADE_TOKEN) private readonly identity: IdentityFacade,
    @Inject(ASSISTANT_FACADE_TOKEN) private readonly assistant: AssistantFacade,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  async listBookmarks(principal: AuthPrincipal): Promise<ChatMessageBookmarkView[]> {
    const rows = await this.tx.inReadTx(() => this.bookmarkRepo.listByUser(principal.userId, 100));
    if (rows.length === 0) return [];

    const userIds = new Set<string>();
    const botIds = new Set<string>();
    for (const row of rows) {
      if (row.senderUserId) userIds.add(row.senderUserId);
      if (row.senderBotId) botIds.add(row.senderBotId);
      if (row.primaryBotId) botIds.add(row.primaryBotId);
    }

    const [users, bots] = await Promise.all([
      this.identity.findUsersByIds([...userIds]),
      this.assistant.findBotsByIds([...botIds], { includeDeleted: true }),
    ]);

    return rows.map((row) => {
      const bot = row.primaryBotId ? bots.get(row.primaryBotId) : undefined;
      const roomTitle =
        row.roomKind === "bot_dm"
          ? bot
            ? BookmarksService.formatBotDisplayName(bot)
            : row.roomName || "삭제된 에이전트"
          : row.roomKind === "dm"
            ? (row.roomName || "1:1 대화")
            : (row.roomName || "채널");
      const senderName =
        row.senderType === "system"
          ? "시스템"
          : row.senderType === "bot"
            ? BookmarksService.formatBotDisplayName(
                row.senderBotId ? bots.get(row.senderBotId) : undefined,
              )
            : row.senderUserId
              ? (users.get(row.senderUserId)?.displayName ?? "멤버")
              : "멤버";

      return {
        messageId: row.messageId,
        roomId: row.roomId,
        roomTitle,
        senderName,
        bodyText: row.bodyText || "첨부 파일",
        savedAt: row.savedAt.toISOString(),
      };
    });
  }

  async addBookmark(
    principal: AuthPrincipal,
    messageId: string,
  ): Promise<ChatMessageBookmarkView> {
    const now = this.clock.now();
    const { message, room } = await this.tx.inWriteTx(async () => {
      const foundMessage = await this.messageRepo.findMessageById(messageId);
      if (!foundMessage || foundMessage.deletedAt !== null) {
        throw new BusinessException(MessagingErrorCode.MESSAGE_NOT_FOUND);
      }
      const foundRoom = await this.roomRepo.findById(foundMessage.roomId);
      const membership = foundRoom
        ? await this.roomRepo.findActiveUserMember(foundRoom.id, principal.userId)
        : null;
      if (!foundRoom || !membership) {
        throw new BusinessException(MessagingErrorCode.ROOM_NOT_FOUND);
      }
      await this.bookmarkRepo.upsert({
        userId: principal.userId,
        messageId: foundMessage.id,
        roomId: foundRoom.id,
        savedAt: now,
      });
      return { message: foundMessage, room: foundRoom };
    });

    const [users, bots] = await Promise.all([
      this.identity.findUsersByIds(message.senderUserId ? [message.senderUserId] : []),
      this.assistant.findBotsByIds(
        [message.senderBotId, room.primaryBotId].filter((id): id is string => Boolean(id)),
        { includeDeleted: true },
      ),
    ]);

    const roomTitle =
      room.kind === "bot_dm"
        ? room.primaryBotId && bots.has(room.primaryBotId)
          ? BookmarksService.formatBotDisplayName(bots.get(room.primaryBotId))
          : room.name || "삭제된 에이전트"
        : room.kind === "dm"
          ? (room.name || "1:1 대화")
          : (room.name || "채널");
    const senderName =
      message.senderType === "system"
        ? "시스템"
        : message.senderType === "bot"
          ? BookmarksService.formatBotDisplayName(
              message.senderBotId ? bots.get(message.senderBotId) : undefined,
            )
          : message.senderUserId
            ? (users.get(message.senderUserId)?.displayName ?? "멤버")
            : "멤버";

    return {
      messageId: message.id,
      roomId: room.id,
      roomTitle,
      senderName,
      bodyText: message.bodyText || "첨부 파일",
      savedAt: now.toISOString(),
    };
  }

  async removeBookmark(principal: AuthPrincipal, messageId: string): Promise<void> {
    await this.tx.inWriteTx(() => this.bookmarkRepo.remove(principal.userId, messageId));
  }

  private static formatBotDisplayName(bot: BotSummary | undefined): string {
    if (!bot) return "삭제된 에이전트";
    return bot.deletedAt ? `${bot.name} (삭제됨)` : bot.name;
  }
}
