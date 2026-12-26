---
name: cowork-app-builder
description: "Cowork 인앱 플랫폼(ADR-0007 · ADR-0009) 규격에 맞춰 외부 미니앱(Tier 1 무인증 · Tier 2 OAuth 2.0 PKCE SSO + 파운데이션 API)과 저장소 자동 발견용 cowork-app.json을 설계·구현·연동할 때 사용합니다."
audience: dev
autonomy: advisory
tier: product
---

# Cowork 인앱 빌더 가이드 (`cowork-app-builder`)

Cowork은 사내·팀용 미니앱을 외부 서버(또는 별도 포트)에서 독립 운영하되, **Cowork 워크스페이스 안에서 하나의 앱처럼 실행·인증·알림·파일 저장·즐겨찾기를 통합**할 수 있는 인앱 플랫폼입니다.

## 1. 인증 단계 선택

| 단계 | `authMode` | 적합한 앱 | 동작 |
| --- | --- | --- | --- |
| **Tier 1** | `"none"` | 사내 계산기, 디자인 시스템 문서, 단순 현황판, 정적 도구 | Cowork iframe으로 즉시 로드 (`postMessage`로 테마·딥링크 수신) |
| **Tier 2** | `"oauth"` | 근태·연차, 회의실 예약, 결재, 팀 도구 | OAuth 2.0 Authorization Code + PKCE(S256) 1클릭 승인 후 파운데이션 API 호출 |

## 2. Git-First 자동 발견 규격 (`cowork-app.json`)

저장소 루트(`cowork-app.json`) 또는 `apps/<slug>/cowork-app.json`에 매니페스트를 선언하고 Cowork `/admin/git`에서 해당 저장소를 연결하면 자동으로 감지됩니다.

```json
{
  "schemaVersion": 1,
  "slug": "leave-mini",
  "title": "근태 · 연차",
  "description": "연차 신청, 잔여 일수 확인 및 승인 관리 미니앱",
  "version": "1.0.0",
  "launchUrl": "https://leave.example.com",
  "adminUrl": "https://leave.example.com/admin",
  "mcpUrl": "https://leave.example.com/mcp",
  "capabilities": ["ui", "mcp"],
  "authMode": "oauth",
  "requestedScopes": ["identity:read", "notifications:write", "files:write"],
  "allowedOrigins": ["https://leave.example.com"],
  "tags": ["hr", "leave"]
}
```

### 3중 보안 승인 경계 (ADR-0009)

1. **최초 감지 시 미설치 대기 (`pending_install`)**: 저장소에 `cowork-app.json`이 처음 나타나면 관리자가 익스텐션 상세에서 **`설치 · SSO 활성화`**를 누르기 전까지 OAuth 클라이언트를 발급하거나 일반 팀원에게 노출하지 않습니다.
2. **스코프 증가 · Origin 변경 시 재승인 격리 (`pending_reapproval`)**: 이미 설치된 앱의 `requestedScopes`가 늘어나거나 `launchUrl` · `adminUrl` · `mcpUrl`의 Origin이 바뀌면 실행 중인 설정을 유지한 채 관리자 재승인을 요청합니다.
3. **원본 연결 끊김 시 무중단 경고 (`source_disconnected`)**: 저장소에서 파일이 사라지거나 토큰이 만료돼도 실행 중인 앱·OAuth를 즉시 끊지 않고 경고 배지로 알립니다.

- `adminUrl`을 선언하면 설치 후 Cowork 운영·관리 사이드바에 해당 앱의 관리 메뉴가 자동 연결됩니다.
- 앱 내부 역할(예: 연차 승인권자)은 Cowork 평면 그룹과 섞지 않고, 앱 자체 DB에서 `(iss, sub)` 기준으로 관리합니다.

## 3. 호스트 ↔ 인앱 브리지 규약 (`sdk/cowork-app-sdk/index.ts`)

1. 인앱 로드 직후 `bridge.ready()` 호출 → 호스트가 `cowork:host:init` (`mode`, `deepLinkPath`, `user`) 응답.
2. 로그인이 필요하면 `bridge.requestAuth({ clientId, scopes })` 호출 → 호스트가 1클릭 동의 시트 표시 후 `code` + `codeVerifier` 반환.
3. 인앱 서버가 `POST <COWORK_URL>/api/v1/oauth/token`으로 `accessToken` 교환 후 파운데이션 API 호출:
   - `GET /api/v1/oauth/userinfo`: `{ iss, sub, email, displayName, role, groups }`
   - `POST /api/v1/foundation/notifications`: `{ userIds?, groupIds?, title, body?, deepLinkPath? }`
   - `POST /api/v1/foundation/files` / `GET /api/v1/foundation/files/:id/raw`: 앱 슬러그 격리 CAS 파일 저장
   - `GET /api/v1/foundation/ontology/entities`: 조직 온톨로지 읽기

## 4. 보안 체크리스트

- `window.parent.postMessage` 수신 시 반드시 `event.origin === COWORK_ORIGIN` 검증.
- 서드파티 쿠키에 의존하지 않고 `Authorization: Bearer <accessToken>` 또는 인앱 자체 세션 토큰 사용.
- `deepLinkPath`는 `/`로 시작하는 상대 경로만 사용 (예: `/requests/42`).
