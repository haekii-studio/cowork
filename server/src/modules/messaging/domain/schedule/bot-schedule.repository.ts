import type { BotSchedule } from "./bot-schedule";

export interface BotScheduleRepository {
  findById(scheduleId: string): Promise<BotSchedule | null>;
  listByRoom(roomId: string): Promise<BotSchedule[]>;
  /**
   * 실행 시각이 도래한 활성 일정을 FOR UPDATE SKIP LOCKED로 점유하고
   * 중복 실행을 막기 위해 임시 유예 시각을 선반영한 뒤 반환합니다.
   */
  claimDueSchedules(now: Date, limit: number): Promise<BotSchedule[]>;
  save(schedule: BotSchedule): Promise<void>;
}

export const BOT_SCHEDULE_REPOSITORY = Symbol("BOT_SCHEDULE_REPOSITORY");
