export interface NotificationCreatedPayload {
  readonly id: string;
  readonly appSlug: string | null;
  readonly title: string;
  readonly body: string;
  readonly deepLinkPath: string | null;
  readonly readAt: string | null;
  readonly createdAt: string;
}

export interface NotificationCreatedEvent {
  readonly userId: string;
  readonly notification: NotificationCreatedPayload;
}

export type NotificationCreatedListener = (event: NotificationCreatedEvent) => void;

const listeners = new Set<NotificationCreatedListener>();

/**
 * 알림 생성 이벤트를 컨텍스트 간 순환 의존 없이 브로드캐스트하는 경량 인프로세스 버스입니다.
 * notifications가 알림을 저장하면 messaging WebSocket 게이트웨이가 활성/백그라운드 기기로 전달합니다.
 */
export function subscribeNotificationCreated(listener: NotificationCreatedListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitNotificationCreated(event: NotificationCreatedEvent): void {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // 개별 리스너 예외가 알림 저장 트랜잭션 후처리를 중단시키지 않도록 격리합니다.
    }
  }
}
