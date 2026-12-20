export interface SessionRevokedEvent {
  readonly userId: string;
  /** null이면 해당 사용자의 모든 세션 실시간 연결을 종료합니다. */
  readonly sessionId: string | null;
}

export type SessionRevokedListener = (event: SessionRevokedEvent) => void;

const listeners = new Set<SessionRevokedListener>();

/**
 * 세션 폐기 이벤트를 컨텍스트 간 순환 의존 없이 브로드캐스트하는 경량 인프로세스 버스입니다.
 * identity가 세션을 폐기하면 messaging WebSocket 게이트웨이가 즉시 해당 기기 소켓을 닫습니다.
 */
export function subscribeSessionRevoked(listener: SessionRevokedListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitSessionRevoked(event: SessionRevokedEvent): void {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // 개별 리스너 예외가 세션 폐기 트랜잭션 후처리를 중단시키지 않도록 격리합니다.
    }
  }
}
