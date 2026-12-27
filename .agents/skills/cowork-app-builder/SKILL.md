---
name: cowork-app-builder
description: Cowork 인앱 플랫폼(ADR-0007) 규격에 맞춰 외부 미니앱(Tier 1 무인증 · Tier 2 OAuth 2.0 PKCE SSO + 파운데이션 API)을 설계·구현·등록할 때 사용합니다.
---

# Cowork 인앱 빌더 가이드

Cowork은 사내·팀용 미니앱을 외부 서버(또는 별도 포트)에서 독립 운영하되, **Cowork 워크스페이스 안에서 하나의 앱처럼 실행·인증·알림·파일 저장을 통합**할 수 있는 인앱 플랫폼입니다.

## 1. 인증 단계 선택

| 단계 | `authMode` | 적합한 앱 | 동작 |
| --- | --- | --- | --- |
| **Tier 1** | `"none"` | 사내 계산기, 단순 현황판, 정적 도구 | Cowork iframe으로 즉시 로드 (`postMessage`로 테마·딥링크 수신) |
| **Tier 2** | `"oauth"` | 근태·연차, 회의실 예약, 결재, 팀 도구 | OAuth 2.0 Authorization Code + PKCE(S256) 1클릭 승인 후 파운데이션 API 호출 |

## 2. 인앱 등록 규격 (`POST /api/v1/apps`)

```json
{
  "slug": "leave-mini",
  "title": "근태 · 연차",
  "description": "연차 신청, 잔여 일수 확인 및 승인 관리 미니앱",
  "launchUrl": "https://leave.example.com",
  "adminUrl": "https://leave.example.com/admin",
  "authMode": "oauth",
  "requestedScopes": ["identity:read", "notifications:write", "files:write"],
  "allowedGroupIds": []
}
```

- `adminUrl`을 지정하고 조직 전체(`org`)로 설치하면 Cowork `/admin/*` 사이드바의 **설치된 앱 관리** 섹션에 자동으로 메뉴가 나타납니다.
- 앱 내부 역할(예: 연차 승인권자)은 Cowork 평면 그룹과 섞지 않고, 앱 자체 DB에서 `(iss, sub)` 기준으로 관리합니다.
- `authMode: "oauth"` 등록 직후 1회 반환되는 `clientId` / `clientSecret`을 앱 서버 환경 변수에 보관합니다.

## 3. 호스트 ↔ 인앱 브리지 규약 (`sdk/cowork-app-sdk/index.ts`)

1. 인앱 로드 직후 `bridge.ready()` 호출 → 호스트가 `cowork:host:init` (`mode`, `deepLinkPath`, `user`) 응답.
2. 로그인이 필요하면 `bridge.requestAuth({ clientId, scopes })` 호출 → 호스트가 1클릭 동의 시트 표시 후 `code` + `codeVerifier` 반환.
3. 인앱이 `POST <DEN_URL>/api/v1/oauth/token`으로 `accessToken` 교환 후 파운데이션 API 호출:
   - `GET /api/v1/oauth/userinfo`: `{ iss, sub, email, displayName, role, groups }`
   - `POST /api/v1/foundation/notifications`: `{ userIds?, groupIds?, title, body?, deepLinkPath? }`
   - `POST /api/v1/foundation/files` / `GET /api/v1/foundation/files/:id/raw`: 앱 슬러그 격리 CAS 파일 저장
   - `GET /api/v1/foundation/ontology/entities`: 조직 지식 허브 읽기

## 4. 보안 체크리스트

- `window.parent.postMessage` 수신 시 반드시 `event.origin === DEN_ORIGIN` 검증.
- 서드파티 쿠키에 의존하지 않고 `Authorization: Bearer <accessToken>` 또는 인앱 자체 세션 토큰 사용.
- `deepLinkPath`는 `/`로 시작하는 상대 경로만 사용 (예: `/requests/42`).
