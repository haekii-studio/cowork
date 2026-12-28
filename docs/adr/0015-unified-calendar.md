# ADR-0015: 통합 캘린더 바운디드 컨텍스트 및 Foundation Calendar API

- **상태**: 채택됨 (Accepted)
- **일자**: 2026-12-28
- **선행 ADR**: [ADR-0007](0007-in-app-platform-and-foundation.md), [ADR-0010](0010-ui-v2-and-admin-ia.md), [ADR-0014](0014-unified-plugin-nm-model.md)

## 1. 맥락

Cowork 워크스페이스의 일정은 워크스페이스 공통 일정, 팀 일정, 개인 일정, 외부 플러그인이 연동하는 업무 일정(휴가·배포·마일스톤 등), 대한민국 법정·대체공휴일처럼 출처와 권한이 서로 다르다.

4단계 통합 캘린더를 도입하면서 다음 기준을 동시에 만족해야 했다.

1. **비순환 컨텍스트 DAG 유지**: 캘린더는 다른 상위 업무 컨텍스트(`catalog`, `mcp`, `assistant`, `feed`)에 의존하지 않는 독립 파운데이션 컨텍스트여야 한다.
2. **읽기·쓰기 경계 분리**: 외부 플러그인이 동기화한 일정은 원본 시스템이 단일 원본(SSOT)이므로 Cowork 내에서 임의로 수정할 수 없는 읽기 전용 레이어로 격리하고, 딥링크를 통해 원본 화면으로 이동해야 한다.
3. **반복 일정 및 프라이버시 안전장치**: `rrule` 반복 전개는 과도한 조회 기간·발생 건수로 인한 부하를 상한으로 차단해야 하며, 동료 일정 겹쳐보기(`overlayUserIds`)에서는 타인의 비공개(`private`) 일정을 절대 노출하지 않아야 한다.
4. **채널 자동화 축과의 분리**: 에이전트 예약 실행(`bot_schedules`)은 캘린더 일정과 성격이 다르므로 혼합하지 않는다.

## 2. 결정

### 2.1 신규 바운디드 컨텍스트 `modules/calendar`

- `server/src/modules/calendar/`를 신설하고 `AppModule`에 등록한다.
- 의존 방향은 `calendar → identity`, `calendar → shared`만 허용하는 비순환 DAG로 고정한다.
- `server/test/architecture-boundary.spec.ts`의 `isFoundation` 목록에 `modules/calendar/`를 추가해 상위 컨텍스트 역참조를 자동으로 차단한다.
- 타 컨텍스트와의 팀 조회 협업을 위해 `IdentityFacade`에 `listUserTeamIds(userId)`와 `listAllTeams()` 공개 계약을 추가한다.

### 2.2 데이터 모델 (`0023_calendar.sql`)

기적용 마이그레이션(`0001..0022`)은 수정하지 않고 멱등 마이그레이션 `server/drizzle/0023_calendar.sql`을 추가한다.

- **`calendars`**: `scope_type` (`'workspace' | 'team' | 'personal' | 'external'`), 색상 토큰, 소유 멤버(`owner_user_id`), 팀(`team_id`), 외부 플러그인 식별자(`source_app_slug`), 기본·읽기 전용 플래그, 소프트 삭제(`deleted_at`).
  - 부분 유니크 인덱스로 `source_app_slug`(외부 캘린더 1:1), `team_id`(팀 캘린더), `owner_user_id`(개인 기본 캘린더), 기본 워크스페이스 캘린더의 중복 생성을 방지한다.
- **`calendar_events`**: `calendar_id`, `external_id`, 제목·설명·장소, `starts_at`/`ends_at`, `all_day`, `timezone`, `rrule`, `exdates_json`, `visibility` (`'default' | 'public' | 'private'`), `source_app_slug`, `deep_link_path`, 대상 멤버/팀 JSON, `is_read_only`, `deleted_at`.
  - `(calendar_id, external_id)` 부분 유니크 인덱스로 Foundation API 멱등 upsert를 보장한다.
- **`calendar_event_attendees`**: `(event_id, user_id)` 복합 PK와 RSVP 상태(`accepted | declined | tentative | needs_action`).
- **`calendar_layer_prefs`**: `(user_id, layer_key)` 복합 PK로 멤버별 레이어 표시 여부와 색상 오버라이드를 저장한다.

### 2.3 코어 기능 및 API (`/api/v1/calendar/*`)

- **레이어 구성**: 기본 워크스페이스 캘린더와 개인 기본 캘린더는 최초 조회 시 멱등하게 자동 생성한다. 소속 팀 캘린더, 외부 캘린더, 가상 내장 공휴일 레이어(`builtin:kr-holidays`)를 함께 반환한다.
- **반복 일정(`rrule`) 및 상한**: `rrule` 라이브러리로 조회 시점에 동적 전개하며, 조회 기간 최대 **400일**, 이벤트당 최대 **500건** 캡을 강제한다. `exdates`로 특정 일자 단건 제외(`DELETE ?excludeDate=YYYY-MM-DD`)를 지원한다.
- **대한민국 공휴일 내장 레이어**: 2025~2028년 법정·대체공휴일 데이터셋을 순수 도메인 정책으로 제공한다.
- **동료 일정 겹쳐보기(`overlayUserIds`)**: 활성 멤버의 일정 중 `visibility !== 'private'`인 일정만 `overlayUserId`/`overlayUserName` 메타데이터와 함께 반환한다.
- **`.ics` 내보내기/가져오기**: RFC 5545 직렬화·파싱을 순수 도메인 정책으로 구현하며, 가져오기 시 **1MiB · 최대 200건** 상한을 적용한다.

### 2.4 Foundation Calendar API (`/api/v1/foundation/calendar/*`)

- OAuth 스코프 `"calendar:write"`를 `ALL_OAUTH_SCOPES` 및 관련 스키마에 추가한다.
- `OAuthScopeGuard` + `@RequireOAuthScopes("calendar:write")`로 보호한다.
- `PUT /api/v1/foundation/calendar/events/:externalId`: 호출한 플러그인(`oauth.appSlug`) 기준 외부 캘린더를 자동 보장하고, `isReadOnly: true` 강제 및 `(calendar_id, external_id)` 멱등 upsert를 수행한다.
- `DELETE /api/v1/foundation/calendar/events/:externalId`: 호출한 플러그인(`oauth.appSlug`) 소유 이벤트만 소프트 삭제하며, 타 플러그인 이벤트 접근은 차단한다.
- `deepLinkPath`는 `/`로 시작하는 상대 경로만 허용하며 `//`, 제어문자, 백슬래시, 외부 스킴을 차단해 오픈 리다이렉트를 방지한다.

### 2.5 향후 방향

- **에이전트 캘린더 도구**: 코어 기능 일괄 도구화 단계에서 `CalendarFacade`를 통해 안전 권한 경계 안에서 연결한다.
- **에이전트 예약 실행(`bot_schedules`) 분리 유지**: 채널 자동화 실행 스케줄은 캘린더 이벤트와 혼합하지 않고 기존 메시징/채널 자동화 축으로 독립 유지한다.

## 3. 검토한 대안

- **`bot_schedules`와 `calendar_events` 통합**: 자동화 프롬프트 실행 주기와 사람의 일정은 권한·생명주기·RSVP 개념이 전혀 달라 결합도가 높아지므로 기각했다.
- **외부 플러그인의 코어 캘린더 직접 쓰기 허용**: 플러그인이 워크스페이스/개인 일정을 오염시키거나 중복 삭제할 위험이 있어 플러그인별 읽기 전용 외부 캘린더 격리 방식을 채택했다.
- **반복 일정을 물리 행으로 미리 펼쳐 저장**: 무한 반복 규칙을 표현할 수 없고 수정·제외 비용이 크므로 조회 시점 동적 전개 + 조회 창·건수 상한 방식을 채택했다.

## 4. 후속 영향

- 데이터베이스 스키마는 `0023_calendar.sql` 및 `server/src/shared/persistence/schema.ts`와 동기화된다.
- `server/package.json`에 `rrule` 의존성이 추가된다.
- `server/test/calendar.spec.ts`가 도메인 규칙, 코어 CRUD/프라이버시, Foundation API 격리·멱등성을 검증하며, `server/test/architecture-boundary.spec.ts`가 11개 AST 경계 규칙과 비순환 DAG를 영구 보호한다.
