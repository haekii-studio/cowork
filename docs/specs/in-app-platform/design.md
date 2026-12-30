# 인앱 플랫폼 및 파운데이션 설계

- **관련 ADR**: [0007-in-app-platform-and-foundation.md](../../adr/0007-in-app-platform-and-foundation.md), [0017-in-app-browser-permissions.md](../../adr/0017-in-app-browser-permissions.md)
- **관련 명세**: [spec.md](spec.md)

## 1. 데이터베이스 마이그레이션 설계 (`server/drizzle/0008_foundation_in_app_platform.sql`)

기존 마이그레이션(`0001`~`0007`)을 수정하지 않고 `0008` 신규 SQL로 모든 파운데이션·인앱 스키마를 추가합니다.

### 1.1 `identity` 확장 (초대 · 평면 그룹 · OTP · OAuth 2.0)

- `users`: `password_hash`를 `DROP NOT NULL` 처리해 이메일 OTP 전용 계정을 허용.
- `user_invitations`:
  - `id uuid PK`, `email text NOT NULL`, `role text NOT NULL`, `invited_by uuid NOT NULL REFERENCES users(id)`, `token_hash text NOT NULL UNIQUE`, `expires_at timestamptz NOT NULL`, `accepted_at timestamptz`, `revoked_at timestamptz`, `created_at timestamptz`
  - 부분 유니크 인덱스: `ON user_invitations (lower(email)) WHERE accepted_at IS NULL AND revoked_at IS NULL`
- `groups`:
  - `id uuid PK`, `slug text NOT NULL`, `name text NOT NULL`, `description text`, `created_at timestamptz`, `updated_at timestamptz`, `deleted_at timestamptz`
  - 부분 유니크 인덱스: `ON groups (slug) WHERE deleted_at IS NULL`
- `group_members`:
  - `group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE`, `user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `created_at timestamptz`, `PRIMARY KEY (group_id, user_id)`
- `auth_otps`:
  - `id uuid PK`, `email text NOT NULL`, `code_hash text NOT NULL`, `purpose text NOT NULL CHECK (purpose IN ('login', 'password_reset'))`, `attempts integer NOT NULL DEFAULT 0`, `expires_at timestamptz NOT NULL`, `used_at timestamptz`, `created_at timestamptz`
- `oauth_clients`:
  - `id uuid PK`, `client_id text NOT NULL UNIQUE`, `client_secret_hash text`, `app_slug text NOT NULL`, `name text NOT NULL`, `redirect_uris text[] NOT NULL DEFAULT '{}'`, `allowed_origins text[] NOT NULL DEFAULT '{}'`, `allowed_scopes text[] NOT NULL DEFAULT '{}'`, `is_active boolean NOT NULL DEFAULT true`, `created_at timestamptz`, `updated_at timestamptz`
- `oauth_grants`:
  - `id uuid PK`, `user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `client_id text NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE`, `approved_scopes text[] NOT NULL DEFAULT '{}'`, `created_at timestamptz`, `updated_at timestamptz`, `revoked_at timestamptz`
  - 부분 유니크 인덱스: `ON oauth_grants (user_id, client_id) WHERE revoked_at IS NULL`
- `oauth_tokens`:
  - `id uuid PK`, `grant_id uuid NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE`, `token_type text NOT NULL CHECK (token_type IN ('code', 'access', 'refresh'))`, `token_hash text NOT NULL UNIQUE`, `scopes text[] NOT NULL DEFAULT '{}'`, `pkce_challenge text`, `pkce_method text`, `redirect_uri text`, `expires_at timestamptz NOT NULL`, `used_at timestamptz`, `revoked_at timestamptz`, `created_at timestamptz`

### 1.2 `catalog` 확장 (인앱 명세 · 설치)

- `catalog_items`: `item_type` CHECK 제약에 `'app'` 추가.
- `app_manifests`:
  - `catalog_item_id uuid PRIMARY KEY REFERENCES catalog_items(id) ON DELETE CASCADE`
  - `launch_url text NOT NULL`, `admin_url text`, `mcp_url text`
  - `allowed_origins text[] NOT NULL DEFAULT '{}'`
  - `auth_mode text NOT NULL DEFAULT 'none' CHECK (auth_mode IN ('none', 'oauth'))`
  - `oauth_client_id text` (느슨한 값 참조, `auth_mode = 'oauth'`일 때만 설정)
  - `requested_scopes text[] NOT NULL DEFAULT '{}'`
  - `browser_permissions text[] NOT NULL DEFAULT '{}'` (`0026`에서 추가, 허용 값 `microphone`, 빈 배열이면 기기 권한 없음)
  - `allowed_group_ids uuid[] NOT NULL DEFAULT '{}'` (빈 배열이면 전 직원 허용)
- `app_installations`:
  - `id uuid PK`, `catalog_item_id uuid NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE`, `scope text NOT NULL CHECK (scope IN ('org', 'personal'))`, `user_id uuid REFERENCES users(id) ON DELETE CASCADE`, `pinned boolean NOT NULL DEFAULT false`, `installed_at timestamptz NOT NULL DEFAULT now()`
  - 부분 유니크 인덱스 2개:
    - `ON app_installations (catalog_item_id) WHERE scope = 'org'`
    - `ON app_installations (catalog_item_id, user_id) WHERE scope = 'personal'`

### 1.3 파운데이션 (`notifications` · `storage` · `audit` · SMTP 설정)

- `notifications`:
  - `id uuid PK`, `user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `app_slug text`, `title text NOT NULL`, `body text NOT NULL DEFAULT ''`, `deep_link_path text`, `read_at timestamptz`, `created_at timestamptz NOT NULL DEFAULT now()`
  - 인덱스: `(user_id, read_at, created_at DESC)`
- `app_files`:
  - `id uuid PK`, `app_slug text NOT NULL`, `owner_user_id uuid NOT NULL REFERENCES users(id)`, `file_name text NOT NULL`, `blob_sha256 text NOT NULL`, `mime_type text NOT NULL`, `size_bytes integer NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()`, `deleted_at timestamptz`
  - 인덱스: `(app_slug, owner_user_id, created_at DESC) WHERE deleted_at IS NULL`
- `audit_logs`:
  - `id uuid PK`, `actor_user_id uuid REFERENCES users(id)`, `app_slug text`, `action text NOT NULL`, `target_type text`, `target_id text`, `metadata_json jsonb NOT NULL DEFAULT '{}'`, `ip_address text`, `created_at timestamptz NOT NULL DEFAULT now()`
  - 인덱스: `(created_at DESC)`, `(action, created_at DESC)`
- `workspace_smtp_settings` (단일 행, 비밀번호 암호화 또는 환경변수 폴백):
  - `id integer PRIMARY KEY CHECK (id = 1)`, `enabled boolean NOT NULL DEFAULT false`, `host text`, `port integer`, `secure boolean NOT NULL DEFAULT true`, `username text`, `password_encrypted text`, `from_address text`, `updated_at timestamptz NOT NULL DEFAULT now()`

## 2. 백엔드 바운디드 컨텍스트 및 비순환 의존 방향

`docs/guides/server-nestjs.md`의 11개 AST 경계 규칙을 유지하며 아래 DAG를 따릅니다.

```
identity (user · invitation · group · otp · oauth · pat · project)   ← 타 모듈 의존 없음
ontology                                                              ← 타 모듈 의존 없음
storage (shared CAS 승격 + app_files)                                 → identity
notifications                                                         → identity
audit                                                                 → identity
branding (+ smtp 설정 · MailSenderPort)                               → identity
catalog (+ app_manifests · app_installations)                         → identity, ontology, storage, audit
mcp                                                                   → identity, ontology, catalog
assistant (후순위)                                                     → identity, ontology, catalog, notifications
```

- `notifications`와 `storage`는 `catalog`를 import하지 않고 `app_slug` 값 객체만 검증해 순환 의존을 원천 차단합니다.
- OAuth Access Token 검증 가드(`OAuthScopeGuard`)는 `identity`가 공개 계약(`IdentityFacade.verifyOAuthAccessToken`)으로 노출하고, `notifications` · `storage` · `ontology` 컨트롤러가 이를 통해 스코프(`identity:read`, `notifications:write`, `files:read`, `files:write`, `ontology:read`)를 검사합니다.

## 3. OAuth 2.0 + PKCE & Bridge SDK 프로토콜

### 3.1 표준 HTTP 엔드포인트

- `POST /api/v1/oauth/authorize/decide` (Cowork 로그인 세션 필수): 동의 여부 확인 후 `authorization_code` 발급(이미 동의 시 자동 발급)
- `POST /api/v1/oauth/token` (공개 · `code` + `code_verifier` + `client_id` [+ `client_secret`] 또는 `refresh_token`): `access_token`, `refresh_token`, `expires_in`, `scope`, `iss` 반환
- `POST /api/v1/oauth/revoke`: 토큰·동의 즉시 회수
- `GET /api/v1/oauth/userinfo` (Bearer `identity:read`): `{ sub, iss, email, displayName, role, groups }` 반환
- `POST /api/v1/foundation/notifications` (Bearer `notifications:write`): 개인 또는 그룹 대상 알림 발송
- `POST /api/v1/foundation/files` / `GET /api/v1/foundation/files/:id` (Bearer `files:write` / `files:read`): 앱별 격리 파일 업로드·스트리밍
- `GET /api/v1/foundation/ontology/entities` (Bearer `ontology:read`): 조직 온톨로지 읽기 전용 조회

### 3.2 `postMessage` Bridge 계약 (Cowork Host ↔ iframe 인앱)

모든 메시지는 등록된 `allowed_origins`와 `event.origin`을 1:1 대조합니다.

| 방향 | 메시지 타입 | 페이로드 |
| --- | --- | --- |
| App → Host | `cowork:ready` | `{ sdkVersion }` |
| Host → App | `cowork:context` | `{ theme: "light" \| "dark", appSlug, deepLinkPath, locale, safeArea }` |
| App → Host | `cowork:authorize` | `{ requestId, clientId, scopes, codeChallenge, codeChallengeMethod: "S256" }` |
| Host → App | `cowork:authorize:result` | `{ requestId, code }` 또는 `{ requestId, error: "access_denied" }` |
| App → Host | `cowork:toast` | `{ title, color }` |
| App → Host | `cowork:navigate` | `{ path }` (Cowork URL 쿼리 동기화) |

## 4. 프론트엔드 UI 및 빌더 배포물

1. **App Host (`web/src/pages/_app/apps/$slug.tsx`)**:
   - 샌드박스 iframe(`allow-scripts allow-forms allow-same-origin allow-popups allow-downloads`) + `postMessage` 브리지 컨트롤러 + 1클릭 **OAuth 동의 시트(Haekii UI `ModalDialog`)**.
   - 승인된 `browserPermissions`만 iframe `allow` 속성으로 위임합니다. Origin을 적지 않아 `src` Origin에만 적용되며, 대기 중인 `pendingManifest` 값과 `adminUrl` 화면에는 적용하지 않습니다.
   - 모바일: 상단 글래스 `← 뒤로 / 앱 이름 / ⋯(새로고침 · 새 창 · 권한 해제)` 헤더 + 전체 화면 실행.
2. **통합 알림함**:
   - 헤더·모바일 알림 벨 + 안 읽은 카운트 배지 + 알림 클릭 시 `deepLinkPath`로 `/apps/:slug` 즉시 이동.
3. **`운영 · 관리` 앱 설정 메뉴**:
   - `adminUrl`이 있는 설치 앱을 `/admin/apps/:slug`로 자동 연결해 Cowork 관리 셸 안에서 설정 화면 표시.
4. **빌더용 경량 SDK & 에이전트 스킬**:
   - 무의존 단일 파일 브리지(`cowork-app-bridge.ts` / `@cowork/app-sdk` 초안) + 빌더의 코딩 에이전트가 읽고 즉시 호환 인앱을 생성하는 규격 문서·스킬(`cowork-app-builder`).

## 5. 단계별 구현 순서

1. **Phase 2A (백엔드 파운데이션 & SSO)**: `0008` 마이그레이션 → `identity` 확장(초대·평면 그룹·OTP·OAuth 2.0) → `storage` 공용 CAS 승격(`app_files`) → `notifications` → `audit` → `catalog` `app` 유형·설치.
2. **Phase 2B (웹/모바일 셸 & 관리 UI)**: App Host iframe + 1클릭 동의 모달 + 통합 알림함 + 그룹/초대/앱 관리 화면 + 마켓 `app` 등록·설치 UI + `adminUrl` 관리 메뉴.
3. **Phase 2C (빌더 규격 & 1호 파일럿 인앱 검증)**: 경량 Bridge SDK + 빌더 규격 스킬 + 별도 포트의 미니 근태·연차 파일럿 앱으로 전 구간(1클릭 SSO → 파일 첨부 신청 → 알림 → 딥링크 결재) E2E 검증.
