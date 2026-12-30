# 인앱 플랫폼 및 파운데이션 명세 (Use-Case 3.0)

- **관련 ADR**: [0007-in-app-platform-and-foundation.md](../../adr/0007-in-app-platform-and-foundation.md), [0017-in-app-browser-permissions.md](../../adr/0017-in-app-browser-permissions.md)

## 목표

Cowork 자체 호스팅 인스턴스에 **최소 파운데이션(사용자·초대·평면 그룹·OTP·사내 SSO·알림·파일 볼륨·감사 로그·SMTP)**을 구축하고, 빌더가 제작한 무인증·인증 인앱을 조직 마켓에 등록·설치·실행할 수 있게 합니다.

## 액터

- **운영자 (`owner` / `admin`)**: 조직원 초대, 평면 그룹 관리, SMTP 설정, 인앱 등록·승인·접근 그룹 통제, `운영 · 관리` 내 앱별 설정(`adminUrl`) 관리를 수행합니다.
- **일반 구성원 (`member`)**: 이메일/비밀번호 또는 이메일 OTP로 로그인하고, 허용된 인앱을 설치·실행하며, 최초 1클릭 권한 동의 후 통합 알림함에서 딥링크로 업무를 처리합니다.
- **빌더 (및 빌더의 코딩 에이전트)**: Cowork 인앱 규격(`cowork-app.json` + Bridge SDK + OAuth 2.0 PKCE)에 맞춰 외부 서버 또는 정적 인앱을 제작하고 Cowork 마켓에 등록합니다.
- **외부 인앱 서버**: Cowork이 발급한 OAuth Bearer 토큰으로 사용자 정보 조회, 알림 발송, 파일 업로드/다운로드, 온톨로지 조회 API를 호출합니다.

## 유스케이스 슬라이스

### UC-01. 조직원 초대 · 평면 그룹 · 이메일 OTP 로그인

1. 운영자가 `/admin/users`에서 이메일과 기본 역할을 입력해 초대장을 발송한다(SMTP 미설정 시 1회용 초대 링크를 화면에서 복사).
2. 초대받은 직원이 초대 링크를 열어 계정을 활성화한다.
3. 직원은 로그인 화면에서 이메일+비밀번호 또는 이메일 6자리 OTP 코드(5분 유효, 최대 5회 시도)로 로그인한다.
4. 운영자가 `/admin/groups`에서 트리·직책 없는 평면 그룹(예: `dev`, `finance`)을 만들고 구성원을 배정한다.

### UC-02. 인앱 등록 · 접근 통제 · 조직/개인 설치

1. 운영자 또는 빌더가 마켓스토어(`/catalog`)에서 `app` 유형 항목을 등록한다.
   - 필수: `slug`, `title`, `launchUrl`, `allowedOrigins`, `authMode` (`none` | `oauth`)
   - 선택: `adminUrl`, `mcpUrl`, 요청 스코프(`scopes[]`), 접근 허용 그룹(`allowedGroupIds[]`), 기기 권한(`browserPermissions[]`, 현재 `microphone`만 지원)
2. `authMode = 'oauth'`인 경우 Cowork이 `oauth_clients` 레코드를 생성하고 `clientId`와 1회용 `clientSecret`을 발급한다.
3. 운영자가 조직 기본 설치(`scope = 'org'`)로 설정하거나, 직원이 개인 설치·핀 고정(`scope = 'personal'`)을 하면 사이드바 및 모바일 바텀 바에 앱이 나타난다.
4. `allowedGroupIds`가 지정된 인앱은 해당 그룹 소속 사용자와 운영자에게만 노출·실행된다.
5. 기기 권한은 선언한 앱에만 적용한다. 기존 앱과 선언하지 않은 앱은 마이크를 쓸 수 없다. 승인 권한자가 앱 설정에서 켜고 끌 수 있다.
6. 매니페스트 변경에서 기기 권한이 추가되면 스코프 증가와 같이 재승인 대상으로 판정한다. 재승인 전에는 이전에 승인된 권한만 유지한다.

### UC-03. 인앱 실행 셸 및 Discord 스타일 1클릭 권한 동의 (OAuth 2.0 + PKCE)

1. 사용자가 설치된 인앱(`/apps/:slug`)을 열면 Cowork App Host가 샌드박스 iframe으로 `launchUrl`을 로드하고 현재 테마(`light`/`dark`)를 Bridge로 전달한다.
2. `authMode = 'none'` 인앱은 추가 절차 없이 즉시 사용 가능하다.
   - 마이크를 선언한 앱이면 실행 화면에만 마이크를 위임한다. 실제 사용 전에는 브라우저가 사용자에게 다시 확인한다. `adminUrl` 관리 화면에는 위임하지 않는다.
3. `authMode = 'oauth'` 인앱이 Bridge SDK로 `authorize({ clientId, scopes, codeChallenge })`를 호출한다.
4. Cowork은 `(user_id, client_id)`의 활성 `oauth_grants`가 없으면 네이티브 **권한 동의 시트**를 표시한다. 이미 동일 스코프에 동의했다면 시트를 생략한다.
5. 사용자가 **허용하기**를 누르면 Cowork 서버가 60초 유효 `authorization_code`를 발급하고 `postMessage`로 인앱에 전달한다.
6. 외부 인앱 서버가 `POST /api/v1/oauth/token`으로 `code` + `code_verifier`를 교환해 `access_token`과 `refresh_token`을 발급받고, `GET /api/v1/oauth/userinfo`로 `coworkUserId`·이름·이메일·Cowork 역할을 확인한다.
7. 직원이 퇴사(`is_active = false`)하거나 내 계정에서 앱 연결을 해제하면 해당 사용자의 `oauth_grants` 및 `oauth_tokens`가 즉시 무효화된다.

### UC-04. 통합 알림함 및 인앱 딥링크

1. 외부 인앱 서버가 `notifications:write` 스코프 토큰으로 `POST /api/v1/foundation/notifications`를 호출해 특정 사용자 또는 그룹에 알림을 발송한다(`title`, `body`, `deepLinkPath`).
2. 수신자의 Cowork 헤더·모바일 알림함에 안 읽은 배지가 갱신된다.
3. 수신자가 알림 항목을 클릭하면 읽음 처리와 동시에 Cowork App Host가 `/apps/:appSlug?path=<deepLinkPath>`를 열어 인앱의 해당 상세 화면으로 이동한다.

### UC-05. 앱별 격리 파일 저장소 (CAS 볼륨)

1. 외부 인앱 서버가 `files:write` 스코프 토큰으로 파일(예: 증빙 서류, 첨부 이미지)을 업로드하면 Cowork이 기존 CAS 저장소에 SHA-256 중복 제거 저장하고 `app_files` 메타와 `fileId`를 반환한다.
2. 파일 조회·다운로드 시 Cowork은 토큰의 `client_id`(`app_slug`)와 요청자 권한이 일치할 때만 스트리밍을 허용해 타 앱의 파일 접근을 차단한다.

### UC-06. `운영 · 관리` 내 인앱 설정 진입점 (`adminUrl`)

1. `adminUrl`이 등록된 인앱이 설치되어 있으면 Cowork `운영 · 관리` 사이드바 하위에 **"앱 설정"** 섹션으로 해당 앱이 자동 표시된다.
2. 운영자가 해당 항목을 클릭하면 Cowork 관리 셸 안에서 해당 인앱의 `adminUrl`이 실행된다.

### UC-07. 공용 감사 로그

1. 로그인(비번/OTP), 초대 생성·수락, OAuth 동의·철회, 인앱 등록·설치, 파일 업로드/삭제 같은 핵심 보안 이벤트가 `audit_logs`에 기록된다.
2. 운영자가 `/admin/audit-logs`에서 유형·사용자·기간별로 조회한다.
