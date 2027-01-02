# Fellow In-App Bridge SDK (`sdk/fellow-app-sdk`)

의존성 없는 표준 Web Crypto + `postMessage` 브리지입니다.  
외부 서버에서 동작하는 미니앱이 iOS Safari·모바일 PWA를 포함한 모든 환경에서 **서드파티 쿠키 없이** Fellow 계정과 1클릭 OAuth 2.0 + PKCE(S256) 연동을 수행합니다.

## 빠른 시작

```ts
import { createFellowBridge } from "./fellow-app-sdk";

const bridge = createFellowBridge({ fellowOrigin: "https://fellow.example.com" });

// 1. 호스트 초기화 대기 (라이트/다크 모드 · 딥링크 수신)
const host = await bridge.ready();
document.documentElement.dataset.theme = host.mode;

// 2. OAuth 2.0 PKCE 인가 코드 요청 (호스트가 1클릭 동의 시트 표시)
const { code, codeVerifier } = await bridge.requestAuth({
  clientId: "fellow_app_...",
  scopes: ["identity:read", "notifications:write", "files:write"],
});

// 3. 인앱 백엔드(또는 공개 클라이언트)에서 Fellow 토큰 교환
const tokenRes = await fetch(`${host.fellowOrigin}/api/v1/oauth/token`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    grantType: "authorization_code",
    clientId: "fellow_app_...",
    code,
    codeVerifier,
  }),
});
const { accessToken } = await tokenRes.json();
```

## 하위 호환

기존 `cowork:*` · `den:*` `postMessage` 이벤트와 `createCoworkBridge` · `createDenBridge` · `coworkOrigin` · `denOrigin` · `isInsideCowork` · `isInsideDen` 별칭을 함께 지원합니다.
