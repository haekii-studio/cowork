# 스마트 알림 라우팅 및 연타 메시지 묶음 구현 설계

- **관련 ADR**: [0019-smart-notification-routing-and-burst-coalescing.md](../../adr/0019-smart-notification-routing-and-burst-coalescing.md)
- **기능 명세**: [spec.md](spec.md)
- **아키텍처 기준**: [server-nestjs.md](../../guides/server-nestjs.md) (11개 AST 경계 규칙 · `domain/` 순수성 · `1파일 1클래스` · `Clock` 주입)

## 1. 아키텍처 경계 및 데이터 흐름

모듈 간 순환 의존을 피하기 위해 실시간 연결 활동 추적기와 방 확인 이벤트 버스는 기존 `server/src/shared/security/presence-tracker.ts`에 통합한다. `identity` · `messaging` · `notifications`는 모두 `shared/`만 단방향 참조한다.

```mermaid
flowchart LR
  C["Web / PWA / Electron Client"] -->|"presence.activity (WS)"| GW["MessagingWsGateway"]
  C -->|"room.read (WS) / PATCH read / sendMessage"| MSG["MessagingService / RoomsService"]
  GW -->|"updateConnectionActivity / clearConnectionActivity"| PT["shared/security/presence-tracker.ts"]
  MSG -->|"emitUserRoomAcknowledged(userId, roomId)"| PT
  MSG -->|"dispatchChatPush / send"| PD["PushDispatcher"]
  PD --> CO["ChatPushCoalescer"]
  PT -->|"subscribeUserRoomAcknowledged"| CO
  PD -->|"isUserActivelyViewingRoom / hasActiveDesktopClient"| PT
  CO -->|"deliverBatch (Web Push)"| GW2["WebPushGateway"]
  C -.->|"cowork:close-room-notifications"| SW["Service Worker"]
  C -.->|"notifications.clearRoom IPC"| EL["Electron NotificationController"]
```

## 2. 서버 모듈별 변경 명세

### 2.1 `server/src/shared/security/presence-tracker.ts`

기존 접속 추적 함수(`isUserConnected`, `resolveEffectivePresence`, `markUserConnectionAdded`, `markUserConnectionRemoved`, `emitPresencePreferenceChanged` 등)를 유지하면서 아래 연결 단위 활동 추적 및 방 확인 버스를 추가한다.

- **상수**: `ACTIVITY_TTL_MS = 75_000` (클라이언트 60초 유휴 + 20초 heartbeat 여유).
- **타입**:
  - `export type ClientDeviceKind = "desktop" | "mobile";`
  - `export interface ConnectionActivityState { readonly userId: string; readonly connectionId: string; readonly deviceKind: ClientDeviceKind; readonly viewingRoomId: string | null; readonly active: boolean; readonly lastActiveAtMs: number; }`
  - `export interface UserRoomAcknowledgedEvent { readonly userId: string; readonly roomId: string; }`
- **상태**:
  - `activityByConnection = new Map<string, ConnectionActivityState>()`
  - `roomAcknowledgedListeners = new Set<(event: UserRoomAcknowledgedEvent) => void>()`
- **신규 Export 함수**:
  - `updateConnectionActivity(params: { connectionId: string; userId: string; deviceKind: ClientDeviceKind; viewingRoomId: string | null; active: boolean; nowMs: number }): void`
    - `active === true && viewingRoomId`이면 `emitUserRoomAcknowledged(userId, viewingRoomId)`를 함께 발행해 대기 중인 버스트/모바일 지연 타이머를 즉시 취소한다.
  - `clearConnectionActivity(connectionId: string): void`
  - `isUserActivelyViewingRoom(userId: string, roomId: string, nowMs: number): boolean`
    - 해당 사용자의 연결 중 `active === true && viewingRoomId === roomId && nowMs - lastActiveAtMs <= ACTIVITY_TTL_MS`가 하나라도 있으면 `true`.
  - `hasActiveDesktopClient(userId: string, nowMs: number): boolean`
    - 해당 사용자의 연결 중 `deviceKind === "desktop" && active === true && nowMs - lastActiveAtMs <= ACTIVITY_TTL_MS`가 하나라도 있으면 `true`.
  - `emitUserRoomAcknowledged(userId: string, roomId: string): void`
  - `subscribeUserRoomAcknowledged(listener: (event: UserRoomAcknowledgedEvent) => void): () => void`
- **정리**: `disposePresenceTracker()` · `resetPresenceTrackerForTest()`에서 `activityByConnection.clear()`, `resetPresenceTrackerForTest()`에서 `roomAcknowledgedListeners.clear()` 수행.

### 2.2 `server/src/modules/identity/`

- `domain/preferences/user-preferences.ts`:
  - `NotificationPrefs` 인터페이스에 `mobilePushDelaySeconds: 0 | 15 | 30 | 60;` 추가.
  - `DEFAULT_NOTIFICATION_PREFS.mobilePushDelaySeconds = 15`.
  - `reconstitute` · `update` 시 기존 레코드에 필드가 없으면 `15`로 기본 보정.
- `application/preferences/user-preferences.requests.ts`:
  - Zod 스키마 `notificationPrefs.mobilePushDelaySeconds`: `z.union([z.literal(0), z.literal(15), z.literal(30), z.literal(60)]).optional()`.
- `application/preferences/user-preferences.views.ts` / `identity.facade.ts`:
  - 반환 타입의 `NotificationPrefs`에 `mobilePushDelaySeconds` 반영(공유 타입 재사용 확인).

### 2.3 `server/src/modules/notifications/`

> **AST 경계 주의**: `domain/`과 `*.service.ts`에서는 `Date.now()` / `new Date()`를 직접 호출하지 않고 `Clock`을 주입받는다. 클래스 파일은 `1파일 1클래스`를 지킨다.

- `domain/push/push-subscription.ts`:
  - `isMobileDevice(): boolean` 메서드 추가:
    - `provider === "fcm" || provider === "apns"`이면 `true`.
    - 그 외 `deviceLabel.toLowerCase()`에 `android`, `ios`, `iphone`, `ipad` 중 하나가 포함되면 `true`.
- `domain/push/notification-delivery.policy.ts`:
  - `DeliveryNotificationPrefs`에 `readonly mobilePushDelaySeconds: 0 | 15 | 30 | 60;` 추가.
  - 순수 헬퍼 `formatCoalescedChatPush(items: ReadonlyArray<{ title: string; body: string }>): { title: string; body: string }` 추가:
    - 1건: `{ title: items[0].title, body: items[0].body }`.
    - 2건 이상: `{ title: "${latest.title} (${items.length})", body: 요약 문자열(직전/최신 줄바꿈 또는 " / " 연결, 최대 120자) }`.
- `application/push/chat-push-coalescer.ts` (신규, `@Injectable()`, `OnModuleInit`, `OnModuleDestroy`):
  - 상수:
    - `BURST_DEBOUNCE_MS = 2_000`
    - `MAX_BURST_WAIT_MS = 4_000`
    - `ROOM_COOLDOWN_MS = 10_000`
    - `MAX_BUFFERED_ITEMS = 20`
  - 상태 (`key = "${userId}:${roomId}"`):
    - `buffers`: `{ items, firstEnqueuedAtMs, lastDeliveredAtMs, burstTimer, cooldownTimer, latestContext }`
    - `delayedMobile`: `{ items, timer, latestContext }`
  - 동작:
    - `enqueue(entry)`:
      1. `isUserActivelyViewingRoom(userId, roomId, nowMs)`이면 버퍼에 넣지 않고 즉시 종료.
      2. 기존 `cooldownTimer`가 활성 중이면(쿨다운 중) 버퍼에만 누적하고 즉시 발송하지 않는다.
      3. 그 외 `burstTimer`를 설정한다: `delay = Math.min(BURST_DEBOUNCE_MS, Math.max(0, firstEnqueuedAtMs + MAX_BURST_WAIT_MS - nowMs))`.
    - `flushBurst(key)`:
      1. `isUserActivelyViewingRoom`이면 버퍼 폐기.
      2. 버퍼 스냅샷으로 `formatCoalescedChatPush` 수행 후 콜백(`deliverSplit`) 호출:
         - `hasActiveDesktopClient(userId, nowMs) && mobilePushDelaySeconds > 0`이면:
           - 데스크톱 구독에는 즉시 발송.
           - 모바일 구독에는 `scheduleMobileDelayed(key, items, mobilePushDelaySeconds * 1_000)`.
         - 그렇지 않으면 전체 활성 구독에 즉시 발송.
      3. `lastDeliveredAtMs = nowMs`, `cooldownTimer` (`ROOM_COOLDOWN_MS`) 예약.
    - `onCooldownEnd(key)`:
      1. 버퍼에 미발송 항목이 남아 있고 `!isUserActivelyViewingRoom`이면 Trailing 1회 발송 후 버퍼 비움(새 쿨다운 시작).
      2. 아니면 버퍼 비우고 엔트리 정리.
    - `cancelForRoom(userId, roomId)`:
      - `burstTimer`, `cooldownTimer`, `delayedMobile.timer` 모두 `clearTimeout` 후 상태 제거.
    - 모든 타이머에 `timer.unref?.()` 호출.
    - `onModuleInit()`에서 `subscribeUserRoomAcknowledged(({ userId, roomId }) => this.cancelForRoom(userId, roomId))` 구독.
    - `onModuleDestroy()`에서 모든 타이머와 구독 해제.
- `application/push/push-dispatcher.ts`:
  - `ChatPushCoalescer`를 생성자 주입해 `dispatchChatPush`의 기존 즉시 발송 + 단순 `lastRoomPushAt` 맵을 대체한다.
  - `deliverToSubscriptions` 내부에서 `target: "all" | "desktop" | "mobile"` 필터링 지원(`sub.isMobileDevice()` 사용).
  - `dispatchNotificationPush`에서 `priority !== "approval"`이고 `params.roomId`가 있으면 `isUserActivelyViewingRoom(item.userId, params.roomId, nowMs)`인 사용자를 제외한다. (에이전트 승인 요청과 테스트 푸시는 제외하지 않음)
  - `NotificationsModule` providers에 `ChatPushCoalescer` 등록.

### 2.4 `server/src/modules/messaging/`

- `application/realtime/messaging-ws.gateway.ts`:
  - `presence.activity` 프레임 처리:
    - `activeRoomId`: `null` 또는 UUID 정규식 검증.
    - `deviceKind`: `"desktop" | "mobile"` (미지정/오입력 시 `"desktop"` 보정).
    - `active`: `Boolean(parsed.active)`.
    - `updateConnectionActivity({ connectionId, userId: principal.userId, deviceKind, viewingRoomId: activeRoomId, active, nowMs: this.clock.now().getTime() })`.
  - `room.read` 프레임 처리 성공 시 `emitUserRoomAcknowledged(principal.userId, roomId)` 호출.
  - `cleanup()`에서 `clearConnectionActivity(connectionId)` 호출.
- `application/messages/messages.service.ts`:
  - `sendMessage` 저장 완료 후 `emitUserRoomAcknowledged(principal.userId, resolvedRoomId)` 호출.
- `application/rooms/rooms.service.ts`:
  - `markRead` 저장 완료 후 `emitUserRoomAcknowledged(principal.userId, resolvedRoomId)` 호출.

## 3. 클라이언트 모듈별 변경 명세

### 3.1 데스크톱 IPC (`client/packages/desktop-contract/`, `client/apps/desktop/`)

- `channels.ts`: `notificationsClearRoom: "cowork:notifications:clear-room"` 추가.
- `schemas.ts`: `DesktopClearRoomNotificationsRequestSchema = z.object({ roomId: z.string().trim().min(1).max(160) })`.
- `bridge.ts`: `notifications.clearRoom(input: DesktopClearRoomNotificationsRequest): Promise<void>`.
- `preload.ts`: `clearRoom` 브릿지 바인딩.
- `main/notification-controller.ts`: `clearRoomNotifications(roomId: string): void` (`cowork:room:${roomId}` 태그가 있으면 `close()` 후 맵에서 삭제).
- `main/ipc.ts`: `notificationsClearRoom` 핸들러 등록(`isTrustedSender` + Zod 파싱).

### 3.2 웹 / PWA 실시간 연동 (`client/apps/web/`)

- `features/messaging/use-messaging-socket.ts` & `messaging-realtime-context.tsx`:
  - `sendActivity(payload: { activeRoomId: string | null; active: boolean; deviceKind: "desktop" | "mobile" })` 메서드 노출.
- `widgets/app-shell/notification-runtime-sync.tsx`:
  - **활동 감지 및 보고**:
    - `IDLE_TIMEOUT_MS = 60_000`, `HEARTBEAT_INTERVAL_MS = 20_000`.
    - `deviceKind`: Electron이면 `"desktop"`, 웹이면 모바일 UA/터치 기반(`(pointer: coarse)` 등)으로 `"mobile" | "desktop"` 판별.
    - `mousemove` / `keydown` / `pointerdown` / `touchstart` / `scroll` 이벤트 수신 시 `lastInteractionMs` 갱신. 20초 이상 지났거나 유휴→활성 전환 시 즉시 `sendActivity` 전송.
    - `focus` / `blur` / `visibilitychange` / `activeRoomId` 변경 / WS 재연결(`subscribeReconnect`) 시 즉시 동기화.
    - 60초 무입력 타이머 만료 시 `active: false, activeRoomId: null` 전송.
  - **방 진입 · 읽음 시 로컬 알림 정리**:
    - `activeRoomId`가 변경되고 창이 활성 상태일 때 `closeRoomNotifications(activeRoomId, activeRoomPublicId)` 호출:
      - Electron: `desktopBridge.notifications.clearRoom({ roomId: activeRoomId })` (+ publicId가 다르면 함께 호출).
      - 웹/PWA: `navigator.serviceWorker.controller?.postMessage({ type: "cowork:close-room-notifications", roomId: activeRoomId, roomPublicId })`.
  - **실시간 폴백(Electron 포함) 2초 버스트 + 10초 쿨다운**:
    - 방별 버퍼 + 2초 디바운스(4초 상한) + 10초 쿨다운 중 `showOsNotification` 재호출 금지 + 만료 시 미확인 Trailing 1회 표시.
    - 방 진입 시 해당 방의 클라이언트 대기 타이머도 함께 취소.
- `sw.ts`:
  - `message` 리스너에서 `data.type === "cowork:close-room-notifications"` 수신 시 `registration.getNotifications()`로 `tag === "cowork:room:${roomId}"` 또는 `data.roomId === roomId` / `data.roomPublicId === roomPublicId` 알림을 전량 `close()`.
  - `push` 리스너는 서버가 이미 묶고 제어한 페이로드를 `userVisibleOnly: true` 규격에 맞게 **항상 1회** 깔끔히 표시한다(`silent` / `renotify` 충돌 방지 유지).
- `features/account/` & `pages/_app/account/notifications.tsx`:
  - `AccountNotificationPrefs`에 `mobilePushDelaySeconds: 0 | 15 | 30 | 60` 추가(기본 `15`).
  - `/account/notifications`에 `PC 사용 중 모바일 알림 지연` 선택 컨트롤(`즉시(0초)` / `15초(권장)` / `30초` / `1분`)을 `@haekii-studio/ui-react` 컴포넌트로 추가.

## 4. 구현 순서 (권장 슬라이스)

1. **Slice 1 (`shared/` + 테스트)**: `presence-tracker.ts` 연결별 활동·열람 방·75초 TTL·`userRoomAcknowledged` 버스 구현 + `server/test/presence-tracker.spec.ts` 보강.
2. **Slice 2 (`identity/` + `notifications/` + 테스트)**: `mobilePushDelaySeconds` 추가, `PushSubscription.isMobileDevice()`, `formatCoalescedChatPush`, `ChatPushCoalescer`, `PushDispatcher` 연동 + fake timer 단위 테스트.
3. **Slice 3 (`messaging/` + `desktop-contract/` + `desktop/` + `web/`)**: WS `presence.activity`, `markRead`/`sendMessage` 취소 훅, `notifications.clearRoom` IPC, `NotificationRuntimeSync` 60초 유휴 감지 + 클라이언트 2초/10초 묶음, `sw.ts` 알림 정리.
4. **Slice 4 (설정 UI + 전체 검증)**: `/account/notifications` 모바일 지연 UI 추가 → `server: pnpm check`, `client: pnpm build:app; pnpm check:desktop; pnpm --filter @cowork/desktop test; pnpm check:web` 전체 통과 확인.

## 5. 단위 테스트 매트릭스

| 대상 | 검증 시나리오 |
| --- | --- |
| `presence-tracker.spec.ts` | 활성 열람 중 `isUserActivelyViewingRoom === true`, 75초 TTL 경과 후 `false`, `hasActiveDesktopClient` 데스크톱/모바일 구분, `emitUserRoomAcknowledged` 수신 |
| `chat-push-coalescer.spec.ts` (신규) | 2초 내 연타 3건 1회 묶음 발송, 4초 상한 강제 플러시, 10초 쿨다운 중 미발송 후 만료 시 Trailing 1회 요약, 대기 중 `cancelForRoom` 취소, PC 활성 시 모바일 15초 지연·취소 및 15초 만료 발송, `mobilePushDelaySeconds = 0` 즉시 발송 |
| `push-subscription.spec.ts` | `isMobileDevice()` 판별(FCM/APNs/Android/iOS vs Windows/macOS Chrome), 비승인 멘션 활성 열람 억제 vs 승인 요청 즉시 발송 |
| `notification-controller.test.ts` | `clearRoomNotifications(roomId)` 호출 시 해당 방 알림만 닫히고 타 방·일반 알림은 유지 |
| `client/apps/web` 타입/린트/빌드 | `mobilePushDelaySeconds` 저장 · 기본값 보정 · SW `cowork:close-room-notifications` 빌드 통과 |
