import crypto from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { emitNotificationCreated } from "../../../../shared/security/notification-event.bus";
import {
  IDENTITY_FACADE_TOKEN,
  type AuthPrincipal,
  type IdentityFacade,
  type OAuthAccessContext,
} from "../../../identity";
import { Notification } from "../../domain/notification/notification";
import {
  NOTIFICATION_REPOSITORY_TOKEN,
  type NotificationRepository,
} from "../../domain/notification/notification.repository";
import type { SendNotificationInput, SendNotificationResult } from "../../notifications.facade";
import { NotificationErrorCode } from "../notification.error-code";
import type {
  NotificationListView,
  NotificationView,
  SendNotificationView,
} from "../notification.views";
import { PushDispatcher } from "../push/push-dispatcher";
import type {
  ListNotificationsQuery,
  SendFoundationNotificationRequest,
} from "./notification.requests";

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(NOTIFICATION_REPOSITORY_TOKEN)
    private readonly repo: NotificationRepository,
    @Inject(IDENTITY_FACADE_TOKEN)
    private readonly identityFacade: IdentityFacade,
    @Inject(PushDispatcher)
    private readonly pushDispatcher: PushDispatcher,
  ) {}

  async listForUser(
    principal: AuthPrincipal,
    query: ListNotificationsQuery,
  ): Promise<NotificationListView> {
    return this.tx.inReadTx(async () => {
      const [unreadCount, items] = await Promise.all([
        this.repo.countUnreadForUser(principal.userId),
        this.repo.listForUser({
          userId: principal.userId,
          unreadOnly: query.unreadOnly,
          limit: query.limit,
        }),
      ]);
      return {
        unreadCount,
        items: items.map((item) => NotificationService.toView(item)),
      };
    });
  }

  async markRead(principal: AuthPrincipal, id: string): Promise<NotificationView> {
    const now = this.clock.now();
    return this.tx.inWriteTx(async () => {
      const existing = await this.repo.findByIdForUser(id, principal.userId);
      if (!existing) {
        throw new BusinessException(NotificationErrorCode.NOT_FOUND);
      }
      if (existing.readAt === null) {
        await this.repo.markRead(id, principal.userId, now);
        existing.markRead(now);
      }
      return NotificationService.toView(existing);
    });
  }

  async markAllRead(principal: AuthPrincipal): Promise<{ markedCount: number }> {
    const now = this.clock.now();
    const markedCount = await this.tx.inWriteTx(() =>
      this.repo.markAllRead(principal.userId, now),
    );
    return { markedCount };
  }

  async sendFromFoundation(
    oauth: OAuthAccessContext,
    body: SendFoundationNotificationRequest,
  ): Promise<SendNotificationView> {
    return this.send({
      userIds: body.userIds,
      roleIds: body.roleIds,
      teamIds: body.teamIds,
      groupIds: body.groupIds,
      appSlug: oauth.appSlug,
      title: body.title,
      body: body.body,
      deepLinkPath: body.deepLinkPath ?? null,
    });
  }

  async send(input: SendNotificationInput): Promise<SendNotificationResult> {
    const directIds = input.userIds ?? [];
    const roleIds = Array.from(new Set([...(input.roleIds ?? []), ...(input.groupIds ?? [])]));
    const teamIds = input.teamIds ?? [];

    const [roleMemberIds, teamMemberIds] = await Promise.all([
      roleIds.length > 0 ? this.identityFacade.listRoleMemberUserIds(roleIds) : Promise.resolve([]),
      teamIds.length > 0 ? this.identityFacade.listTeamMemberUserIds(teamIds) : Promise.resolve([]),
    ]);

    const uniqueUserIds = [...new Set([...directIds, ...roleMemberIds, ...teamMemberIds])];
    if (uniqueUserIds.length === 0) {
      return { recipientCount: 0, notificationIds: [] };
    }

    const existingUsers = await this.identityFacade.findUsersByIds(uniqueUserIds);
    const validUserIds = uniqueUserIds.filter((uid) => existingUsers.has(uid));
    if (validUserIds.length === 0) {
      return { recipientCount: 0, notificationIds: [] };
    }

    const now = this.clock.now();
    const entities = validUserIds.map((userId) =>
      Notification.create({
        id: crypto.randomUUID(),
        userId,
        appSlug: input.appSlug,
        title: input.title,
        body: input.body,
        deepLinkPath: input.deepLinkPath ?? null,
        now,
      }),
    );

    await this.tx.inWriteTx(async () => {
      await this.repo.saveMany(entities);
    });

    for (const item of entities) {
      emitNotificationCreated({
        userId: item.userId,
        notification: NotificationService.toView(item),
      });
    }

    // DB 트랜잭션 커밋 이후 비동기로 Web Push를 발송해 외부 HTTP 지연이 요청 응답을 막지 않도록 합니다.
    void this.pushDispatcher
      .dispatchNotificationPush({
        items: entities.map((item) => ({
          userId: item.userId,
          notificationId: item.id,
          title: item.title,
          body: item.body,
          deepLinkPath: item.deepLinkPath ?? "/",
        })),
        priority: input.priority ?? "normal",
        roomId: input.roomId ?? null,
        roomPublicId: input.roomPublicId ?? null,
        tag: input.tag,
      })
      .catch((err: unknown) => {
        this.logger.warn(
          `알림 웹 푸시 발송 실패: ${err instanceof Error ? err.message : String(err)}`,
        );
      });

    return {
      recipientCount: entities.length,
      notificationIds: entities.map((item) => item.id),
    };
  }

  private static toView(item: Notification): NotificationView {
    return {
      id: item.id,
      appSlug: item.appSlug,
      title: item.title,
      body: item.body,
      deepLinkPath: item.deepLinkPath,
      readAt: item.readAt ? item.readAt.toISOString() : null,
      createdAt: item.createdAt.toISOString(),
    };
  }
}
