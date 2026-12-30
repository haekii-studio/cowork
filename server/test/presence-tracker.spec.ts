import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ACTIVITY_TTL_MS,
  clearConnectionActivity,
  emitPresencePreferenceChanged,
  emitUserRoomAcknowledged,
  hasActiveDesktopClient,
  isUserActivelyViewingRoom,
  isUserConnected,
  markUserConnectionAdded,
  markUserConnectionRemoved,
  resetPresenceTrackerForTest,
  resolveEffectivePresence,
  subscribePresenceConnectivity,
  subscribePresencePreferenceChanged,
  subscribeUserRoomAcknowledged,
  updateConnectionActivity,
} from "../src/shared/security/presence-tracker";

describe("presence-tracker", () => {
  afterEach(() => {
    vi.useRealTimers();
    resetPresenceTrackerForTest();
  });

  it("미접속 사용자는 선호 상태와 무관하게 offline으로 노출한다", () => {
    expect(isUserConnected("user-1")).toBe(false);
    expect(resolveEffectivePresence("user-1", "online")).toBe("offline");
    expect(resolveEffectivePresence("user-1", "away")).toBe("offline");
    expect(resolveEffectivePresence("user-1", "dnd")).toBe("offline");
    expect(resolveEffectivePresence("user-1", null)).toBe("offline");
  });

  it("다중 탭 연결 시 마지막 연결이 유예 기간 후 해제될 때만 offline 이벤트를 발행한다", () => {
    vi.useFakeTimers();
    const events: Array<{ userId: string; connected: boolean }> = [];
    const unsubscribe = subscribePresenceConnectivity((ev) => events.push(ev));

    markUserConnectionAdded("user-1");
    markUserConnectionAdded("user-1");
    expect(events).toEqual([{ userId: "user-1", connected: true }]);
    expect(resolveEffectivePresence("user-1", "away")).toBe("away");
    expect(resolveEffectivePresence("user-1", "dnd")).toBe("dnd");
    expect(resolveEffectivePresence("user-1", "offline")).toBe("offline");

    // 탭 1개만 닫히면 여전히 온라인 유지
    markUserConnectionRemoved("user-1", 6_000);
    vi.advanceTimersByTime(10_000);
    expect(isUserConnected("user-1")).toBe(true);
    expect(events).toEqual([{ userId: "user-1", connected: true }]);

    // 마지막 탭 종료 후 유예 기간 중에는 온라인 유지
    markUserConnectionRemoved("user-1", 6_000);
    vi.advanceTimersByTime(5_999);
    expect(isUserConnected("user-1")).toBe(true);

    // 유예 기간 만료 시 offline 전환
    vi.advanceTimersByTime(1);
    expect(isUserConnected("user-1")).toBe(false);
    expect(resolveEffectivePresence("user-1", "online")).toBe("offline");
    expect(events).toEqual([
      { userId: "user-1", connected: true },
      { userId: "user-1", connected: false },
    ]);

    unsubscribe();
  });

  it("유예 기간 내 재연결하면 오프라인 전환 타이머를 취소한다", () => {
    vi.useFakeTimers();
    const events: Array<{ userId: string; connected: boolean }> = [];
    subscribePresenceConnectivity((ev) => events.push(ev));

    markUserConnectionAdded("user-2");
    markUserConnectionRemoved("user-2", 6_000);
    vi.advanceTimersByTime(3_000);
    markUserConnectionAdded("user-2");
    vi.advanceTimersByTime(10_000);

    expect(isUserConnected("user-2")).toBe(true);
    expect(events).toEqual([{ userId: "user-2", connected: true }]);
  });

  it("선호 상태 변경 이벤트를 구독자에게 전달한다", () => {
    const received: Array<{ userId: string; preferredStatus: string }> = [];
    const unsubscribe = subscribePresencePreferenceChanged((ev) => received.push(ev));

    emitPresencePreferenceChanged("user-3", "dnd");
    emitPresencePreferenceChanged("user-3", "online");
    unsubscribe();
    emitPresencePreferenceChanged("user-3", "away");

    expect(received).toEqual([
      { userId: "user-3", preferredStatus: "dnd" },
      { userId: "user-3", preferredStatus: "online" },
    ]);
  });

  it("연결별 활성 열람 방과 75초 TTL, 데스크톱/모바일 구분, 방 확인 이벤트를 추적한다", () => {
    const acked: Array<{ userId: string; roomId: string }> = [];
    const unsubscribe = subscribeUserRoomAcknowledged((ev) => acked.push(ev));

    const baseMs = 1_000_000;
    updateConnectionActivity({
      connectionId: "conn-desktop",
      userId: "user-1",
      deviceKind: "desktop",
      viewingRoomId: "room-a",
      active: true,
      nowMs: baseMs,
    });
    updateConnectionActivity({
      connectionId: "conn-mobile",
      userId: "user-1",
      deviceKind: "mobile",
      viewingRoomId: "room-b",
      active: true,
      nowMs: baseMs,
    });

    expect(acked).toEqual([
      { userId: "user-1", roomId: "room-a" },
      { userId: "user-1", roomId: "room-b" },
    ]);
    expect(isUserActivelyViewingRoom("user-1", "room-a", baseMs)).toBe(true);
    expect(isUserActivelyViewingRoom("user-1", "room-b", baseMs)).toBe(true);
    expect(isUserActivelyViewingRoom("user-1", "room-c", baseMs)).toBe(false);
    expect(hasActiveDesktopClient("user-1", baseMs)).toBe(true);

    // 정확히 75초 TTL 경계까지는 활성, 1ms 초과 시 자동 유휴 처리
    expect(isUserActivelyViewingRoom("user-1", "room-a", baseMs + ACTIVITY_TTL_MS)).toBe(true);
    expect(isUserActivelyViewingRoom("user-1", "room-a", baseMs + ACTIVITY_TTL_MS + 1)).toBe(false);
    expect(hasActiveDesktopClient("user-1", baseMs + ACTIVITY_TTL_MS + 1)).toBe(false);

    // 데스크톱만 비활성 전환하면 모바일 열람은 유지되고 hasActiveDesktopClient만 false
    updateConnectionActivity({
      connectionId: "conn-desktop",
      userId: "user-1",
      deviceKind: "desktop",
      viewingRoomId: "room-a",
      active: false,
      nowMs: baseMs + 1_000,
    });
    expect(isUserActivelyViewingRoom("user-1", "room-a", baseMs + 1_000)).toBe(false);
    expect(isUserActivelyViewingRoom("user-1", "room-b", baseMs + 1_000)).toBe(true);
    expect(hasActiveDesktopClient("user-1", baseMs + 1_000)).toBe(false);

    // 연결 해제 시 즉시 추적에서 제거
    clearConnectionActivity("conn-mobile");
    expect(isUserActivelyViewingRoom("user-1", "room-b", baseMs + 1_000)).toBe(false);

    emitUserRoomAcknowledged("user-1", "room-c");
    unsubscribe();
    emitUserRoomAcknowledged("user-1", "room-d");
    expect(acked).toEqual([
      { userId: "user-1", roomId: "room-a" },
      { userId: "user-1", roomId: "room-b" },
      { userId: "user-1", roomId: "room-c" },
    ]);
  });
});
