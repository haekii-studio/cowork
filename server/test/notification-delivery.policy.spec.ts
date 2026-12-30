import { describe, expect, it } from "vitest";
import {
  NotificationDeliveryPolicy,
  type DeliveryNotificationPrefs,
} from "../src/modules/notifications/domain/push/notification-delivery.policy";

function makePrefs(overrides: Partial<DeliveryNotificationPrefs> = {}): DeliveryNotificationPrefs {
  return {
    globalLevel: "mentions",
    dndEnabled: true,
    dndStart: "19:00",
    dndEnd: "09:00",
    dndWeekends: true,
    pushEnabled: true,
    approvalPriorityEnabled: true,
    keywords: ["장애", "배포", "긴급", "Hotfix"],
    mobilePushDelaySeconds: 15,
    ...overrides,
  };
}

describe("NotificationDeliveryPolicy", () => {
  it("표시용 타임존 문자열에서 유효한 IANA 타임존을 추출한다", () => {
    expect(NotificationDeliveryPolicy.parseIanaTimezone("Asia/Seoul (UTC+9)")).toBe("Asia/Seoul");
    expect(NotificationDeliveryPolicy.parseIanaTimezone("America/New_York (UTC-5)")).toBe(
      "America/New_York",
    );
    expect(NotificationDeliveryPolicy.parseIanaTimezone("UTC")).toBe("UTC");
    expect(NotificationDeliveryPolicy.parseIanaTimezone("Invalid/Zone (UTC+0)")).toBe("Asia/Seoul");
    expect(NotificationDeliveryPolicy.parseIanaTimezone("")).toBe("Asia/Seoul");
  });

  it("야간 DND(19:00~09:00)와 주말 DND를 사용자 타임존 기준으로 평가한다", () => {
    const prefs = makePrefs();
    // 2026-01-07T02:00:00Z = 수요일 11:00 KST (업무 시간)
    const kstWorkday = new Date("2026-01-07T02:00:00Z");
    expect(
      NotificationDeliveryPolicy.isInDndWindow({
        now: kstWorkday,
        timezone: "Asia/Seoul (UTC+9)",
        prefs,
      }),
    ).toBe(false);

    // 2026-01-07T11:00:00Z = 수요일 20:00 KST (야간 DND)
    const kstNight = new Date("2026-01-07T11:00:00Z");
    expect(
      NotificationDeliveryPolicy.isInDndWindow({
        now: kstNight,
        timezone: "Asia/Seoul (UTC+9)",
        prefs,
      }),
    ).toBe(true);

    // 같은 시각 UTC 기준은 수요일 11:00 UTC이므로 DND 아님
    expect(
      NotificationDeliveryPolicy.isInDndWindow({
        now: kstNight,
        timezone: "UTC",
        prefs,
      }),
    ).toBe(false);

    // 2026-01-07T23:59:00Z = 목요일 08:59 KST (야간 DND 경계 안)
    expect(
      NotificationDeliveryPolicy.isInDndWindow({
        now: new Date("2026-01-07T23:59:00Z"),
        timezone: "Asia/Seoul (UTC+9)",
        prefs,
      }),
    ).toBe(true);

    // 2026-01-08T00:00:00Z = 목요일 09:00 KST (야간 DND 해제 경계)
    expect(
      NotificationDeliveryPolicy.isInDndWindow({
        now: new Date("2026-01-08T00:00:00Z"),
        timezone: "Asia/Seoul (UTC+9)",
        prefs,
      }),
    ).toBe(false);

    // 2026-01-10T03:00:00Z = 토요일 12:00 KST (주말 DND)
    const kstSaturday = new Date("2026-01-10T03:00:00Z");
    expect(
      NotificationDeliveryPolicy.isInDndWindow({
        now: kstSaturday,
        timezone: "Asia/Seoul (UTC+9)",
        prefs,
      }),
    ).toBe(true);
    expect(
      NotificationDeliveryPolicy.isInDndWindow({
        now: kstSaturday,
        timezone: "Asia/Seoul (UTC+9)",
        prefs: makePrefs({ dndWeekends: false }),
      }),
    ).toBe(false);
  });

  it("승인 우선 알림은 approvalPriorityEnabled일 때만 DND를 우회한다", () => {
    const kstNight = new Date("2026-01-07T11:00:00Z");
    expect(
      NotificationDeliveryPolicy.shouldSendNotificationPush({
        now: kstNight,
        timezone: "Asia/Seoul (UTC+9)",
        prefs: makePrefs({ approvalPriorityEnabled: true }),
        priority: "normal",
      }),
    ).toBe(false);

    expect(
      NotificationDeliveryPolicy.shouldSendNotificationPush({
        now: kstNight,
        timezone: "Asia/Seoul (UTC+9)",
        prefs: makePrefs({ approvalPriorityEnabled: true }),
        priority: "approval",
      }),
    ).toBe(true);

    expect(
      NotificationDeliveryPolicy.shouldSendNotificationPush({
        now: kstNight,
        timezone: "Asia/Seoul (UTC+9)",
        prefs: makePrefs({ approvalPriorityEnabled: false }),
        priority: "approval",
      }),
    ).toBe(false);

    // 전역 off 또는 pushEnabled=false일 때는 승인 알림도 차단된다
    expect(
      NotificationDeliveryPolicy.shouldSendNotificationPush({
        now: kstNight,
        timezone: "Asia/Seoul (UTC+9)",
        prefs: makePrefs({ globalLevel: "off", approvalPriorityEnabled: true }),
        priority: "approval",
      }),
    ).toBe(false);
    expect(
      NotificationDeliveryPolicy.shouldSendNotificationPush({
        now: kstNight,
        timezone: "Asia/Seoul (UTC+9)",
        prefs: makePrefs({ pushEnabled: false, approvalPriorityEnabled: true }),
        priority: "approval",
      }),
    ).toBe(false);
  });

  it("1:1 DM · 봇 DM · 방별 notifyMode · 전역 globalLevel · 키워드 대소문자 무시 매칭을 평가한다", () => {
    const workday = new Date("2026-01-07T02:00:00Z"); // 수요일 11:00 KST
    const mentionsPrefs = makePrefs({ globalLevel: "mentions" });

    // 1:1 DM & 봇 DM은 기본 발송, mute일 때만 차단
    expect(
      NotificationDeliveryPolicy.shouldSendChatPush({
        now: workday,
        timezone: "Asia/Seoul (UTC+9)",
        prefs: mentionsPrefs,
        roomKind: "user_dm",
        roomNotifyMode: "mentions",
        bodyText: "점심 드셨나요?",
      }),
    ).toBe(true);
    expect(
      NotificationDeliveryPolicy.shouldSendChatPush({
        now: workday,
        timezone: "Asia/Seoul (UTC+9)",
        prefs: mentionsPrefs,
        roomKind: "bot_dm",
        roomNotifyMode: "mentions",
        bodyText: "요약 결과입니다.",
      }),
    ).toBe(true);
    expect(
      NotificationDeliveryPolicy.shouldSendChatPush({
        now: workday,
        timezone: "Asia/Seoul (UTC+9)",
        prefs: mentionsPrefs,
        roomKind: "user_dm",
        roomNotifyMode: "mute",
        bodyText: "음소거된 DM",
      }),
    ).toBe(false);

    // 그룹 방: mentions 기본 모드에서 일반 메시지는 차단, 키워드(대소문자 무시)와 all 모드는 허용
    expect(
      NotificationDeliveryPolicy.shouldSendChatPush({
        now: workday,
        timezone: "Asia/Seoul (UTC+9)",
        prefs: mentionsPrefs,
        roomKind: "group",
        roomNotifyMode: "mentions",
        bodyText: "일반 잡담 메시지입니다.",
      }),
    ).toBe(false);
    expect(
      NotificationDeliveryPolicy.shouldSendChatPush({
        now: workday,
        timezone: "Asia/Seoul (UTC+9)",
        prefs: mentionsPrefs,
        roomKind: "group",
        roomNotifyMode: "mentions",
        bodyText: "프로덕션 hotfix 배포 예정입니다.",
      }),
    ).toBe(true);
    expect(
      NotificationDeliveryPolicy.shouldSendChatPush({
        now: workday,
        timezone: "Asia/Seoul (UTC+9)",
        prefs: mentionsPrefs,
        roomKind: "group",
        roomNotifyMode: "all",
        bodyText: "일반 잡담 메시지입니다.",
      }),
    ).toBe(true);
    expect(
      NotificationDeliveryPolicy.shouldSendChatPush({
        now: workday,
        timezone: "Asia/Seoul (UTC+9)",
        prefs: makePrefs({ globalLevel: "all" }),
        roomKind: "group",
        roomNotifyMode: "mentions",
        bodyText: "전역 all 모드 메시지",
      }),
    ).toBe(true);
    expect(
      NotificationDeliveryPolicy.shouldSendChatPush({
        now: workday,
        timezone: "Asia/Seoul (UTC+9)",
        prefs: makePrefs({ globalLevel: "all" }),
        roomKind: "group",
        roomNotifyMode: "mute",
        bodyText: "음소거 방은 차단",
      }),
    ).toBe(false);
  });

  it("연타 채팅 푸시를 단일 요약과 120자 제한(최신 본문 보존)으로 포맷한다", () => {
    expect(
      NotificationDeliveryPolicy.formatCoalescedChatPush([
        { title: "민지", body: "잠시만요" },
      ]),
    ).toEqual({ title: "민지", body: "잠시만요" });

    expect(
      NotificationDeliveryPolicy.formatCoalescedChatPush([
        { title: "민지", body: "첫째" },
        { title: "민지", body: "잠시만요" },
        { title: "민지", body: "확인 부탁드려요" },
      ]),
    ).toEqual({ title: "민지 (3)", body: "잠시만요 / 확인 부탁드려요" });

    const longPrev = "가".repeat(100);
    const shortLatest = "배포 승인 부탁해요";
    const formatted = NotificationDeliveryPolicy.formatCoalescedChatPush([
      { title: "민지", body: longPrev },
      { title: "민지", body: shortLatest },
    ]);
    expect(formatted.title).toBe("민지 (2)");
    expect(formatted.body.length).toBeLessThanOrEqual(120);
    expect(formatted.body.endsWith(shortLatest)).toBe(true);
  });
});
