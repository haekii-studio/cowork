import { afterEach, describe, expect, it, vi } from "vitest";
import { resetEnvCacheForTest } from "../src/shared/config/env";
import type { Clock } from "../src/shared/domain/clock";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { decryptSecret, encryptSecret } from "../src/shared/security/secret-box";
import type { IdentityFacade, UserNotificationPrefsSnapshot } from "../src/modules/identity";
import type { NotificationRepository } from "../src/modules/notifications/domain/notification/notification.repository";
import { PushDispatcher } from "../src/modules/notifications/application/push/push-dispatcher";
import type {
  PushConfigRepository,
  StoredPushConfig,
} from "../src/modules/notifications/domain/push/push-config.repository";
import { PushSubscription } from "../src/modules/notifications/domain/push/push-subscription";
import type { PushSubscriptionRepository } from "../src/modules/notifications/domain/push/push-subscription.repository";
import type {
  WebPushGatewayPort,
  WebPushSendResult,
} from "../src/modules/notifications/domain/push/web-push-gateway.port";

const FIXED_NOW = new Date("2026-01-07T02:00:00Z"); // 수요일 11:00 KST (업무 시간)
const TEST_MASTER_SECRET = "test-master-secret-value-at-least-32-chars";

function createFakeClock(now = FIXED_NOW): Clock {
  return { now: () => now };
}

function createFakeTx(): TxManager {
  return {
    current: () => {
      throw new Error("not used in unit test");
    },
    inReadTx: <T>(fn: () => Promise<T>) => fn(),
    inWriteTx: <T>(fn: () => Promise<T>) => fn(),
  } as unknown as TxManager;
}

class InMemoryPushConfigRepo implements PushConfigRepository {
  stored: StoredPushConfig | null = null;
  insertCount = 0;

  async findDefault(): Promise<StoredPushConfig | null> {
    return this.stored;
  }

  async insertIfAbsent(config: StoredPushConfig): Promise<void> {
    this.insertCount += 1;
    if (!this.stored) {
      this.stored = config;
    }
  }
}

class InMemoryPushSubscriptionRepo implements PushSubscriptionRepository {
  private readonly items = new Map<string, PushSubscription>();

  async findByIdForUser(id: string, userId: string): Promise<PushSubscription | null> {
    const sub = this.items.get(id);
    return sub && sub.userId === userId ? sub : null;
  }

  async findByEndpoint(endpoint: string): Promise<PushSubscription | null> {
    for (const sub of this.items.values()) {
      if (sub.endpoint === endpoint) return sub;
    }
    return null;
  }

  async listByUser(userId: string): Promise<PushSubscription[]> {
    return [...this.items.values()].filter((sub) => sub.userId === userId);
  }

  async listActiveByUserIds(userIds: ReadonlyArray<string>): Promise<PushSubscription[]> {
    const set = new Set(userIds);
    return [...this.items.values()].filter((sub) => set.has(sub.userId) && sub.status === "active");
  }

  async save(subscription: PushSubscription): Promise<void> {
    this.items.set(subscription.id, subscription);
  }

  async revokeBySession(userId: string, sessionId: string | null, now: Date): Promise<number> {
    let count = 0;
    for (const sub of this.items.values()) {
      if (sub.userId !== userId || sub.status !== "active") continue;
      if (sessionId && sub.sessionId !== sessionId) continue;
      sub.revoke(now);
      count += 1;
    }
    return count;
  }
}

function makeSub(id: string, userId = "user-1", endpoint = `https://push.example.test/${id}`): PushSubscription {
  return PushSubscription.create({
    id,
    userId,
    sessionId: "sess-1",
    provider: "web_push",
    endpoint,
    p256dh: "fake-p256dh-key",
    auth: "fake-auth-key",
    deviceLabel: "테스트 브라우저",
    now: FIXED_NOW,
  });
}

describe("PushSubscription 수명주기 및 PushDispatcher", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    resetEnvCacheForTest();
  });

  it("구독 생성, 실패 누적 5회 자동 만료, 재동기화 자동 복구, 해지 수명주기를 검증한다", () => {
    const sub = makeSub("sub-1");
    expect(sub.status).toBe("active");
    expect(sub.failureCount).toBe(0);

    // 4회 연속 실패 시에는 active 유지
    for (let i = 1; i <= 4; i++) {
      sub.markFailure(`err-${i}`, FIXED_NOW);
      expect(sub.failureCount).toBe(i);
      expect(sub.status).toBe("active");
    }

    // 5회째 실패 시 expired 전환
    sub.markFailure("err-5", FIXED_NOW);
    expect(sub.failureCount).toBe(5);
    expect(sub.status).toBe("expired");
    expect(sub.lastError).toBe("err-5");

    // 재동기화(refresh) 시 active 자동 복구 및 실패 카운트 초기화
    const later = new Date("2026-01-08T02:00:00Z");
    sub.refresh({
      userId: "user-2",
      sessionId: "sess-2",
      p256dh: "renewed-p256dh",
      auth: "renewed-auth",
      deviceLabel: "재등록 브라우저",
      now: later,
    });
    expect(sub.userId).toBe("user-2");
    expect(sub.sessionId).toBe("sess-2");
    expect(sub.status).toBe("active");
    expect(sub.failureCount).toBe(0);
    expect(sub.lastError).toBeNull();
    expect(sub.lastSeenAt).toEqual(later);

    // 404/410 즉시 만료 및 수동 해지
    sub.markExpired("[410] Gone", later);
    expect(sub.status).toBe("expired");
    sub.revoke(later);
    expect(sub.status).toBe("revoked");
  });

  it("VAPID 키 미설정 시 최초 1회 생성해 SecretBox로 암호화 저장하고 복호화해 재사용한다", async () => {
    delete process.env.COWORK_VAPID_PUBLIC_KEY;
    delete process.env.COWORK_VAPID_PRIVATE_KEY;
    delete process.env.COWORK_VAPID_SUBJECT;
    process.env.COWORK_SECRET_KEY = TEST_MASTER_SECRET;
    process.env.COWORK_PUBLIC_URL = "https://cowork.example.test";
    resetEnvCacheForTest();

    const configRepo = new InMemoryPushConfigRepo();
    const subRepo = new InMemoryPushSubscriptionRepo();
    const gateway: WebPushGatewayPort = {
      generateVapidKeys: vi.fn(() => ({
        publicKey: "fake-vapid-public-key",
        privateKey: "fake-vapid-private-key",
      })),
      send: vi.fn(async () => ({ ok: true as const })),
    };
    const dispatcher = new PushDispatcher(
      createFakeTx(),
      createFakeClock(),
      configRepo,
      subRepo,
      { countUnreadForUser: async () => 0 } as unknown as NotificationRepository,
      { findUserNotificationPrefsByIds: async () => new Map() } as unknown as IdentityFacade,
      gateway,
    );

    const first = await dispatcher.resolveVapidCredentials();
    const second = await dispatcher.resolveVapidCredentials();

    expect(first).toEqual({
      publicKey: "fake-vapid-public-key",
      privateKey: "fake-vapid-private-key",
      subject: "https://cowork.example.test",
    });
    expect(second).toEqual(first);
    expect(configRepo.insertCount).toBe(1);
    expect(configRepo.stored).not.toBeNull();
    expect(configRepo.stored!.vapidPrivateKeyEncrypted).not.toBe("fake-vapid-private-key");
    expect(decryptSecret(configRepo.stored!.vapidPrivateKeyEncrypted, TEST_MASTER_SECRET)).toBe(
      "fake-vapid-private-key",
    );

    // 기존 저장 레코드가 이미 있는 새 인스턴스는 새 키를 생성하지 않고 복호화해 재사용한다
    const roundTripped = encryptSecret("existing-private-key", TEST_MASTER_SECRET);
    const existingConfigRepo = new InMemoryPushConfigRepo();
    existingConfigRepo.stored = {
      id: "default",
      vapidPublicKey: "existing-public-key",
      vapidPrivateKeyEncrypted: roundTripped,
      vapidSubject: "mailto:noreply@cowork.local",
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW,
    };
    const freshDispatcher = new PushDispatcher(
      createFakeTx(),
      createFakeClock(),
      existingConfigRepo,
      subRepo,
      { countUnreadForUser: async () => 0 } as unknown as NotificationRepository,
      { findUserNotificationPrefsByIds: async () => new Map() } as unknown as IdentityFacade,
      gateway,
    );
    const loaded = await freshDispatcher.resolveVapidCredentials();
    expect(loaded).toEqual({
      publicKey: "existing-public-key",
      privateKey: "existing-private-key",
      subject: "mailto:noreply@cowork.local",
    });
    expect(gateway.generateVapidKeys).toHaveBeenCalledTimes(1);
  });

  it("404/410 응답 시 즉시 만료, 일반 오류 시 실패 누적, 성공 시 초기화한다", async () => {
    process.env.COWORK_VAPID_PUBLIC_KEY = "env-vapid-pub";
    process.env.COWORK_VAPID_PRIVATE_KEY = "env-vapid-priv";
    process.env.COWORK_VAPID_SUBJECT = "mailto:ops@example.test";
    resetEnvCacheForTest();

    const subOk = makeSub("sub-ok");
    subOk.markFailure("previous-glitch", FIXED_NOW);
    const subGone = makeSub("sub-gone");
    const subFail = makeSub("sub-fail");

    const subRepo = new InMemoryPushSubscriptionRepo();
    await subRepo.save(subOk);
    await subRepo.save(subGone);
    await subRepo.save(subFail);

    const resultsByEndpoint = new Map<string, WebPushSendResult>([
      [subOk.endpoint, { ok: true }],
      [subGone.endpoint, { ok: false, expired: true, statusCode: 410, error: "[410] Gone" }],
      [subFail.endpoint, { ok: false, expired: false, statusCode: 500, error: "[500] Boom" }],
    ]);

    const gateway: WebPushGatewayPort = {
      generateVapidKeys: () => ({ publicKey: "unused", privateKey: "unused" }),
      send: vi.fn(async ({ subscription }) => resultsByEndpoint.get(subscription.endpoint)!),
    };

    const prefsMap = new Map<string, UserNotificationPrefsSnapshot>([
      [
        "user-1",
        {
          timezone: "Asia/Seoul (UTC+9)",
          notificationPrefs: {
            globalLevel: "mentions",
            dndEnabled: false,
            dndStart: "19:00",
            dndEnd: "09:00",
            dndWeekends: false,
            pushEnabled: true,
            emailDigestEnabled: false,
            approvalPriorityEnabled: true,
            soundEnabled: false,
            keywords: ["장애"],
          },
        },
      ],
    ]);

    const dispatcher = new PushDispatcher(
      createFakeTx(),
      createFakeClock(),
      new InMemoryPushConfigRepo(),
      subRepo,
      { countUnreadForUser: async () => 3 } as unknown as NotificationRepository,
      { findUserNotificationPrefsByIds: async () => prefsMap } as unknown as IdentityFacade,
      gateway,
    );

    const summary = await dispatcher.dispatchChatPush({
      recipients: [{ userId: "user-1", notifyMode: "mentions" }],
      roomKind: "user_dm",
      bodyText: "안녕하세요",
      title: "테스트 사용자",
      body: "안녕하세요",
      deepLinkPath: "/messages/abc123def456",
      roomId: "room-1",
      roomPublicId: "abc123def456",
      tag: "cowork:msg:msg-1",
      unreadCountByUser: new Map([["user-1", 2]]),
    });

    expect(summary).toEqual({
      attempted: 3,
      delivered: 1,
      expired: 1,
      failed: 1,
    });
    expect(subOk.status).toBe("active");
    expect(subOk.failureCount).toBe(0);
    expect(subOk.lastPushedAt).toEqual(FIXED_NOW);
    expect(subGone.status).toBe("expired");
    expect(subFail.status).toBe("active");
    expect(subFail.failureCount).toBe(1);
    expect(subFail.lastError).toBe("[500] Boom");

    // 세션 폐기 시 해당 세션에 묶인 active 구독만 revoked 된다
    const revokedCount = await subRepo.revokeBySession("user-1", "sess-1", FIXED_NOW);
    expect(revokedCount).toBe(2);
    expect(subOk.status).toBe("revoked");
    expect(subFail.status).toBe("revoked");
    expect(subGone.status).toBe("expired");
  });
});
