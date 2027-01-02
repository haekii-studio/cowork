import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DESKTOP_IPC_CHANNELS } from "@fellow/desktop-contract";
import {
  DesktopNotificationController,
  type NativeNotificationLike,
  type NotificationWindowLike,
} from "../src/main/notification-controller.js";

function createFakeWindow(options?: {
  destroyed?: boolean;
  minimized?: boolean;
  focused?: boolean;
}) {
  const calls: string[] = [];
  const sent: Array<{ channel: string; payload: unknown }> = [];
  const flashCalls: boolean[] = [];

  const win: NotificationWindowLike = {
    isDestroyed: () => Boolean(options?.destroyed),
    isMinimized: () => Boolean(options?.minimized),
    restore: () => {
      calls.push("restore");
    },
    show: () => {
      calls.push("show");
    },
    focus: () => {
      calls.push("focus");
    },
    isFocused: () => Boolean(options?.focused),
    flashFrame: (flag: boolean) => {
      flashCalls.push(flag);
      calls.push(`flashFrame:${String(flag)}`);
    },
    webContents: {
      send: (channel: string, payload: unknown) => {
        sent.push({ channel, payload });
        calls.push(`send:${channel}`);
      },
    },
  };

  return { win, calls, sent, flashCalls };
}

function createFakeNotificationFactory() {
  const created: Array<{
    options: { title: string; body: string; silent: boolean; icon?: string };
    shown: boolean;
    closed: boolean;
    click(): void;
  }> = [];

  const createNotification = (options: {
    title: string;
    body: string;
    silent: boolean;
    icon?: string;
  }): NativeNotificationLike => {
    let clickHandler: (() => void) | null = null;
    const record = {
      options,
      shown: false,
      closed: false,
      click: () => {
        clickHandler?.();
      },
    };
    created.push(record);
    return {
      on: (event, listener) => {
        if (event === "click") {
          clickHandler = listener;
        }
      },
      show: () => {
        record.shown = true;
      },
      close: () => {
        record.closed = true;
      },
    };
  };

  return { created, createNotification };
}

describe("DesktopNotificationController", () => {
  it("활성·비활성 배지 수를 합산하고 0으로 초기화한다", () => {
    const badgeCalls: number[] = [];
    const controller = new DesktopNotificationController({
      getMainWindow: () => null,
      setBadgeCount: (count) => {
        badgeCalls.push(count);
      },
      platform: "darwin",
    });

    assert.equal(controller.setActiveBadgeCount(3), 3);
    assert.equal(controller.setInactiveBadgeCount(4), 7);
    assert.equal(controller.getTotalBadgeCount(), 7);
    assert.equal(controller.setActiveBadgeCount(0), 4);
    assert.equal(controller.setInactiveBadgeCount(0), 0);
    assert.equal(controller.setActiveBadgeCount(-5), 0);
    assert.equal(controller.setInactiveBadgeCount(2.9), 2);
    assert.equal(controller.setActiveBadgeCount(Number.NaN), 2);
    assert.deepEqual(badgeCalls, [3, 7, 4, 0, 0, 2, 2]);
  });

  it("setBadgeCount 예외가 발생해도 안전하게 무시한다", () => {
    const controller = new DesktopNotificationController({
      getMainWindow: () => null,
      setBadgeCount: () => {
        throw new Error("unsupported");
      },
      platform: "linux",
    });

    assert.equal(controller.setActiveBadgeCount(5), 5);
    assert.equal(controller.getTotalBadgeCount(), 5);
  });

  it("macOS에서 비포커스일 때만 dock.bounce('informational')를 호출한다", () => {
    const bounceCalls: string[] = [];
    let focused = false;
    const { win } = createFakeWindow({ focused });
    win.isFocused = () => focused;
    const { createNotification } = createFakeNotificationFactory();

    const controller = new DesktopNotificationController({
      getMainWindow: () => win,
      bounceDock: (type) => {
        bounceCalls.push(type);
      },
      createNotification,
      isNotificationSupported: () => true,
      platform: "darwin",
    });

    controller.showActiveNotification({ title: "새 메시지", body: "내용" });
    assert.deepEqual(bounceCalls, ["informational"]);

    focused = true;
    controller.showActiveNotification({ title: "포커스 중", body: "내용" });
    assert.deepEqual(bounceCalls, ["informational"]);

    focused = false;
    controller.triggerAttentionIfUnfocused();
    assert.deepEqual(bounceCalls, ["informational", "informational"]);
  });

  it("Windows에서 비포커스일 때만 flashFrame(true)를 호출하고 포커스 복귀 시 해제한다", () => {
    let focused = false;
    const { win, flashCalls } = createFakeWindow({ focused });
    win.isFocused = () => focused;
    const { createNotification } = createFakeNotificationFactory();

    const controller = new DesktopNotificationController({
      getMainWindow: () => win,
      createNotification,
      isNotificationSupported: () => true,
      platform: "win32",
    });

    controller.showActiveNotification({ title: "알림", body: "본문" });
    assert.deepEqual(flashCalls, [true]);

    // 포커스 상태에서는 강조하지 않습니다.
    focused = true;
    controller.showActiveNotification({ title: "알림2", body: "본문" });
    assert.deepEqual(flashCalls, [true]);

    controller.notifyWindowFocused();
    assert.deepEqual(flashCalls, [true, false]);

    // bounce: false이면 비포커스여도 강조하지 않습니다.
    focused = false;
    controller.showActiveNotification({ title: "조용한 알림", body: "본문", bounce: false });
    assert.deepEqual(flashCalls, [true, false]);

    controller.triggerAttentionIfUnfocused();
    assert.deepEqual(flashCalls, [true, false, true]);
  });

  it("macOS에서 notifyWindowFocused()는 flashFrame을 호출하지 않는다", () => {
    const { win, flashCalls } = createFakeWindow({ focused: true });
    const controller = new DesktopNotificationController({
      getMainWindow: () => win,
      platform: "darwin",
    });

    controller.notifyWindowFocused();
    assert.deepEqual(flashCalls, []);
  });

  it("알림 클릭 시 최소화 창을 복원·포커스·flashFrame 해제하고 IPC 이벤트를 보낸다", () => {
    const { win, calls, sent } = createFakeWindow({ minimized: true, focused: false });
    const { created, createNotification } = createFakeNotificationFactory();

    const controller = new DesktopNotificationController({
      getMainWindow: () => win,
      createNotification,
      isNotificationSupported: () => true,
      platform: "win32",
    });

    const shown = controller.showActiveNotification({
      title: "멘션",
      body: "확인해 주세요",
      deepLinkPath: "/rooms/general?msg=1",
      silent: true,
    });

    assert.equal(shown, true);
    assert.equal(created.length, 1);
    assert.deepEqual(created[0]?.options, {
      title: "멘션",
      body: "확인해 주세요",
      silent: true,
    });
    assert.equal(created[0]?.shown, true);

    created[0]?.click();
    assert.deepEqual(calls, [
      "flashFrame:true",
      "restore",
      "show",
      "focus",
      "flashFrame:false",
      `send:${DESKTOP_IPC_CHANNELS.notificationsActivated}`,
    ]);
    assert.deepEqual(sent, [
      {
        channel: DESKTOP_IPC_CHANNELS.notificationsActivated,
        payload: { deepLinkPath: "/rooms/general?msg=1" },
      },
    ]);
  });

  it("deepLinkPath가 없으면 null로 notificationsActivated 이벤트를 보낸다", () => {
    const { win, sent, flashCalls } = createFakeWindow({ minimized: false, focused: false });
    const { created, createNotification } = createFakeNotificationFactory();

    const controller = new DesktopNotificationController({
      getMainWindow: () => win,
      createNotification,
      isNotificationSupported: () => true,
      platform: "darwin",
    });

    controller.showActiveNotification({ title: "제목", body: "" });
    created[0]?.click();

    assert.deepEqual(flashCalls, []);
    assert.deepEqual(sent, [
      {
        channel: DESKTOP_IPC_CHANNELS.notificationsActivated,
        payload: { deepLinkPath: null },
      },
    ]);
  });

  it("macOS에서 창이 닫혔거나 파괴된 상태에서도 dock.bounce('informational')를 호출한다", () => {
    const bounceCalls: string[] = [];
    let currentWin: NotificationWindowLike | null = null;
    const macController = new DesktopNotificationController({
      getMainWindow: () => currentWin,
      bounceDock: (type) => {
        bounceCalls.push(type);
      },
      platform: "darwin",
    });

    macController.triggerAttentionIfUnfocused();
    currentWin = createFakeWindow({ destroyed: true, focused: true }).win;
    macController.triggerAttentionIfUnfocused();
    assert.deepEqual(bounceCalls, ["informational", "informational"]);

    const { win, flashCalls } = createFakeWindow({ destroyed: true, focused: false });
    const winController = new DesktopNotificationController({
      getMainWindow: () => win,
      platform: "win32",
    });
    winController.triggerAttentionIfUnfocused();
    assert.deepEqual(flashCalls, []);
  });

  it("OS 알림을 지원하지 않으면 Notification을 생성하지 않고 false를 반환한다", () => {
    const { created, createNotification } = createFakeNotificationFactory();
    const { win, flashCalls } = createFakeWindow({ focused: false });
    const controller = new DesktopNotificationController({
      getMainWindow: () => win,
      createNotification,
      isNotificationSupported: () => false,
      platform: "win32",
    });

    const shown = controller.showActiveNotification({ title: "미지원", body: "본문" });
    assert.equal(shown, false);
    assert.equal(created.length, 0);
    assert.deepEqual(flashCalls, [true]);
  });

  it("defaultIconPath 전달, 동일 tag 알림 교체, onBadgeCountChanged 콜백을 처리한다", () => {
    const { created, createNotification } = createFakeNotificationFactory();
    const badgeChanges: number[] = [];
    const controller = new DesktopNotificationController({
      getMainWindow: () => null,
      defaultIconPath: "/icons/fellow-512.png",
      onBadgeCountChanged: (total) => {
        badgeChanges.push(total);
      },
      setBadgeCount: () => undefined,
      createNotification,
      isNotificationSupported: () => true,
      platform: "win32",
    });

    controller.showActiveNotification({
      title: "테스트 사용자",
      body: "첫 메시지",
      tag: "fellow:room:room-1",
    });
    controller.showActiveNotification({
      title: "테스트 사용자",
      body: "두 번째 메시지",
      tag: "fellow:room:room-1",
      silent: true,
    });
    controller.showActiveNotification({
      title: "다른 방",
      body: "유지되어야 함",
      tag: "fellow:room:room-2",
    });

    assert.equal(created.length, 3);
    assert.equal(created[0]?.options.icon, "/icons/fellow-512.png");
    assert.equal(created[0]?.closed, true);
    assert.equal(created[1]?.closed, false);
    assert.equal(created[1]?.options.silent, true);
    assert.equal(created[2]?.closed, false);

    controller.setActiveBadgeCount(2);
    controller.setInactiveBadgeCount(3);
    assert.deepEqual(badgeChanges, [2, 5]);
  });

  it("clearRoomNotifications(roomId)는 일치하는 방 알림만 닫고 다른 방·일반 알림은 유지한다", () => {
    const { created, createNotification } = createFakeNotificationFactory();
    const controller = new DesktopNotificationController({
      getMainWindow: () => null,
      createNotification,
      isNotificationSupported: () => true,
      platform: "win32",
    });

    controller.showActiveNotification({
      title: "방 A",
      body: "메시지 A",
      tag: "fellow:room:room-a",
    });
    controller.showActiveNotification({
      title: "방 B",
      body: "메시지 B",
      tag: "fellow:room:room-b",
    });
    controller.showActiveNotification({
      title: "승인 요청",
      body: "유지 대상",
      tag: "fellow:notif:n-1",
    });

    controller.clearRoomNotifications("room-a");
    // 중복 호출해도 예외 없이 무시된다.
    controller.clearRoomNotifications("room-a");

    assert.equal(created[0]?.closed, true);
    assert.equal(created[1]?.closed, false);
    assert.equal(created[2]?.closed, false);
  });
});
