import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import type { AuthPrincipal } from "../../../identity";
import { PushSubscription } from "../../domain/push/push-subscription";
import {
  PUSH_SUBSCRIPTION_REPOSITORY_TOKEN,
  type PushSubscriptionRepository,
} from "../../domain/push/push-subscription.repository";
import type {
  PushConfigView,
  PushSubscriptionListView,
  PushSubscriptionView,
  PushTestResultView,
  RevokePushSubscriptionView,
} from "../notification.views";
import { PushDispatcher } from "./push-dispatcher";
import type {
  SendTestPushRequest,
  UnsubscribePushRequest,
  UpsertPushSubscriptionRequest,
} from "./push.requests";

@Injectable()
export class PushService {
  private static readonly UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  constructor(
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(PUSH_SUBSCRIPTION_REPOSITORY_TOKEN)
    private readonly repo: PushSubscriptionRepository,
    @Inject(PushDispatcher)
    private readonly dispatcher: PushDispatcher,
  ) {}

  getConfig(): Promise<PushConfigView> {
    return this.dispatcher.resolvePublicConfig();
  }

  async listSubscriptions(principal: AuthPrincipal): Promise<PushSubscriptionListView> {
    const items = await this.tx.inReadTx(() => this.repo.listByUser(principal.userId));
    return {
      items: items.map((item) => PushService.toView(item)),
    };
  }

  async upsertSubscription(
    principal: AuthPrincipal,
    body: UpsertPushSubscriptionRequest,
  ): Promise<PushSubscriptionView> {
    const now = this.clock.now();
    const saved = await this.tx.inWriteTx(async () => {
      const existing = await this.repo.findByEndpoint(body.endpoint.trim());
      if (existing) {
        existing.refresh({
          userId: principal.userId,
          sessionId: principal.sessionId ?? null,
          provider: body.provider,
          p256dh: body.p256dh ?? null,
          auth: body.auth ?? null,
          deviceLabel: body.deviceLabel,
          now,
        });
        await this.repo.save(existing);
        return existing;
      }

      const created = PushSubscription.create({
        id: crypto.randomUUID(),
        userId: principal.userId,
        sessionId: principal.sessionId ?? null,
        provider: body.provider,
        endpoint: body.endpoint,
        p256dh: body.p256dh ?? null,
        auth: body.auth ?? null,
        deviceLabel: body.deviceLabel,
        now,
      });
      await this.repo.save(created);
      return created;
    });

    return PushService.toView(saved);
  }

  async revokeById(principal: AuthPrincipal, id: string): Promise<RevokePushSubscriptionView> {
    if (!PushService.UUID_REGEX.test(id)) {
      return { revoked: false };
    }
    const now = this.clock.now();
    const revoked = await this.tx.inWriteTx(async () => {
      const existing = await this.repo.findByIdForUser(id, principal.userId);
      if (!existing || existing.status === "revoked") {
        return false;
      }
      existing.revoke(now);
      await this.repo.save(existing);
      return true;
    });
    return { revoked };
  }

  async unsubscribeByEndpoint(
    principal: AuthPrincipal,
    body: UnsubscribePushRequest,
  ): Promise<RevokePushSubscriptionView> {
    const now = this.clock.now();
    const revoked = await this.tx.inWriteTx(async () => {
      const existing = await this.repo.findByEndpoint(body.endpoint.trim());
      if (!existing || existing.userId !== principal.userId || existing.status === "revoked") {
        return false;
      }
      existing.revoke(now);
      await this.repo.save(existing);
      return true;
    });
    return { revoked };
  }

  async sendTest(
    principal: AuthPrincipal,
    body: SendTestPushRequest,
  ): Promise<PushTestResultView> {
    const targets = await this.tx.inReadTx(async () => {
      if (body.subscriptionId) {
        const sub = await this.repo.findByIdForUser(body.subscriptionId, principal.userId);
        return sub && sub.isDeliverableWebPush() ? [sub] : [];
      }
      const list = await this.repo.listActiveByUserIds([principal.userId]);
      return list.filter((sub) => sub.isDeliverableWebPush());
    });

    if (targets.length === 0) {
      return { attempted: 0, delivered: 0, expired: 0, failed: 0 };
    }

    const now = this.clock.now();
    return this.dispatcher.deliverBatch(
      targets.map((subscription) => ({
        subscription,
        payload: {
          title: "Cowork 테스트 알림",
          body: "웹 푸시 알림이 정상적으로 연결되었습니다.",
          tag: `cowork:push-test:${now.getTime()}`,
          deepLinkPath: "/settings",
          kind: "test",
          icon: null,
        },
      })),
    );
  }

  private static toView(item: PushSubscription): PushSubscriptionView {
    return {
      id: item.id,
      provider: item.provider,
      endpoint: item.endpoint,
      deviceLabel: item.deviceLabel,
      status: item.status,
      failureCount: item.failureCount,
      lastError: item.lastError,
      lastSeenAt: item.lastSeenAt.toISOString(),
      lastPushedAt: item.lastPushedAt ? item.lastPushedAt.toISOString() : null,
      createdAt: item.createdAt.toISOString(),
    };
  }
}
