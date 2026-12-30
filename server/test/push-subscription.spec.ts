import { afterEach, describe, expect, it, vi } from "vitest";
import { resetEnvCacheForTest } from "../src/shared/config/env";
import type { Clock } from "../src/shared/domain/clock";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { BusinessException } from "../src/shared/error/business-exception";
import { DomainRuleViolation } from "../src/shared/domain/domain-rule-violation";
import { decryptSecret, encryptSecret } from "../src/shared/security/secret-box";
import {
  resetPresenceTrackerForTest,
  updateConnectionActivity,
} from "../src/shared/security/presence-tracker";
import type { AuthPrincipal, IdentityFacade, UserNotificationPrefsSnapshot } from "../src/modules/identity";
import type { NotificationRepository } from "../src/modules/notifications/domain/notification/notification.repository";
import { ChatPushCoalescer } from "../src/modules/notifications/application/push/chat-push-coalescer";
import { PushDispatcher } from "../src/modules/notifications/application/push/push-dispatcher";
import { PushService } from "../src/modules/notifications/application/push/push.service";
import type {
  PushConfigRepository,
  StoredPushConfig,
} from "../src/modules/notifications/domain/push/push-config.repository";
import { PushSubscription } from "../src/modules/notifications/domain/push/push-subscription";
import type { PushSubscriptionRepository } from "../src/modules/notifications/domain/push/push-subscription.repository";
import type {
  WebPushGatewayPort,
  WebPushPayload,
  WebPushSendResult,
} from "../src/modules/notifications/domain/push/web-push-gateway.port";
import { WebPushGateway } from "../src/modules/notifications/infrastructure/web-push.gateway";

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

  async upsertByEndpoint(subscription: PushSubscription): Promise<PushSubscription> {
    // PostgreSQL ON CONFLICT (endpoint) DO UPDATE와 동일하게 조회~저장을 원자적으로 처리합니다.
    let existing: PushSubscription | null = null;
    for (const sub of this.items.values()) {
      if (sub.endpoint === subscription.endpoint) {
        existing = sub;
        break;
      }
    }
    if (existing) {
      existing.refresh({
        userId: subscription.userId,
        sessionId: subscription.sessionId,
        provider: subscription.provider,
        p256dh: subscription.p256dh,
        auth: subscription.auth,
        deviceLabel: subscription.deviceLabel,
        now: subscription.updatedAt,
      });
      this.items.set(existing.id, existing);
      return existing;
    }
    this.items.set(subscription.id, subscription);
    return subscription;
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
    vi.useRealTimers();
    resetPresenceTrackerForTest();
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
    const clock = createFakeClock();
    const coalescer = new ChatPushCoalescer(clock);
    const dispatcher = new PushDispatcher(
      createFakeTx(),
      clock,
      configRepo,
      subRepo,
      { countUnreadForUser: async () => 0 } as unknown as NotificationRepository,
      { findUserNotificationPrefsByIds: async () => new Map() } as unknown as IdentityFacade,
      gateway,
      coalescer,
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
    const freshClock = createFakeClock();
    const freshDispatcher = new PushDispatcher(
      createFakeTx(),
      freshClock,
      existingConfigRepo,
      subRepo,
      { countUnreadForUser: async () => 0 } as unknown as NotificationRepository,
      { findUserNotificationPrefsByIds: async () => new Map() } as unknown as IdentityFacade,
      gateway,
      new ChatPushCoalescer(freshClock),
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
    vi.useFakeTimers();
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
            mobilePushDelaySeconds: 15,
          },
        },
      ],
    ]);

    const clock = createFakeClock();
    const coalescer = new ChatPushCoalescer(clock);
    const dispatcher = new PushDispatcher(
      createFakeTx(),
      clock,
      new InMemoryPushConfigRepo(),
      subRepo,
      { countUnreadForUser: async () => 3 } as unknown as NotificationRepository,
      { findUserNotificationPrefsByIds: async () => prefsMap } as unknown as IdentityFacade,
      gateway,
      coalescer,
    );

    await dispatcher.dispatchChatPush({
      recipients: [{ userId: "user-1", notifyMode: "mentions" }],
      roomKind: "user_dm",
      bodyText: "안녕하세요",
      title: "테스트 사용자",
      body: "안녕하세요",
      deepLinkPath: "/messages/abc123def456",
      roomId: "room-1",
      roomPublicId: "abc123def456",
      tag: "cowork:room:room-1",
      unreadCountByUser: new Map([["user-1", 2]]),
    });
    await vi.advanceTimersByTimeAsync(ChatPushCoalescer.BURST_DEBOUNCE_MS);

    expect(gateway.send).toHaveBeenCalledTimes(3);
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
    coalescer.onModuleDestroy();
  });

  it("Web Push 엔드포인트는 https 전용 · userinfo 금지 · SSRF 차단 및 동시 upsert 안전성을 보장한다", async () => {
    // 도메인 계층에서 http: 및 userinfo URL 차단
    expect(() => makeSub("sub-http", "user-1", "http://push.example.test/sub")).toThrow(
      DomainRuleViolation,
    );
    expect(() =>
      makeSub("sub-auth", "user-1", "https://user:pass@push.example.test/sub"),
    ).toThrow(DomainRuleViolation);

    process.env.COWORK_VAPID_PUBLIC_KEY = "env-vapid-pub";
    process.env.COWORK_VAPID_PRIVATE_KEY = "env-vapid-priv";
    process.env.COWORK_VAPID_SUBJECT = "mailto:ops@example.test";
    resetEnvCacheForTest();

    const subRepo = new InMemoryPushSubscriptionRepo();
    const sentPayloads: WebPushPayload[] = [];
    const gateway: WebPushGatewayPort = {
      generateVapidKeys: () => ({ publicKey: "unused", privateKey: "unused" }),
      send: vi.fn(async ({ payload }) => {
        sentPayloads.push(payload);
        return { ok: true as const };
      }),
    };
    const svcClock = createFakeClock();
    const dispatcher = new PushDispatcher(
      createFakeTx(),
      svcClock,
      new InMemoryPushConfigRepo(),
      subRepo,
      { countUnreadForUser: async () => 0 } as unknown as NotificationRepository,
      { findUserNotificationPrefsByIds: async () => new Map() } as unknown as IdentityFacade,
      gateway,
      new ChatPushCoalescer(svcClock),
    );
    const service = new PushService(createFakeTx(), createFakeClock(), subRepo, dispatcher);
    const principal: AuthPrincipal = {
      userId: "user-1",
      email: "user@example.test",
      displayName: "테스터",
      role: "member",
      authType: "session",
      sessionId: "sess-1",
      scopes: [],
      allowedProjectIds: null,
    };

    // 사설·루프백·메타데이터 주소 등록 차단
    for (const blocked of [
      "http://push.example.test/sub",
      "https://localhost/push",
      "https://127.0.0.1/push",
      "https://169.254.169.254/latest/meta-data",
      "https://10.0.0.1/push",
    ]) {
      await expect(
        service.upsertSubscription(principal, {
          provider: "web_push",
          endpoint: blocked,
          p256dh: "fake-p256dh",
          auth: "fake-auth",
        }),
      ).rejects.toBeInstanceOf(BusinessException);
    }

    // 동일 endpoint 동시 등록 시 단일 행으로 수렴하며 id가 유지된다
    const [first, second] = await Promise.all([
      service.upsertSubscription(principal, {
        provider: "web_push",
        endpoint: "https://push.example.test/same-endpoint",
        p256dh: "key-1",
        auth: "auth-1",
        deviceLabel: "탭 1",
      }),
      service.upsertSubscription(principal, {
        provider: "web_push",
        endpoint: "https://push.example.test/same-endpoint",
        p256dh: "key-2",
        auth: "auth-2",
        deviceLabel: "탭 2",
      }),
    ]);
    expect(second.id).toBe(first.id);
    expect((await service.listSubscriptions(principal)).items).toHaveLength(1);

    // 테스트 발송 딥링크는 /account/notifications 경로를 사용한다
    await service.sendTest(principal, {});
    expect(sentPayloads).toHaveLength(1);
    expect(sentPayloads[0]!.deepLinkPath).toBe("/account/notifications");

    // WebPushGateway 발송 직전 SSRF 재검증 차단
    const realGateway = new WebPushGateway();
    for (const blocked of ["http://push.example.test/sub", "https://127.0.0.1/push"]) {
      const blockedRes = await realGateway.send({
        subscription: { endpoint: blocked, p256dh: "k", auth: "a" },
        payload: sentPayloads[0]!,
        vapid: { publicKey: "pub", privateKey: "priv", subject: "mailto:ops@example.test" },
      });
      expect(blockedRes.ok).toBe(false);
      if (!blockedRes.ok) {
        expect(blockedRes.expired).toBe(false);
        expect(blockedRes.statusCode).toBeNull();
      }
    }
  });

  it("같은 방 연타는 2초 묶음·10초 쿨다운 후 Trailing 1회만 보내고 다른 방은 즉시 버스트 발송한다", async () => {
    vi.useFakeTimers();
    process.env.COWORK_VAPID_PUBLIC_KEY = "env-vapid-pub";
    process.env.COWORK_VAPID_PRIVATE_KEY = "env-vapid-priv";
    process.env.COWORK_VAPID_SUBJECT = "mailto:ops@example.test";
    resetEnvCacheForTest();

    let currentMs = FIXED_NOW.getTime();
    const clock: Clock = { now: () => new Date(currentMs) };
    const subRepo = new InMemoryPushSubscriptionRepo();
    await subRepo.save(makeSub("sub-1", "user-1", "https://push.example.test/cooldown-1"));
    const sentPayloads: WebPushPayload[] = [];
    const gateway: WebPushGatewayPort = {
      generateVapidKeys: () => ({ publicKey: "unused", privateKey: "unused" }),
      send: vi.fn(async ({ payload }) => {
        sentPayloads.push(payload);
        return { ok: true as const };
      }),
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
            soundEnabled: true,
            keywords: [],
            mobilePushDelaySeconds: 15,
          },
        },
      ],
    ]);

    const coalescer = new ChatPushCoalescer(clock);
    const dispatcher = new PushDispatcher(
      createFakeTx(),
      clock,
      new InMemoryPushConfigRepo(),
      subRepo,
      { countUnreadForUser: async () => 1 } as unknown as NotificationRepository,
      { findUserNotificationPrefsByIds: async () => prefsMap } as unknown as IdentityFacade,
      gateway,
      coalescer,
    );

    const sendToRoom = (roomId: string, body: string) =>
      dispatcher.dispatchChatPush({
        recipients: [{ userId: "user-1", notifyMode: "mentions" }],
        roomKind: "user_dm",
        bodyText: body,
        title: "테스트 사용자",
        body,
        deepLinkPath: `/messages/${roomId}`,
        roomId,
        tag: `cowork:room:${roomId}`,
      });

    await sendToRoom("room-a", "첫 메시지");
    await sendToRoom("room-b", "다른 방 메시지");
    currentMs += 2_000;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sentPayloads).toHaveLength(2);

    // 쿨다운 중 room-a 연속 메시지는 즉시 전송되지 않고 만료 시 Trailing 1회로 묶인다.
    currentMs += 3_000;
    await sendToRoom("room-a", "쿨다운 중 1");
    currentMs += 2_000;
    await sendToRoom("room-a", "쿨다운 중 2");
    await vi.advanceTimersByTimeAsync(4_999);
    expect(sentPayloads).toHaveLength(2);

    currentMs += 5_000;
    await vi.advanceTimersByTimeAsync(5_001);
    expect(sentPayloads).toHaveLength(3);
    expect(sentPayloads.map((p) => ({ tag: p.tag, silent: p.silent, renotify: p.renotify, title: p.title }))).toEqual([
      { tag: "cowork:room:room-a", silent: false, renotify: true, title: "테스트 사용자" },
      { tag: "cowork:room:room-b", silent: false, renotify: true, title: "테스트 사용자" },
      { tag: "cowork:room:room-a", silent: false, renotify: true, title: "테스트 사용자 (2)" },
    ]);
    expect(sentPayloads[2]!.body).toBe("쿨다운 중 1 / 쿨다운 중 2");
    coalescer.onModuleDestroy();
  });

  it("PushSubscription.isMobileDevice()를 판별하고 활성 열람 시 일반 멘션은 억제·승인 요청은 즉시 발송한다", async () => {
    process.env.COWORK_VAPID_PUBLIC_KEY = "env-vapid-pub";
    process.env.COWORK_VAPID_PRIVATE_KEY = "env-vapid-priv";
    process.env.COWORK_VAPID_SUBJECT = "mailto:ops@example.test";
    resetEnvCacheForTest();

    const makeLabeled = (id: string, provider: "web_push" | "fcm" | "apns", deviceLabel: string) =>
      PushSubscription.create({
        id,
        userId: "user-1",
        sessionId: "sess-1",
        provider,
        endpoint: provider === "web_push" ? `https://push.example.test/${id}` : `${provider}-${id}`,
        p256dh: provider === "web_push" ? "fake-p256dh" : null,
        auth: provider === "web_push" ? "fake-auth" : null,
        deviceLabel,
        now: FIXED_NOW,
      });

    expect(makeLabeled("d1", "web_push", "Chrome · Windows").isMobileDevice()).toBe(false);
    expect(makeLabeled("d2", "web_push", "Safari · macOS").isMobileDevice()).toBe(false);
    expect(makeLabeled("m1", "web_push", "Chrome · Android").isMobileDevice()).toBe(true);
    expect(makeLabeled("m2", "web_push", "Safari · iOS").isMobileDevice()).toBe(true);
    expect(makeLabeled("m3", "web_push", "iPhone PWA").isMobileDevice()).toBe(true);
    expect(makeLabeled("m4", "web_push", "iPad").isMobileDevice()).toBe(true);
    expect(makeLabeled("m5", "fcm", "Desktop Label").isMobileDevice()).toBe(true);
    expect(makeLabeled("m6", "apns", "Desktop Label").isMobileDevice()).toBe(true);

    const subRepo = new InMemoryPushSubscriptionRepo();
    await subRepo.save(makeLabeled("sub-pc", "web_push", "Chrome · Windows"));
    const sentPayloads: WebPushPayload[] = [];
    const gateway: WebPushGatewayPort = {
      generateVapidKeys: () => ({ publicKey: "unused", privateKey: "unused" }),
      send: vi.fn(async ({ payload }) => {
        sentPayloads.push(payload);
        return { ok: true as const };
      }),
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
            keywords: [],
            mobilePushDelaySeconds: 15,
          },
        },
      ],
    ]);
    const clock = createFakeClock();
    const dispatcher = new PushDispatcher(
      createFakeTx(),
      clock,
      new InMemoryPushConfigRepo(),
      subRepo,
      { countUnreadForUser: async () => 1 } as unknown as NotificationRepository,
      { findUserNotificationPrefsByIds: async () => prefsMap } as unknown as IdentityFacade,
      gateway,
      new ChatPushCoalescer(clock),
    );

    updateConnectionActivity({
      connectionId: "conn-1",
      userId: "user-1",
      deviceKind: "desktop",
      viewingRoomId: "room-active",
      active: true,
      nowMs: FIXED_NOW.getTime(),
    });

    const normalMention = await dispatcher.dispatchNotificationPush({
      items: [
        {
          userId: "user-1",
          notificationId: "notif-1",
          title: "멘션",
          body: "확인 부탁",
          deepLinkPath: "/messages/room-active",
        },
      ],
      priority: "normal",
      roomId: "room-active",
    });
    expect(normalMention.attempted).toBe(0);

    const approval = await dispatcher.dispatchNotificationPush({
      items: [
        {
          userId: "user-1",
          notificationId: "notif-2",
          title: "에이전트 쓰기 승인 요청",
          body: "승인이 필요합니다",
          deepLinkPath: "/messages/room-active",
        },
      ],
      priority: "approval",
      roomId: "room-active",
    });
    expect(approval.delivered).toBe(1);
    expect(sentPayloads).toHaveLength(1);
    expect(sentPayloads[0]!.title).toBe("에이전트 쓰기 승인 요청");
  });
});
