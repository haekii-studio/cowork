import { afterEach, describe, expect, it, vi } from "vitest";
import {
  emitPresencePreferenceChanged,
  isUserConnected,
  markUserConnectionAdded,
  markUserConnectionRemoved,
  resetPresenceTrackerForTest,
  resolveEffectivePresence,
  subscribePresenceConnectivity,
  subscribePresencePreferenceChanged,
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
});
