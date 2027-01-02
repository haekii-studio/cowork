# 스마트 알림 라우팅 및 연타 메시지 묶음 명세 (Use-Case 3.0)

- **관련 ADR**: [0019-smart-notification-routing-and-burst-coalescing.md](../../adr/0019-smart-notification-routing-and-burst-coalescing.md), [0008-unified-messaging-and-rich-editor.md](../../adr/0008-unified-messaging-and-rich-editor.md), [0012-desktop-app-and-local-providers.md](../../adr/0012-desktop-app-and-local-providers.md)
- **구현 설계**: [design.md](design.md)
- **상태**: 구현 완료

## 목표

다중 기기(PC 웹 · 설치형 PWA · Electron 데스크톱 · 모바일 · 워치)에서 **대화 중인 방의 중복 알림을 서버에서 원천 억제**하면서도 **자리 비움 시 알림 누락을 막고**, 연타 메시지는 **2초 묶음 + 10초 쿨다운 Trailing 요약**으로 핵심 내용을 놓치지 않고 조용하게 전달합니다.

## 액터

- **일반 멤버**: 웹/PWA, Electron 데스크톱, 모바일 기기를 오가며 메시지를 송수신하고 알림 설정을 조정합니다.
- **Fellow 서버**: WebSocket 기반 연결별 활성·유휴 상태와 열람 방을 추적하고, 버스트 묶음·쿨다운·모바일 지연/취소를 스케줄링합니다.
- **로컬 클라이언트(SW · Electron)**: 사용자 활동 heartbeat를 보고하고, 방 진입·읽음 시 로컬 알림센터의 기존 방 알림을 닫습니다.

## 유스케이스 슬라이스

### UC-01. 활성 채팅방 실시간 열람 중 멀티 디바이스 중복 알림 억제

- **기본 흐름**:
  1. 사용자가 기기 A(웹, 홈 `/` 분할 뷰, PWA, Electron 중 하나)에서 채팅방 `R`을 열고 최근 60초 내에 입력 활동을 한다.
  2. 기기 A는 `/ws/messages`로 `{ type: "presence.activity", activeRoomId: R, active: true, deviceKind }`를 전송한다(활성 중 20초 스로틀 heartbeat).
  3. 다른 사용자가 방 `R`에 일반 메시지 또는 일반 `@멘션`을 보낸다.
  4. 서버는 `isUserActivelyViewingRoom(userId, R)`이 `true`임을 확인하고 해당 사용자의 **모든 기기(PC · 모바일 · 워치)**로 Web Push 발송을 생략한다.
- **대체 흐름**:
  - **A1 (60초 무입력 유휴 / 창 블러 · 숨김)**: 기기 A가 `active: false, activeRoomId: null`을 전송한다. 이후 도착한 메시지는 정상적으로 푸시 발송된다.
  - **A2 (크래시 · 절전으로 해제 프레임 누락)**: 서버 기준 마지막 활성 시각으로부터 **75초**가 경과하면 자동으로 유휴 처리해 다음 메시지부터 푸시를 재개한다.
  - **A3 (에이전트 쓰기 승인 요청)**: `priority: "approval"` 알림은 열람 여부와 무관하게 우선 발송 규칙에 따라 즉시 전달한다.
- **수용 조건**:
  - 홈(`/`) 분할 뷰에서 방 `R`을 보고 있어도 내부 UUID `activeRoomId`로 정확히 억제된다.
  - 브라우저 `push` 이벤트를 수신한 뒤 SW가 알림을 버리지 않는다(`userVisibleOnly: true` 준수).
  - 60초 유휴 또는 75초 서버 TTL 경과 후에는 모바일 · 데스크톱 푸시가 자동으로 다시 온다.

### UC-02. PC 활성 사용 중 다른 방 메시지의 모바일 푸시 지연·취소

- **기본 흐름**:
  1. 사용자가 PC 기기에서 활발히 작업 중(`hasActiveDesktopClient === true`)이며, 개인 설정 `mobilePushDelaySeconds`가 `15`(기본값)이다.
  2. 사용자가 현재 열어 두지 않은 방 `R2`에 새 메시지가 도착한다.
  3. 서버는 데스크톱 구독에는 즉시(UC-03 버스트 묶음 후) 발송하고, 모바일 구독(`provider ∈ {fcm, apns}` 또는 모바일 OS 라벨)에는 `15초` 뒤 발송을 예약한다.
  4. 사용자가 15초 안에 PC에서 방 `R2`에 진입하거나 읽음 처리(`room.read` / `PATCH /read`)하거나 답장을 보내면 대기 중인 모바일 푸시 예약이 즉시 취소된다.
- **대체 흐름**:
  - **A1 (15초 내 미확인)**: 예약 만료 시점까지 방 `R2`가 읽히지 않았으면 모바일 구독으로 푸시를 발송한다.
  - **A2 (지연 끔 `0초`)**: 사용자가 `mobilePushDelaySeconds = 0`을 선택하면 데스크톱 활성 여부와 무관하게 데스크톱 · 모바일 모두 즉시 발송한다.
  - **A3 (에이전트 쓰기 승인 · 테스트 푸시)**: 지연 없이 모든 활성 기기로 즉시 발송한다.
  - **A4 (PC 유휴 / 미접속)**: `hasActiveDesktopClient === false`이면 모바일에도 지연 없이 즉시 발송한다.
- **수용 조건**:
  - PC에서 다른 방 메시지를 15초 안에 확인하면 모바일 · 워치로 중복 푸시가 가지 않는다.
  - PC를 보다가 바로 자리를 비워 15초 동안 확인하지 않으면 모바일로 정상 도착한다.
  - 기존 `push_subscriptions` 스키마 변경 없이 모바일 기기가 정확히 분류된다.

### UC-03. 연타 메시지 2초 버스트 묶음 + 10초 쿨다운 Trailing 요약

- **기본 흐름**:
  1. 사용자 `U`가 방 `R`을 보고 있지 않을 때 첫 메시지 `m1`이 도착한다.
  2. 서버 `ChatPushCoalescer`가 `(U, R)` 버퍼에 `m1`을 적재하고 **2초** 타이머를 시작한다.
  3. 1초 뒤 `m2`가 도착하면 버퍼에 합치고 타이머를 재설정한다(최초 도착으로부터 최대 **4초** 상한).
  4. 타이머 만료 직전 여전히 미확인·비열람 상태면 제목 `발신자 (2)`와 직전·최신 요약 본문(최대 120자)으로 **단 1회** 발송한다(`tag: fellow:room:<R>`).
  5. 직후 **10초 쿨다운** 중 `m3`, `m4`가 도착하면 즉시 발송하지 않고 버퍼에만 누적한다.
  6. 10초 쿨다운 종료 시점에 사용자가 아직 방 `R`을 읽지 않았으면 `m3`, `m4` 요약을 **마지막 1회** Trailing 발송한다.
- **대체 흐름**:
  - **A1 (단일 메시지)**: 2초 동안 추가 메시지가 없으면 제목에 `(N)` 없이 원문 그대로 1회 발송한다.
  - **A2 (대기 중 읽음/진입)**: 2초 버스트 타이머 또는 10초 쿨다운 종료 전에 방 `R`을 확인하면 버퍼를 비우고 발송하지 않는다.
  - **A3 (`@멘션` · 승인 · 예약 완료 · 테스트)**: 버스트 묶음과 10초 쿨다운 없이 즉시 발송한다.
  - **A4 (Electron / 실시간 폴백)**: Web Push를 사용하지 않는 Electron 데스크톱 앱과 브라우저 폴백도 동일한 방 단위 2초 묶음 + 10초 쿨다운 Trailing 1회 정책을 따른다.
- **수용 조건**:
  - `"잠시만요"` 직후 `"확인 부탁드려요"`가 와도 한 번에 묶이거나 쿨다운 후 Trailing 요약으로 전달되어 핵심 내용이 누락되지 않는다.
  - 쿨다운 중 OS 토스트(`showNotification` / `showOsNotification`)를 `silent: true`로 재호출하지 않는다.

### UC-04. 방 진입·읽음 처리 시 로컬 알림센터 자동 닫기

- **기본 흐름**:
  1. 사용자가 알림센터에 방 `R` 알림이 남아 있는 상태에서 해당 방을 열거나 읽음 처리한다.
  2. 웹/PWA는 Service Worker에 `{ type: "fellow:close-room-notifications", roomId, roomPublicId }` 메시지를 전달하고, SW는 `registration.getNotifications()`에서 일치하는 `tag` 또는 `data.roomId` / `data.roomPublicId` 알림을 모두 `close()`한다.
  3. Electron 데스크톱 앱은 `desktopBridge.notifications.clearRoom({ roomId })` IPC를 호출해 `activeNotificationsByTag`의 해당 방 알림을 닫는다.
- **대체 흐름**:
  - **A1 (다른 방 알림)**: 다른 방의 알림이나 승인 요청 알림(`fellow:notif:*`)은 닫지 않고 유지한다.
- **수용 조건**:
  - 방을 열면 같은 방의 기존 알림 카드가 알림센터에서 자동으로 사라진다.
  - 다른 방 알림은 영향받지 않는다.

### UC-05. 모바일 푸시 지연 시간 설정 조회·저장

- **기본 흐름**:
  1. 사용자가 `/account/notifications` 화면에 진입한다.
  2. `이 기기 푸시 · 브라우저 알림` 섹션 아래(또는 수신 채널 영역)에서 `PC 사용 중 모바일 알림 지연` 옵션(`즉시(0초)` / `15초(권장)` / `30초` / `1분`)을 선택하고 저장한다.
  3. 서버는 `user_preferences.notification_prefs_json.mobilePushDelaySeconds`에 저장하고 이후 `ChatPushCoalescer`에 즉시 반영한다.
- **대체 흐름**:
  - **A1 (기존 사용자 레코드)**: JSONB에 `mobilePushDelaySeconds`가 없으면 기본값 `15`로 반환·적용한다.
  - **A2 (허용되지 않은 값)**: `0 | 15 | 30 | 60` 외 값은 요청 검증(`400`)에서 거부한다.
- **수용 조건**:
  - DB 마이그레이션 없이 설정 조회 · 변경 · 재로그인 복원이 정상 동작한다.
