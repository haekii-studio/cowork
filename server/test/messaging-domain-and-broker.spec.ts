import { describe, expect, it } from "vitest";
import { ChatAttachment } from "../src/modules/messaging/domain/message/chat-attachment";
import { ChatMessage } from "../src/modules/messaging/domain/message/chat-message";
import { ChatRoom } from "../src/modules/messaging/domain/room/chat-room";
import { BotSchedule } from "../src/modules/messaging/domain/schedule/bot-schedule";
import { CronSchedulePolicy } from "../src/modules/messaging/domain/schedule/cron-schedule.policy";
import { InMemoryRealtimeBroker } from "../src/modules/messaging/infrastructure/in-memory-realtime.broker";

describe("통합 메시징 도메인 정책 · 스케줄 · 브로커", () => {
  const fixedNow = new Date("2026-12-18T02:00:00.000Z"); // 2026-12-18 11:00 KST (금요일)

  it("ChatRoom.dmDirectKey는 두 사용자 ID 순서에 무관하게 동일 키를 만들고 자기 자신 DM을 거부한다", () => {
    const keyAB = ChatRoom.dmDirectKey("user-a", "user-b");
    const keyBA = ChatRoom.dmDirectKey("user-b", "user-a");
    expect(keyAB).toBe("dm:user-a:user-b");
    expect(keyBA).toBe(keyAB);
    expect(() => ChatRoom.dmDirectKey("user-a", "user-a")).toThrow();
  });

  it("ChatRoom.resetContext는 contextResetSeq를 갱신하고 rollingSummary를 초기화한다", () => {
    const room = ChatRoom.createBotDm({
      id: "room-1",
      userId: "user-1",
      botId: "bot-1",
      botName: "개인 비서",
      now: fixedNow,
    });
    room.recordMessage(1, "첫 메시지", fixedNow);
    room.applySummary("기존 요약", 1, fixedNow);
    room.resetContext(2, fixedNow);

    expect(room.lastSeq).toBe(2);
    expect(room.contextResetSeq).toBe(2);
    expect(room.rollingSummary).toBe("");
    expect(room.summarizedUntilSeq).toBe(2);
  });

  it("CronSchedulePolicy는 Asia/Seoul 평일 오전 9시(0 9 * * 1-5)를 금요일 오후 기준으로 월요일 09:00 KST로 계산한다", () => {
    // 2026-12-18 11:00 KST (금요일) -> 다음 평일 09:00 KST는 2026-12-21 09:00 KST = 2026-12-21T00:00:00.000Z
    const next = CronSchedulePolicy.computeNextRun("0 9 * * 1-5", "Asia/Seoul", fixedNow);
    expect(next.toISOString()).toBe("2026-12-21T00:00:00.000Z");
  });

  it("CronSchedulePolicy는 */15 간격과 잘못된 표현식·타임존을 정확히 검증한다", () => {
    const next = CronSchedulePolicy.computeNextRun("*/15 * * * *", "UTC", new Date("2026-12-18T02:02:00.000Z"));
    expect(next.toISOString()).toBe("2026-12-18T02:15:00.000Z");

    expect(() => CronSchedulePolicy.parseExpression("0 9 * *")).toThrow();
    expect(() => CronSchedulePolicy.validateTimezone("Invalid/Zone")).toThrow();
  });

  it("BotSchedule은 1회 실행 후 자동 비활성화되고 반복 cron은 다음 실행 시각을 재계산한다", () => {
    const once = BotSchedule.create({
      id: "sched-once",
      roomId: "room-1",
      botId: "bot-1",
      ownerUserId: "user-1",
      title: "회의 리마인드",
      prompt: "회의 자료 요약해 줘",
      scheduleKind: "once",
      runAt: new Date("2026-12-18T03:00:00.000Z"),
      timezone: "Asia/Seoul",
      now: fixedNow,
    });
    expect(once.enabled).toBe(true);
    expect(once.nextRunAt?.toISOString()).toBe("2026-12-18T03:00:00.000Z");

    once.recordRunResult({ status: "ok", now: new Date("2026-12-18T03:00:05.000Z") });
    expect(once.enabled).toBe(false);
    expect(once.nextRunAt).toBeNull();
    expect(once.lastStatus).toBe("ok");

    const recurring = BotSchedule.create({
      id: "sched-cron",
      roomId: "room-1",
      botId: "bot-1",
      ownerUserId: "user-1",
      title: "평일 아침 브리핑",
      prompt: "검토 대기 온톨로지를 요약해 줘",
      scheduleKind: "cron",
      cronExpr: "0 9 * * 1-5",
      timezone: "Asia/Seoul",
      now: fixedNow,
    });
    expect(recurring.nextRunAt?.toISOString()).toBe("2026-12-21T00:00:00.000Z");

    recurring.recordRunResult({ status: "ok", now: new Date("2026-12-21T00:00:10.000Z") });
    expect(recurring.enabled).toBe(true);
    expect(recurring.nextRunAt?.toISOString()).toBe("2026-12-22T00:00:00.000Z");
  });

  it("ChatMessage와 ChatAttachment는 빈 본문·파일 크기 상한·소유자 삭제 규칙을 검증한다", () => {
    expect(() =>
      ChatMessage.create({
        id: "m-empty",
        roomId: "room-1",
        seq: 1,
        senderType: "user",
        senderUserId: "user-1",
        bodyText: "   ",
        now: fixedNow,
      }),
    ).toThrow();

    const msgWithAtt = ChatMessage.create({
      id: "m-att",
      roomId: "room-1",
      seq: 1,
      senderType: "user",
      senderUserId: "user-1",
      bodyText: "",
      allowEmptyBody: true,
      now: fixedNow,
    });
    expect(msgWithAtt.previewText(2)).toBe("첨부 파일 2개");
    expect(msgWithAtt.canBeDeletedBy("user-1")).toBe(true);
    expect(msgWithAtt.canBeDeletedBy("user-2")).toBe(false);

    const att = ChatAttachment.createStaged({
      id: "att-1",
      roomId: "room-1",
      uploadedByUserId: "user-1",
      fileName: "../secret/report.pdf",
      mimeType: "application/pdf",
      sizeBytes: 1024,
      storageDriver: "local_cas",
      storageKey: "sha256-test",
      now: fixedNow,
    });
    expect(att.fileName).toBe(".._secret_report.pdf");

    expect(() =>
      ChatAttachment.createStaged({
        id: "att-too-big",
        roomId: "room-1",
        uploadedByUserId: "user-1",
        fileName: "big.bin",
        mimeType: "application/octet-stream",
        sizeBytes: ChatAttachment.MAX_SIZE_BYTES + 1,
        storageDriver: "local_cas",
        storageKey: "sha256-big",
        now: fixedNow,
      }),
    ).toThrow();
  });

  it("InMemoryRealtimeBroker는 다중 탭 전달·중복 수신자 제거·끊긴 소켓 자동 정리를 처리한다", () => {
    const broker = new InMemoryRealtimeBroker();
    const receivedA: unknown[] = [];
    const receivedB: unknown[] = [];

    broker.registerConnection({
      connectionId: "c1",
      userId: "u1",
      sendJson: (payload) => receivedA.push(payload),
      close: () => undefined,
    });
    broker.registerConnection({
      connectionId: "c2",
      userId: "u1",
      sendJson: () => {
        throw new Error("socket closed");
      },
      close: () => undefined,
    });
    broker.registerConnection({
      connectionId: "c3",
      userId: "u2",
      sendJson: (payload) => receivedB.push(payload),
      close: () => undefined,
    });

    broker.publishToUsers(["u1", "u1", "u2"], { type: "message.created", roomId: "r1" });
    expect(receivedA).toHaveLength(1);
    expect(receivedB).toHaveLength(1);
    expect(broker.getConnectedUserCount()).toBe(2);

    broker.unregisterConnection("u1", "c1");
    expect(broker.getConnectedUserCount()).toBe(1);
  });
});
