import { Injectable, Logger } from "@nestjs/common";
import type {
  RealtimeBrokerPort,
  RealtimeConnection,
} from "../domain/ports/realtime-broker.port";

/**
 * 단일 인스턴스 셀프호스팅 기본 인메모리 브로커.
 * Redis 없이도 사용자별 다중 탭 WebSocket 연결을 관리하고 이벤트를 브로드캐스트합니다.
 */
@Injectable()
export class InMemoryRealtimeBroker implements RealtimeBrokerPort {
  private readonly logger = new Logger(InMemoryRealtimeBroker.name);
  private readonly connectionsByUser = new Map<string, Map<string, RealtimeConnection>>();

  registerConnection(connection: RealtimeConnection): void {
    let userMap = this.connectionsByUser.get(connection.userId);
    if (!userMap) {
      userMap = new Map();
      this.connectionsByUser.set(connection.userId, userMap);
    }
    userMap.set(connection.connectionId, connection);
  }

  unregisterConnection(userId: string, connectionId: string): void {
    const userMap = this.connectionsByUser.get(userId);
    if (!userMap) return;
    userMap.delete(connectionId);
    if (userMap.size === 0) {
      this.connectionsByUser.delete(userId);
    }
  }

  disconnectSession(userId: string, sessionId: string | null): void {
    const userMap = this.connectionsByUser.get(userId);
    if (!userMap || userMap.size === 0) return;

    const toClose: RealtimeConnection[] = [];
    for (const conn of userMap.values()) {
      if (sessionId === null || conn.sessionId === sessionId) {
        toClose.push(conn);
      }
    }

    for (const conn of toClose) {
      this.unregisterConnection(userId, conn.connectionId);
      try {
        conn.close(4002, "Session revoked");
      } catch {
        // 이미 닫힌 소켓 종료 예외는 무시합니다.
      }
    }
  }

  publishToUser(userId: string, event: Record<string, unknown>): void {
    const userMap = this.connectionsByUser.get(userId);
    if (!userMap || userMap.size === 0) return;

    const deadIds: string[] = [];
    for (const [connId, conn] of userMap.entries()) {
      try {
        conn.sendJson(event);
      } catch (err) {
        this.logger.debug(
          `WebSocket 전송 실패로 연결을 정리합니다 (${connId}): ${err instanceof Error ? err.message : String(err)}`,
        );
        deadIds.push(connId);
      }
    }

    for (const connId of deadIds) {
      this.unregisterConnection(userId, connId);
    }
  }

  publishToUsers(userIds: ReadonlyArray<string>, event: Record<string, unknown>): void {
    const unique = new Set(userIds);
    for (const userId of unique) {
      this.publishToUser(userId, event);
    }
  }

  publishToAll(event: Record<string, unknown>): void {
    for (const userId of Array.from(this.connectionsByUser.keys())) {
      this.publishToUser(userId, event);
    }
  }

  getConnectedUserCount(): number {
    return this.connectionsByUser.size;
  }
}
