# Cowork 인앱 브리지 · OAuth 2.0 PKCE(S256) 가이드

iOS Safari·모바일 PWA를 포함한 모든 브라우저 환경에서 **서드파티 쿠키 없이** 안전하게 인증하기 위한 흐름입니다.

## 1. `sdk/cowork-app-sdk` 기본 흐름

```ts
import { createCoworkBridge } from "./cowork-app-sdk";

const COWORK_ORIGIN = "https://cowork.example.com";
const bridge = createCoworkBridge({ coworkOrigin: COWORK_ORIGIN });

// 1. 호스트 초기화 대기 (라이트/다크 모드 · 딥링크 수신)
const host = await bridge.ready();
document.documentElement.dataset.theme = host.mode;

// 2. OAuth 2.0 PKCE 인가 코드 요청 (호스트가 1클릭 동의 시트 표시)
const { code, codeVerifier } = await bridge.requestAuth({
  clientId: "cowork_app_...",
  scopes: ["identity:read", "notifications:write", "files:write"],
});

// 3. 인앱 서버에서 accessToken 교환
const tokenRes = await fetch(`${host.coworkOrigin}/api/v1/oauth/token`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    grantType: "authorization_code",
    clientId: "cowork_app_...",
    code,
    codeVerifier,
  }),
});
const { accessToken } = await tokenRes.json();
```

## 2. 보안 불변 규칙

- **Origin 검증**: `window.parent.postMessage` 수신 시 항상 `event.origin === COWORK_ORIGIN`을 비교합니다. 와일드카드(`*`)를 신뢰하지 않습니다.
- **쿠키 비의존**: 인증 상태는 `Authorization: Bearer <accessToken>` 또는 인앱 자체 퍼스트파티 세션 토큰으로 유지합니다.
- **딥링크 제한**: `deepLinkPath`는 반드시 `/`로 시작하는 상대 경로만 허용합니다(예: `/requests/42`). 외부 URL 리다이렉트를 막습니다.
- **내부 역할 분리**: 앱 고유의 승인권·편집권은 Cowork 그룹에 억지로 매핑하지 않고 앱 DB의 `(iss, sub)` 기준으로 관리합니다.
