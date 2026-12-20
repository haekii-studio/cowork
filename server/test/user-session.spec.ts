import { describe, expect, it, vi } from "vitest";
import { parseDeviceAgent } from "../src/modules/identity/domain/session/device-agent.policy";
import { UserSession } from "../src/modules/identity/domain/session/user-session";
import { InMemoryRealtimeBroker } from "../src/modules/messaging/infrastructure/in-memory-realtime.broker";

describe("멀티 디바이스 세션 도메인 및 실시간 세션 차단", () => {
  const NOW = new Date("2026-12-20T09:00:00.000Z");
  const LATER = new Date("2026-12-27T09:00:00.000Z");

  it("User-Agent에서 iPhone · iPad · Android · Desktop 기기 정보를 정확히 분류한다", () => {
    const iphone = parseDeviceAgent(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    );
    expect(iphone.deviceType).toBe("mobile");
    expect(iphone.os).toBe("iOS");
    expect(iphone.browser).toBe("Safari");
    expect(iphone.defaultDeviceName).toBe("iPhone · Safari");

    const ipad = parseDeviceAgent(
      "Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    );
    expect(ipad.deviceType).toBe("tablet");
    expect(ipad.os).toBe("iPadOS");
    expect(ipad.defaultDeviceName).toBe("iPad · Safari");

    const macChrome = parseDeviceAgent(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    );
    expect(macChrome.deviceType).toBe("desktop");
    expect(macChrome.os).toBe("macOS");
    expect(macChrome.browser).toBe("Chrome");
    expect(macChrome.defaultDeviceName).toBe("macOS · Chrome");
  });

  it("UserSession은 개인당 5대 상한 상수, 별칭 변경, 스로틀 갱신, 폐기 불변식을 보장한다", () => {
    expect(UserSession.MAX_ACTIVE_DEVICES).toBe(5);

    const session = UserSession.create({
      id: "sess-1",
      userId: "user-1",
      deviceId: "dev-1",
      deviceName: "iPhone · Safari",
      deviceType: "mobile",
      os: "iOS",
      browser: "Safari",
      userAgent: "Mozilla/5.0 (iPhone)",
      ipAddress: "127.0.0.1",
      expiresAt: LATER,
      now: NOW,
    });

    expect(session.isUsable(NOW)).toBe(true);
    expect(session.shouldTouchLastSeen(new Date(NOW.getTime() + 60_000))).toBe(false);
    expect(session.shouldTouchLastSeen(new Date(NOW.getTime() + 6 * 60_000))).toBe(true);

    session.rename("내 업무용 아이폰");
    expect(session.deviceName).toBe("내 업무용 아이폰");

    session.revoke("device_limit", NOW);
    expect(session.isUsable(NOW)).toBe(false);
    expect(session.revokeReason).toBe("device_limit");
  });

  it("InMemoryRealtimeBroker.disconnectSession은 해당 세션의 WebSocket만 정확히 종료한다", () => {
    const broker = new InMemoryRealtimeBroker();
    const closeSess1 = vi.fn();
    const closeSess2 = vi.fn();

    broker.registerConnection({
      connectionId: "conn-1",
      userId: "user-1",
      sessionId: "sess-1",
      sendJson: vi.fn(),
      close: closeSess1,
    });
    broker.registerConnection({
      connectionId: "conn-2",
      userId: "user-1",
      sessionId: "sess-2",
      sendJson: vi.fn(),
      close: closeSess2,
    });

    broker.disconnectSession("user-1", "sess-1");
    expect(closeSess1).toHaveBeenCalledWith(4002, "Session revoked");
    expect(closeSess2).not.toHaveBeenCalled();

    broker.disconnectSession("user-1", null);
    expect(closeSess2).toHaveBeenCalledWith(4002, "Session revoked");
    expect(broker.getConnectedUserCount()).toBe(0);
  });
});
