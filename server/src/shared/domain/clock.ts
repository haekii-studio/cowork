/**
 * 현재 UTC 시각을 주입받기 위한 순수 도메인 시계 포트입니다.
 */
export interface Clock {
  now(): Date;
}

export const CLOCK_TOKEN = Symbol("CLOCK");

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

export class FixedClock implements Clock {
  constructor(private current: Date) {}

  now(): Date {
    return new Date(this.current.getTime());
  }

  advanceMs(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}
