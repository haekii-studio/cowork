export interface RealtimeConnection {
  readonly connectionId: string;
  readonly userId: string;
  readonly sessionId?: string | null;
  sendJson(payload: unknown): void;
  close(code?: number, reason?: string): void;
}

/**
 * 실시간 메시지 이벤트 브로커 포트.
 * 단일 인스턴스는 InMemoryRealtimeBroker를 쓰고, 추후 다중 인스턴스 시 Redis Pub/Sub 어댑터로 교체합니다.
 */
export interface RealtimeBrokerPort {
  registerConnection(connection: RealtimeConnection): void;
  unregisterConnection(userId: string, connectionId: string): void;
  disconnectSession(userId: string, sessionId: string | null): void;
  publishToUser(userId: string, event: Record<string, unknown>): void;
  publishToUsers(userIds: ReadonlyArray<string>, event: Record<string, unknown>): void;
  publishToAll(event: Record<string, unknown>): void;
  getConnectedUserCount(): number;
}

export const REALTIME_BROKER_PORT = Symbol("REALTIME_BROKER_PORT");
