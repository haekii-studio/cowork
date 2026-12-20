import { describe, expect, it, vi } from "vitest";
import type { Clock } from "../src/shared/domain/clock";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import type { AssistantFacade } from "../src/modules/assistant";
import type { IdentityFacade } from "../src/modules/identity";
import type { BotTurnOrchestrator } from "../src/modules/messaging/application/runtime/bot-turn.orchestrator";
import type { MessagingPresenter } from "../src/modules/messaging/application/runtime/messaging-presenter";
import { ChatRoomMember } from "../src/modules/messaging/domain/room/chat-room-member";
import type { ChatRoomRepository } from "../src/modules/messaging/domain/room/chat-room.repository";
import { BotSchedule } from "../src/modules/messaging/domain/schedule/bot-schedule";
import type { BotScheduleRepository } from "../src/modules/messaging/domain/schedule/bot-schedule.repository";
import { BotScheduleRunner } from "../src/modules/messaging/infrastructure/bot-schedule.runner";
import { InMemoryRealtimeBroker } from "../src/modules/messaging/infrastructure/in-memory-realtime.broker";

describe("BotScheduleRunner 자율 스케줄 실행 및 안전 중단", () => {
  const fixedNow = new Date("2026-12-21T00:00:05.000Z"); // 2026-12-21 09:00:05 KST (월요일)

  const fakeClock: Clock = { now: () => fixedNow };
  const fakeTx: TxManager = {
    current: () => {
      throw new Error("not used");
    },
    inReadTx: async <T>(fn: () => Promise<T>) => fn(),
    inWriteTx: async <T>(fn: () => Promise<T>) => fn(),
  };

  it("소유자가 비활성화되었거나 방을 이탈한 일정은 skipped 상태로 자동 중지한다", async () => {
    const dueSchedule = BotSchedule.create({
      id: "sched-inactive",
      roomId: "room-1",
      botId: "bot-1",
      ownerUserId: "user-inactive",
      title: "아침 요약",
      prompt: "요약해 줘",
      scheduleKind: "cron",
      cronExpr: "0 9 * * 1-5",
      timezone: "Asia/Seoul",
      now: new Date("2026-12-18T00:00:00.000Z"),
    });

    const saved: BotSchedule[] = [];
    const scheduleRepo: BotScheduleRepository = {
      findById: async () => dueSchedule,
      listByRoom: async () => [dueSchedule],
      claimDueSchedules: async () => [dueSchedule],
      save: async (s) => {
        saved.push(s);
      },
    };
    const roomRepo = {
      findActiveUserMember: async () => null,
      listActiveUserIdsInRoom: async () => [],
    } as unknown as ChatRoomRepository;
    const identity = {
      findActiveUserById: async () => null,
    } as unknown as IdentityFacade;
    const assistant = {
      findReadableBot: async () => null,
    } as unknown as AssistantFacade;
    const executeScheduledRun = vi.fn();
    const orchestrator = { executeScheduledRun } as unknown as BotTurnOrchestrator;
    const presenter = {
      toScheduleView: vi.fn(),
    } as unknown as MessagingPresenter;

    const runner = new BotScheduleRunner(
      scheduleRepo,
      roomRepo,
      identity,
      assistant,
      orchestrator,
      presenter,
      new InMemoryRealtimeBroker(),
      fakeTx,
      fakeClock,
    );

    const processed = await runner.tick();
    expect(processed).toBe(1);
    expect(executeScheduledRun).not.toHaveBeenCalled();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.lastStatus).toBe("skipped");
    expect(saved[0]!.enabled).toBe(false);
    expect(saved[0]!.nextRunAt).toBeNull();
  });

  it("정상 활성 일정은 봇 턴을 실행하고 다음 cron 실행 시각을 갱신하며 WS로 알린다", async () => {
    const dueSchedule = BotSchedule.create({
      id: "sched-active",
      roomId: "room-1",
      botId: "bot-1",
      ownerUserId: "user-1",
      title: "평일 브리핑",
      prompt: "브리핑해 줘",
      scheduleKind: "cron",
      cronExpr: "0 9 * * 1-5",
      timezone: "Asia/Seoul",
      now: new Date("2026-12-18T02:00:00.000Z"),
    });

    const saved: BotSchedule[] = [];
    const scheduleRepo: BotScheduleRepository = {
      findById: async () => dueSchedule,
      listByRoom: async () => [dueSchedule],
      claimDueSchedules: async () => [dueSchedule],
      save: async (s) => {
        saved.push(s);
      },
    };
    const member = ChatRoomMember.createUser({
      id: "m-1",
      roomId: "room-1",
      userId: "user-1",
      role: "owner",
      now: fixedNow,
    });
    const roomRepo = {
      findActiveUserMember: async () => member,
      listActiveUserIdsInRoom: async () => ["user-1"],
    } as unknown as ChatRoomRepository;
    const identity = {
      findActiveUserById: async () => ({
        id: "user-1",
        email: "owner@example.org",
        displayName: "김해키",
        role: "owner" as const,
      }),
    } as unknown as IdentityFacade;
    const assistant = {
      findReadableBot: async () => ({
        id: "bot-1",
        scope: "personal" as const,
        ownerUserId: "user-1",
        name: "개인 비서",
        description: "",
        avatarShape: "cat",
        avatarColor: "emerald",
        avatarUrl: null,
        isDefault: true,
      }),
    } as unknown as AssistantFacade;

    const executeScheduledRun = vi.fn().mockResolvedValue(null);
    const orchestrator = { executeScheduledRun } as unknown as BotTurnOrchestrator;
    const presenter = {
      toScheduleView: (s: BotSchedule, botName: string) => ({ id: s.id, botName }),
    } as unknown as MessagingPresenter;

    const broker = new InMemoryRealtimeBroker();
    const wsEvents: unknown[] = [];
    broker.registerConnection({
      connectionId: "conn-1",
      userId: "user-1",
      sendJson: (p) => wsEvents.push(p),
      close: () => undefined,
    });

    const runner = new BotScheduleRunner(
      scheduleRepo,
      roomRepo,
      identity,
      assistant,
      orchestrator,
      presenter,
      broker,
      fakeTx,
      fakeClock,
    );

    const processed = await runner.tick();
    expect(processed).toBe(1);
    expect(executeScheduledRun).toHaveBeenCalledTimes(1);
    expect(saved[0]!.lastStatus).toBe("ok");
    // 2026-12-21 09:00:05 KST 실행 후 다음 평일은 2026-12-22 09:00 KST (= 00:00Z)
    expect(saved[0]!.nextRunAt?.toISOString()).toBe("2026-12-22T00:00:00.000Z");
    expect(wsEvents).toEqual([
      {
        type: "schedule.updated",
        roomId: "room-1",
        schedule: { id: "sched-active", botName: "개인 비서" },
      },
    ]);
  });
});
