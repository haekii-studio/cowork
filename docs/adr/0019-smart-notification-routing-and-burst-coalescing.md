# ADR-0019: 스마트 알림 라우팅과 연타 메시지 묶음

- **상태**: 채택됨 (Accepted)
- **일자**: 2026-12-30
- **선행 ADR**: [ADR-0008](0008-unified-messaging-and-rich-editor.md), [ADR-0012](0012-desktop-app-and-local-providers.md), [ADR-0013](0013-cowork-rebrand.md)

## 1. 맥락

`v0.6.0`과 `v0.6.1`의 실사용 검증에서 Web Push 및 Electron 데스크톱 알림 파이프라인에 다음 네 가지 구조적 한계가 확인되었다.

1. **Service Worker 단독 포커스 판정의 한계**: 브라우저 Service Worker가 자기 창 주소(`/messages/<roomId>`)와 `client.focused`만 검사한다. 그래서 홈(`/`) 경로에서 대화 중이거나, 다른 브라우저 프로필 · Electron 데스크톱 앱 · 모바일/워치 등 다중 기기를 함께 쓸 때 이미 보고 있는 방에서도 중복 알림이 발생한다.
2. **자리 비움(AFK) 시 알림 누락 딜레마**: 단순히 "어느 창이든 열려 있으면 푸시 억제"만 적용하면 PC에 채팅방을 띄워 둔 채 자리를 비웠을 때 모바일과 워치 알림이 영구히 누락된다.
3. **PC 활성 중 타 채널 모바일/워치 중복 울림**: PC에서 활발히 작업 중일 때 다른 대화방 메시지가 도착하면 PC와 모바일(잠금 상태의 워치 미러링 포함)이 동시에 울려 알림 피로가 누적된다.
4. **브라우저 Web Push `userVisibleOnly: true` 규격과 연타 처리 한계**: `silent: true, renotify: false`로 `showNotification`을 재호출해도 Windows 11 Toast 등 일부 OS는 배너를 다시 띄운다. 반대로 Service Worker가 `push` 이벤트를 수신한 뒤 알림을 숨기는 횟수가 반복되면 브라우저가 구독을 강제 해지할 수 있다. 또한 10초 내 후속 메시지를 단순히 버리면 짧은 첫 메시지(`"잠시만요"`) 직후의 핵심 본문을 놓치게 된다.

이 결정은 Slack · Discord의 멀티 디바이스 알림 표준을 셀프호스팅 Web Push · PWA · Electron 환경에 맞게 도입해 위 네 가지 문제를 근본적으로 해소한다.

## 2. 결정 — 연결 단위 활성·유휴(60초) 및 열람 방 서버 추적

- **실시간 활동 프레임 전송**: 클라이언트가 `/ws/messages` WebSocket으로 아래 프레임을 전송한다.
  ```json
  {
    "type": "presence.activity",
    "activeRoomId": "<uuid | null>",
    "active": true,
    "deviceKind": "desktop"
  }
  ```
- **클라이언트 유휴 판정(60초)**:
  - 창이 보이고 포커스를 가진 상태(`visibilityState === "visible" && document.hasFocus()`)에서 최근 **60초** 이내 키보드 · 마우스 · 포인터 · 터치 입력이 있으면 `active: true`로 판정한다.
  - 60초간 입력이 없거나 창이 블러 · 숨김 상태로 전환되면 즉시 `active: false, activeRoomId: null`을 전송한다.
  - 활성 상태가 유지되는 동안은 **20초** 스로틀로 heartbeat 프레임을 보내 서버 TTL을 연장한다.
- **서버 추적 및 안전 만료(75초 TTL)**:
  - `server/src/shared/security/presence-tracker.ts`가 `connectionId` 단위로 `deviceKind` (`"desktop" | "mobile"`), `viewingRoomId`, `lastActiveAtMs`를 보관한다.
  - 브라우저 크래시 · 절전 · 네트워크 단절로 해제 프레임이 오지 않더라도 서버 기준 **75초**가 지나면 자동으로 유휴 처리해 AFK 알림 누락을 막는다.
- **핵심 라우팅 판정**:
  - `isUserActivelyViewingRoom(userId, roomId, nowMs)`: 어느 기기에서든 해당 `roomId`를 활성 열람 중이면 해당 사용자의 **모든 기기(PC · 모바일 · 워치)**로 일반 채팅 및 일반 멘션 Web Push 발송을 생략한다.
  - `hasActiveDesktopClient(userId, nowMs)`: 데스크톱/PC 웹 연결 중 활성 상태가 있으면 모바일 푸시 지연 · 취소 정책의 대상이 된다.

## 3. 결정 — PC 활성 시 모바일 푸시 지연·취소

- **개인 설정 필드 추가(마이그레이션 불필요)**: `user_preferences.notification_prefs_json`(JSONB)에 `mobilePushDelaySeconds` (`0 | 15 | 30 | 60`, 기본값 `15`)를 추가한다. 기존 저장값에 필드가 없으면 `15`초로 해석한다.
- **모바일 기기 판별**: 기존 `push_subscriptions` 스키마를 유지한다. `PushSubscription.isMobileDevice()` 도메인 메서드가 `provider ∈ {fcm, apns}`이거나 `deviceLabel`에 모바일 OS 키워드(`android`, `ios`, `iphone`, `ipad`)가 포함된 경우 모바일 기기로 판별한다.
- **지연 · 취소 흐름**:
  - `hasActiveDesktopClient(userId)`가 `true`이고 `mobilePushDelaySeconds > 0`이며 해당 방을 현재 열람 중이지 않을 때:
    1. 데스크톱 구독에는 일반 정책대로 즉시(연타 묶음 후) 발송한다.
    2. 모바일 구독에는 `mobilePushDelaySeconds` 뒤 발송을 예약한다.
    3. 예약 만료 전에 사용자가 해당 방을 읽음 처리(`room.read` WS / `PATCH /read`), 메시지 전송(`sendMessage`), 또는 방 진입(`presence.activity`로 `activeRoomId === roomId`)을 수행하면 대기 중인 모바일 푸시 예약을 즉시 취소한다.
    4. 만료 시점까지 미확인 상태이면 그 시점에 모바일 구독으로 발송한다.
- **예외**: 에이전트 쓰기 승인 요청(`priority: "approval"`)과 테스트 푸시는 지연 · 억제 없이 모든 활성 기기로 즉시 발송한다.

## 4. 결정 — 서버 측 연타 묶음(2초 Debounce) + 10초 쿨다운 Trailing 요약

브라우저 `userVisibleOnly: true` 규격을 지키고 OS별 `silent` 재팝업 차이를 없애기 위해, 일반 채팅(`dispatchChatPush`)의 발송 빈도는 Service Worker가 아니라 **서버 스케줄러(`ChatPushCoalescer`)**에서 원천 제어한다.

- **1단계 — 2초 버스트 묶음 (`BURST_DEBOUNCE_MS = 2_000`, 상한 `MAX_BURST_WAIT_MS = 4_000`)**:
  - `(userId, roomId)` 키에 첫 메시지가 도착하면 2초 버퍼에 적재한다.
  - 2초 안에 같은 방의 추가 메시지가 오면 버퍼에 합치고 타이머를 재설정한다. 단 최초 도착 시각으로부터 최대 4초를 넘겨 지연시키지 않는다.
  - 만료 직전 `isUserActivelyViewingRoom`과 취소 여부를 재검사해 이미 읽었으면 발송하지 않는다.
  - 1건이면 원문 그대로, 2건 이상이면 제목에 `(${count})`를 붙이고 본문에 직전 · 최신 요약(최대 120자)을 담아 **단 1회** 발송한다.
- **2단계 — 10초 쿨다운 + 미확인 Trailing 1회 요약 (`ROOM_COOLDOWN_MS = 10_000`)**:
  - 직전 발송 시각으로부터 10초 이내에 후속 메시지가 도착하면 즉시 발송하지 않고 버퍼에만 누적한다.
  - 10초 쿨다운 종료 시점에 사용자가 아직 방을 읽지 않았고 버퍼에 미발송 메시지가 남아 있으면 **마지막 1회만 요약 발송**한다(`tag: cowork:room:<roomId>`). 이미 읽었으면 버퍼를 비우고 발송하지 않는다.
- **예외**: `@멘션` · 에이전트 승인 요청 · 예약 완료(`dispatchNotificationPush`)와 테스트 푸시는 2초 묶음 · 10초 쿨다운 없이 즉시 발송한다.
- **클라이언트 실시간 폴백 · Electron 일관성**: `NotificationRuntimeSync`도 동일한 방 단위 2초 묶음 + 10초 쿨다운(쿨다운 중 `showOsNotification` 재호출 금지, 만료 시 미확인 1회 요약)을 적용해 데스크톱 앱과 웹/PWA UX를 일치시킨다.

## 5. 결정 — 방 열람/읽음 시 로컬 알림센터 자동 정리

- 웹/PWA에서 사용자가 대화방을 열거나 읽음 처리하면 Service Worker로 `{ type: "cowork:close-room-notifications", roomId, roomPublicId }` 메시지를 보낸다. Service Worker는 `registration.getNotifications()`에서 일치하는 `tag` 또는 `data.roomId` / `data.roomPublicId` 알림을 모두 `close()`한다.
- Electron 데스크톱 앱은 `desktopBridge.notifications.clearRoom({ roomId })` IPC를 추가해 해당 방의 활성 네이티브 알림을 즉시 닫는다.

## 6. 데이터 모델 및 검토한 대안

- **DB 마이그레이션 없음**: 기존 `0001..0028` 마이그레이션을 수정하지 않으며, 신규 마이그레이션도 추가하지 않는다. 설정 확장은 `user_preferences.notification_prefs_json` JSONB로 수용하고, 기기 분류는 기존 `push_subscriptions` 컬럼으로 수행한다.
- **검토하고 기각한 대안**:
  1. **SW `silent: true` 재호출 유지**: Windows 11 등 일부 OS에서 무음 갱신도 토스트 배너가 다시 뜨고, SW가 수신 후 알림을 버리는 패턴은 `userVisibleOnly: true` 정책 위반 위험이 있어 기각했다.
  2. **유휴 시간 없는 창 포커스 억제**: PC에 채팅방을 열어 둔 채 자리를 비웠을 때 모바일과 워치 알림이 영구 누락되므로 기각했다.
  3. **Trailing 요약 없는 단순 10초 스킵**: 짧은 첫 메시지 직후 이어지는 핵심 내용을 영영 놓치게 되므로 기각했다.
  4. **Redis / 외부 지연 큐 도입**: ADR-0001의 2컨테이너(`cowork-app` + `postgres`) 셀프호스팅 단순성 원칙을 유지하기 위해 인메모리 구현으로 시작하고, 다중 인스턴스 확장 시 교체할 수 있도록 경량 모듈 경계를 둔다.

## 7. 후속 구현 범위

상세 요구사항과 구현 설계는 아래 문서를 따른다.

- 기능 명세 (Use-Case 3.0): [`docs/specs/notifications/spec.md`](../specs/notifications/spec.md)
- 구현 설계: [`docs/specs/notifications/design.md`](../specs/notifications/design.md)
