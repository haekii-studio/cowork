import { afterEach, describe, expect, it, vi } from "vitest";
import type { Clock } from "../src/shared/domain/clock";
import {
  clearConnectionActivity,
  emitUserRoomAcknowledged,
  resetPresenceTrackerForTest,
  updateConnectionActivity,
} from "../src/shared/security/presence-tracker";
import {
  ChatPushCoalescer,
  type CoalescedChatPushDeliverRequest,
} from "../src/modules/notifications/application/push/chat-push-coalescer";

function createControllableClock(initialMs: number): { clock: Clock; advance: (ms: number) => void } {
  let currentMs = initialMs;
  return {
    clock: { now: () => new Date(currentMs) },
    advance: (ms: number) => {
      currentMs += ms;
      vi.advanceTimersByTime(ms);
    },
  };
}

function makeEntry(overrides: Partial<{
  userId: string;
  roomId: string;
  title: string;
  body: string;
  mobilePushDelaySeconds: 0 | 15 | 30 | 60;
}> = {}) {
  const roomId = overrides.roomId ?? "room-1";
  return {
    userId: overrides.userId ?? "user-1",
    roomId,
    roomPublicId: "pub-1",
    title: overrides.title ?? "발신자",
    body: overrides.body ?? "메시지",
    deepLinkPath: `/messages/${roomId}`,
    tag: `fellow:room:${roomId}`,
    mobilePushDelaySeconds: overrides.mobilePushDelaySeconds ?? 15,
  };
}

describe("ChatPushCoalescer", () => {
  afterEach(() => {
    vi.useRealTimers();
    resetPresenceTrackerForTest();
  });

  it("2초 내 연타 3건을 단일 요약 1회로 묶고, 10초 쿨다운 중 메시지는 만료 시 Trailing 1회 발송한다", async () => {
    vi.useFakeTimers();
    const { clock, advance } = createControllableClock(10_000);
    const delivered: CoalescedChatPushDeliverRequest[] = [];
    const coalescer = new ChatPushCoalescer(clock);
    coalescer.onModuleInit();
    coalescer.setDeliveryHandler(async (req) => {
      delivered.push(req);
    });

    coalescer.enqueue(makeEntry({ body: "첫번째" }));
    advance(1_000);
    coalescer.enqueue(makeEntry({ body: "잠시만요" }));
    advance(1_000);
    coalescer.enqueue(makeEntry({ body: "확인 부탁드려요" }));

    // 디바운스 재설정 직후에는 아직 발송되지 않는다.
    advance(1_999);
    expect(delivered).toHaveLength(0);

    // 4초 상한 도달 시점에 3건을 1회 요약 발송한다.
    advance(1);
    await Promise.resolve();
    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toMatchObject({
      target: "all",
      payload: { title: "발신자 (3)", body: "잠시만요 / 확인 부탁드려요" },
    });

    // 10초 쿨다운 중 도착한 메시지는 즉시 발송하지 않는다.
    advance(2_000);
    coalescer.enqueue(makeEntry({ body: "추가1" }));
    advance(3_000);
    coalescer.enqueue(makeEntry({ body: "추가2" }));
    advance(4_999);
    await Promise.resolve();
    expect(delivered).toHaveLength(1);

    // 쿨다운 만료 시 Trailing 1회 요약 발송
    advance(1);
    await Promise.resolve();
    expect(delivered).toHaveLength(2);
    expect(delivered[1]).toMatchObject({
      target: "all",
      payload: { title: "발신자 (2)", body: "추가1 / 추가2" },
    });

    coalescer.onModuleDestroy();
  });

  it("4초 상한을 넘겨 계속 연타해도 최초 도착 4초 후 강제 플러시한다", async () => {
    vi.useFakeTimers();
    const { clock, advance } = createControllableClock(10_000);
    const delivered: CoalescedChatPushDeliverRequest[] = [];
    const coalescer = new ChatPushCoalescer(clock);
    coalescer.setDeliveryHandler(async (req) => {
      delivered.push(req);
    });

    coalescer.enqueue(makeEntry({ body: "m1" }));
    advance(1_500);
    coalescer.enqueue(makeEntry({ body: "m2" }));
    advance(1_500);
    coalescer.enqueue(makeEntry({ body: "m3" }));
    advance(999);
    expect(delivered).toHaveLength(0);

    advance(1);
    await Promise.resolve();
    expect(delivered).toHaveLength(1);
    expect(delivered[0]!.payload.title).toBe("발신자 (3)");

    coalescer.onModuleDestroy();
  });

  it("대기 중 방 확인 이벤트가 발생하면 버스트와 모바일 지연을 모두 취소한다", async () => {
    vi.useFakeTimers();
    const { clock, advance } = createControllableClock(10_000);
    const delivered: CoalescedChatPushDeliverRequest[] = [];
    const coalescer = new ChatPushCoalescer(clock);
    coalescer.onModuleInit();
    coalescer.setDeliveryHandler(async (req) => {
      delivered.push(req);
    });

    coalescer.enqueue(makeEntry({ body: "놓칠 뻔한 알림" }));
    advance(1_000);
    emitUserRoomAcknowledged("user-1", "room-1");
    advance(20_000);
    await Promise.resolve();
    expect(delivered).toHaveLength(0);

    coalescer.onModuleDestroy();
  });

  it("PC 활성 시 모바일 푸시를 15초 지연하고, 지연 중 확인하면 취소·미확인 시 만료 발송한다", async () => {
    vi.useFakeTimers();
    const startMs = 100_000;
    const { clock, advance } = createControllableClock(startMs);
    const delivered: CoalescedChatPushDeliverRequest[] = [];
    const coalescer = new ChatPushCoalescer(clock);
    coalescer.onModuleInit();
    coalescer.setDeliveryHandler(async (req) => {
      delivered.push(req);
    });

    // PC에서 room-other를 활발히 보고 있음
    updateConnectionActivity({
      connectionId: "desktop-1",
      userId: "user-1",
      deviceKind: "desktop",
      viewingRoomId: "room-other",
      active: true,
      nowMs: startMs,
    });

    // 시나리오 A: 15초 만료 전 room-1 확인 -> 모바일 취소
    coalescer.enqueue(makeEntry({ roomId: "room-1", body: "다른 방 메시지" }));
    advance(2_000);
    await Promise.resolve();
    expect(delivered).toHaveLength(1);
    expect(delivered[0]!.target).toBe("desktop");

    advance(5_000);
    emitUserRoomAcknowledged("user-1", "room-1");
    advance(20_000);
    await Promise.resolve();
    expect(delivered).toHaveLength(1);

    // 시나리오 B: 15초 동안 미확인 -> 모바일 발송
    updateConnectionActivity({
      connectionId: "desktop-1",
      userId: "user-1",
      deviceKind: "desktop",
      viewingRoomId: "room-other",
      active: true,
      nowMs: clock.now().getTime(),
    });
    coalescer.enqueue(makeEntry({ roomId: "room-2", body: "미확인 메시지" }));
    advance(2_000);
    await Promise.resolve();
    expect(delivered).toHaveLength(2);
    expect(delivered[1]).toMatchObject({
      target: "desktop",
      context: { roomId: "room-2" },
    });

    advance(14_999);
    await Promise.resolve();
    expect(delivered).toHaveLength(2);

    advance(1);
    await Promise.resolve();
    expect(delivered).toHaveLength(3);
    expect(delivered[2]).toMatchObject({
      target: "mobile",
      context: { roomId: "room-2" },
      payload: { title: "발신자", body: "미확인 메시지" },
    });

    // 시나리오 C: mobilePushDelaySeconds = 0이면 PC 활성 중에도 all 즉시 발송
    updateConnectionActivity({
      connectionId: "desktop-1",
      userId: "user-1",
      deviceKind: "desktop",
      viewingRoomId: "room-other",
      active: true,
      nowMs: clock.now().getTime(),
    });
    coalescer.enqueue(
      makeEntry({ roomId: "room-3", body: "즉시 전체", mobilePushDelaySeconds: 0 }),
    );
    advance(2_000);
    await Promise.resolve();
    expect(delivered).toHaveLength(4);
    expect(delivered[3]).toMatchObject({
      target: "all",
      context: { roomId: "room-3" },
    });

    clearConnectionActivity("desktop-1");
    coalescer.onModuleDestroy();
  });
});
