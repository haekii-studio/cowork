import { Inject, Injectable, Logger } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { isUserActivelyViewingRoom } from "../../../../shared/security/presence-tracker";
import { decryptSecret, encryptSecret } from "../../../../shared/security/secret-box";
import { IDENTITY_FACADE_TOKEN, type IdentityFacade } from "../../../identity";
import {
  NOTIFICATION_REPOSITORY_TOKEN,
  type NotificationRepository,
} from "../../domain/notification/notification.repository";
import { NotificationDeliveryPolicy } from "../../domain/push/notification-delivery.policy";
import {
  PUSH_CONFIG_REPOSITORY_TOKEN,
  type PushConfigRepository,
} from "../../domain/push/push-config.repository";
import type { PushSubscription } from "../../domain/push/push-subscription";
import {
  PUSH_SUBSCRIPTION_REPOSITORY_TOKEN,
  type PushSubscriptionRepository,
} from "../../domain/push/push-subscription.repository";
import {
  WEB_PUSH_GATEWAY_TOKEN,
  type VapidCredentials,
  type WebPushGatewayPort,
  type WebPushPayload,
} from "../../domain/push/web-push-gateway.port";
import type {
  DispatchChatPushInput,
  DispatchChatPushResult,
  NotificationPriority,
} from "../../notifications.facade";
import {
  ChatPushCoalescer,
  type CoalescedChatPushDeliverRequest,
  type PushDeliveryTarget,
} from "./chat-push-coalescer";

/**
 * VAPID 자격 증명 해석, 수신 정책 평가, 외부 Web Push HTTP 발송 및 구독 상태 갱신을 담당합니다.
 * 외부 푸시 I/O는 DB 트랜잭션 바깥에서 수행하고, 결과 상태 변경만 짧은 쓰기 트랜잭션으로 저장합니다.
 */
@Injectable()
export class PushDispatcher {
  private static readonly DEFAULT_CONFIG_ID = "default";
  private static readonly DEFAULT_SUBJECT = "mailto:noreply@fellow.local";

  private readonly logger = new Logger(PushDispatcher.name);
  private cachedStoredCredentials: VapidCredentials | null = null;

  constructor(
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(PUSH_CONFIG_REPOSITORY_TOKEN)
    private readonly configRepo: PushConfigRepository,
    @Inject(PUSH_SUBSCRIPTION_REPOSITORY_TOKEN)
    private readonly subscriptionRepo: PushSubscriptionRepository,
    @Inject(NOTIFICATION_REPOSITORY_TOKEN)
    private readonly notificationRepo: NotificationRepository,
    @Inject(IDENTITY_FACADE_TOKEN)
    private readonly identityFacade: IdentityFacade,
    @Inject(WEB_PUSH_GATEWAY_TOKEN)
    private readonly gateway: WebPushGatewayPort,
    @Inject(ChatPushCoalescer)
    private readonly coalescer: ChatPushCoalescer,
  ) {
    this.coalescer.setDeliveryHandler((request) => this.deliverCoalescedChatPush(request));
  }

  async resolvePublicConfig(): Promise<{ enabled: boolean; vapidPublicKey: string | null }> {
    const credentials = await this.resolveVapidCredentials();
    if (!credentials) {
      return { enabled: false, vapidPublicKey: null };
    }
    return { enabled: true, vapidPublicKey: credentials.publicKey };
  }

  async resolveVapidCredentials(): Promise<VapidCredentials | null> {
    const env = getEnv();
    const defaultSubject = PushDispatcher.computeSubject(
      env.FELLOW_PUBLIC_URL,
      env.FELLOW_VAPID_SUBJECT,
    );

    if (env.FELLOW_VAPID_PUBLIC_KEY && env.FELLOW_VAPID_PRIVATE_KEY) {
      return {
        publicKey: env.FELLOW_VAPID_PUBLIC_KEY.trim(),
        privateKey: env.FELLOW_VAPID_PRIVATE_KEY.trim(),
        subject: defaultSubject,
      };
    }

    if (this.cachedStoredCredentials) {
      return {
        ...this.cachedStoredCredentials,
        subject: env.FELLOW_VAPID_SUBJECT?.trim() || this.cachedStoredCredentials.subject,
      };
    }

    const masterSecret = env.FELLOW_SECRET_KEY ?? env.SESSION_SECRET;
    let stored = await this.tx.inReadTx(() => this.configRepo.findDefault());

    if (!stored) {
      const generated = this.gateway.generateVapidKeys();
      const encryptedPrivateKey = encryptSecret(generated.privateKey, masterSecret);
      const now = this.clock.now();
      await this.tx.inWriteTx(() =>
        this.configRepo.insertIfAbsent({
          id: PushDispatcher.DEFAULT_CONFIG_ID,
          vapidPublicKey: generated.publicKey,
          vapidPrivateKeyEncrypted: encryptedPrivateKey,
          vapidSubject: defaultSubject,
          createdAt: now,
          updatedAt: now,
        }),
      );
      // 동시 생성 경합 시 먼저 삽입된 레코드를 재조회해 전 인스턴스가 동일한 키 쌍을 사용합니다.
      stored = await this.tx.inReadTx(() => this.configRepo.findDefault());
    }

    if (!stored) {
      return null;
    }

    try {
      const privateKey = decryptSecret(stored.vapidPrivateKeyEncrypted, masterSecret);
      const credentials: VapidCredentials = {
        publicKey: stored.vapidPublicKey,
        privateKey,
        subject: stored.vapidSubject || defaultSubject,
      };
      this.cachedStoredCredentials = credentials;
      return {
        ...credentials,
        subject: env.FELLOW_VAPID_SUBJECT?.trim() || credentials.subject,
      };
    } catch (err: unknown) {
      this.logger.warn(
        `저장된 VAPID 개인키 복호화에 실패해 웹 푸시를 비활성화합니다: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  async dispatchNotificationPush(params: {
    items: ReadonlyArray<{
      userId: string;
      notificationId: string;
      title: string;
      body: string;
      deepLinkPath: string;
    }>;
    priority?: NotificationPriority;
    roomId?: string | null;
    roomPublicId?: string | null;
    tag?: string;
  }): Promise<DispatchChatPushResult> {
    if (params.items.length === 0) {
      return { attempted: 0, delivered: 0, expired: 0, failed: 0 };
    }

    const userIds = Array.from(new Set(params.items.map((item) => item.userId)));
    const prefsByUser = await this.identityFacade.findUserNotificationPrefsByIds(userIds);
    const now = this.clock.now();
    const nowMs = now.getTime();
    const priority = params.priority ?? "normal";

    const eligibleItems = params.items.filter((item) => {
      const prefSnapshot = prefsByUser.get(item.userId);
      if (!prefSnapshot) return false;
      // 승인 요청은 열람 중 여부와 무관하게 즉시 발송해 처리 누락을 막습니다.
      if (
        priority !== "approval" &&
        params.roomId &&
        isUserActivelyViewingRoom(item.userId, params.roomId, nowMs)
      ) {
        return false;
      }
      return NotificationDeliveryPolicy.shouldSendNotificationPush({
        now,
        timezone: prefSnapshot.timezone,
        prefs: prefSnapshot.notificationPrefs,
        priority,
      });
    });

    if (eligibleItems.length === 0) {
      return { attempted: 0, delivered: 0, expired: 0, failed: 0 };
    }

    const eligibleUserIds = Array.from(new Set(eligibleItems.map((item) => item.userId)));
    const [subscriptions, unreadByUser] = await this.tx.inReadTx(async () => {
      const subs = await this.subscriptionRepo.listActiveByUserIds(eligibleUserIds);
      const counts = await Promise.all(
        eligibleUserIds.map(
          async (uid) => [uid, await this.notificationRepo.countUnreadForUser(uid)] as const,
        ),
      );
      return [subs, new Map<string, number>(counts)] as const;
    });

    const subsByUser = PushDispatcher.groupDeliverableByUser(subscriptions);
    const deliveries: Array<{ subscription: PushSubscription; payload: WebPushPayload }> = [];

    for (const item of eligibleItems) {
      const userSubs = subsByUser.get(item.userId);
      if (!userSubs || userSubs.length === 0) continue;
      const payload: WebPushPayload = {
        title: item.title,
        body: item.body,
        tag: params.tag ?? `fellow:notif:${item.notificationId}`,
        deepLinkPath: item.deepLinkPath,
        roomId: params.roomId ?? null,
        roomPublicId: params.roomPublicId ?? null,
        unreadCount: unreadByUser.get(item.userId),
        kind: "notification",
        icon: null,
        silent: false,
        renotify: true,
      };
      for (const subscription of userSubs) {
        deliveries.push({ subscription, payload });
      }
    }

    return this.deliverBatch(deliveries);
  }

  async dispatchChatPush(input: DispatchChatPushInput): Promise<DispatchChatPushResult> {
    if (input.recipients.length === 0) {
      return { attempted: 0, delivered: 0, expired: 0, failed: 0 };
    }

    const userIds = Array.from(new Set(input.recipients.map((r) => r.userId)));
    const prefsByUser = await this.identityFacade.findUserNotificationPrefsByIds(userIds);
    const now = this.clock.now();
    const nowMs = now.getTime();

    for (const recipient of input.recipients) {
      const prefSnapshot = prefsByUser.get(recipient.userId);
      if (!prefSnapshot) continue;
      if (isUserActivelyViewingRoom(recipient.userId, input.roomId, nowMs)) {
        continue;
      }
      const shouldSend = NotificationDeliveryPolicy.shouldSendChatPush({
        now,
        timezone: prefSnapshot.timezone,
        prefs: prefSnapshot.notificationPrefs,
        roomKind: input.roomKind,
        roomNotifyMode: recipient.notifyMode,
        bodyText: input.bodyText,
      });
      if (!shouldSend) continue;

      this.coalescer.enqueue({
        userId: recipient.userId,
        roomId: input.roomId,
        roomPublicId: input.roomPublicId ?? null,
        title: input.title,
        body: input.body,
        deepLinkPath: input.deepLinkPath,
        tag: input.tag,
        unreadCount: input.unreadCountByUser?.get(recipient.userId),
        mobilePushDelaySeconds: prefSnapshot.notificationPrefs.mobilePushDelaySeconds,
      });
    }

    // 실제 HTTP 발송은 ChatPushCoalescer의 버스트·쿨다운·모바일 지연 타이머가 만료될 때 비동기로 수행됩니다.
    return { attempted: 0, delivered: 0, expired: 0, failed: 0 };
  }

  private async deliverCoalescedChatPush(
    request: CoalescedChatPushDeliverRequest,
  ): Promise<void> {
    const subscriptions = await this.tx.inReadTx(() =>
      this.subscriptionRepo.listActiveByUserIds([request.context.userId]),
    );
    const deliverable = PushDispatcher.filterByTarget(subscriptions, request.target);
    if (deliverable.length === 0) return;

    const payload: WebPushPayload = {
      title: request.payload.title,
      body: request.payload.body,
      tag: request.context.tag,
      deepLinkPath: request.context.deepLinkPath,
      roomId: request.context.roomId,
      roomPublicId: request.context.roomPublicId ?? null,
      unreadCount: request.context.unreadCount,
      kind: "chat_message",
      icon: null,
      silent: false,
      renotify: true,
    };

    await this.deliverBatch(deliverable.map((subscription) => ({ subscription, payload })));
  }

  async deliverBatch(
    deliveries: ReadonlyArray<{ subscription: PushSubscription; payload: WebPushPayload }>,
  ): Promise<DispatchChatPushResult> {
    if (deliveries.length === 0) {
      return { attempted: 0, delivered: 0, expired: 0, failed: 0 };
    }

    const vapid = await this.resolveVapidCredentials();
    if (!vapid) {
      return { attempted: 0, delivered: 0, expired: 0, failed: 0 };
    }

    const now = this.clock.now();
    const touched = new Map<string, PushSubscription>();
    let delivered = 0;
    let expired = 0;
    let failed = 0;

    // 외부 푸시 서비스 HTTP 호출은 DB 커넥션을 점유하지 않도록 트랜잭션 바깥에서 병렬 실행합니다.
    const results = await Promise.all(
      deliveries.map(async ({ subscription, payload }) => {
        const res = await this.gateway.send({
          subscription: {
            endpoint: subscription.endpoint,
            p256dh: subscription.p256dh!,
            auth: subscription.auth!,
          },
          payload,
          vapid,
        });
        return { subscription, res };
      }),
    );

    for (const { subscription, res } of results) {
      if (res.ok) {
        subscription.markDelivered(now);
        delivered += 1;
      } else if (res.expired) {
        subscription.markExpired(res.error, now);
        expired += 1;
      } else {
        subscription.markFailure(res.error, now);
        failed += 1;
      }
      touched.set(subscription.id, subscription);
    }

    if (touched.size > 0) {
      await this.tx.inWriteTx(async () => {
        for (const sub of touched.values()) {
          await this.subscriptionRepo.save(sub);
        }
      });
    }

    return {
      attempted: deliveries.length,
      delivered,
      expired,
      failed,
    };
  }

  private static filterByTarget(
    subscriptions: ReadonlyArray<PushSubscription>,
    target: PushDeliveryTarget,
  ): PushSubscription[] {
    return subscriptions.filter((sub) => {
      if (!sub.isDeliverableWebPush()) return false;
      if (target === "desktop") return !sub.isMobileDevice();
      if (target === "mobile") return sub.isMobileDevice();
      return true;
    });
  }

  private static groupDeliverableByUser(
    subscriptions: ReadonlyArray<PushSubscription>,
  ): Map<string, PushSubscription[]> {
    const map = new Map<string, PushSubscription[]>();
    for (const sub of subscriptions) {
      if (!sub.isDeliverableWebPush()) continue;
      const list = map.get(sub.userId) ?? [];
      list.push(sub);
      map.set(sub.userId, list);
    }
    return map;
  }

  private static computeSubject(publicUrl: string, overrideSubject?: string): string {
    const trimmedOverride = overrideSubject?.trim();
    if (trimmedOverride) return trimmedOverride;
    try {
      const parsed = new URL(publicUrl);
      if (parsed.protocol === "https:") {
        return parsed.origin;
      }
    } catch {
      // 잘못된 URL이면 표준 mailto 기본값으로 폴백합니다.
    }
    return PushDispatcher.DEFAULT_SUBJECT;
  }
}
