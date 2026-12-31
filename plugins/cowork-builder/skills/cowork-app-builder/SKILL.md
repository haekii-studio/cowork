---
name: cowork-app-builder
description: "Cowork 인앱 플랫폼(ADR-0007 · ADR-0016) 규격에 맞춰 외부 미니앱(Tier 1 무인증 · Tier 2 OAuth 2.0 PKCE SSO + 5대 Foundation API)을 설계·구현·연동할 때 사용한다."
---

# Cowork 인앱 미니앱 빌더 (`cowork-app-builder`)

외부 서버에서 독립 운영하는 웹 앱을 Cowork 워크스페이스 안에 통합하고, 서드파티 쿠키 없이 OAuth 2.0 PKCE(S256)와 Foundation API를 연결하는 기준입니다.

## 1. 인증 단계 선택

| 단계 | `authMode` | 적합한 앱 | 동작 |
| --- | --- | --- | --- |
| **Tier 1** | `"none"` | 계산기, 현황판, 정적 문서 도구 | Cowork iframe으로 즉시 로드 (`postMessage`로 테마·딥링크 수신) |
| **Tier 2** | `"oauth"` | 근태·연차, 예약, 결재, 팀 업무 도구 | OAuth 2.0 Authorization Code + PKCE(S256) 1클릭 동의 후 Foundation API 호출 |

## 2. 구현 흐름

1. **브리지 연결 (`sdk/cowork-app-sdk`)**: 앱 로드 직후 `bridge.ready()`로 호스트 테마·딥링크를 받고, 로그인이 필요할 때 `bridge.requestAuth({ clientId, scopes })`를 호출합니다. 상세 코드는 [oauth-pkce.md](references/oauth-pkce.md)를 확인합니다.
2. **토큰 교환**: 인앱 서버가 `POST <COWORK_URL>/api/v1/oauth/token`으로 `accessToken`을 교환합니다. 서드파티 쿠키에 의존하지 않고 `Authorization: Bearer <accessToken>`을 사용합니다.
3. **Foundation API 호출**: 필요한 최소 스코프만 요청해 조직·알림·파일 CAS·지식베이스·캘린더 API를 호출합니다. 정확한 엔드포인트와 스코프는 [foundation-api.md](references/foundation-api.md)를 확인합니다.
4. **권한 경계 분리**: 앱 내부 역할(예: 휴가 승인권자)은 Cowork 워크스페이스 멤버 역할과 섞지 않고, 앱 자체 DB에서 `(iss, sub)` 기준으로 관리합니다.
5. **기기 권한 선언**: 녹음이 필요한 앱만 `browserPermissions: ["microphone"]`을 선언합니다. 선언하지 않으면 iframe 안에서 `getUserMedia`가 `NotAllowedError`로 거부됩니다. 마이크는 `launchUrl`과 같은 Origin의 실행 화면에서만 쓸 수 있고, 승인된 앱에 나중에 추가하는 변경은 재승인 대상입니다.
6. **플러그인 패키징 · 테스트**: `.cowork-plugin/plugin.json` 작성 및 Git 호스팅(`/builder/sources`) 동기화는 `cowork-plugin-packaging`, 검증은 `cowork-builder-test` 스킬로 이어갑니다.

## 3. 완료 점검

- `window.parent.postMessage` 수신 시 `event.origin === COWORK_ORIGIN`을 정확히 검증하는가?
- `requestedScopes`에 실제 호출하는 Foundation API 스코프만 포함했는가?
- `browserPermissions`에 실제 사용하는 기기 권한만 선언했는가?
- `deepLinkPath`가 `/`로 시작하는 상대 경로만 허용하는가?
- `clientSecret`·`accessToken`이 프론트엔드 번들이나 Git 저장소에 노출되지 않는가?
