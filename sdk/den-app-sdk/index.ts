/**
 * Den In-App Bridge SDK (의존성 0개 · 브라우저 표준 Web Crypto + postMessage)
 * 외부 서버에서 동작하는 미니앱이 Den 호스트 창과 테마·딥링크·OAuth 2.0 PKCE(S256) 인증을 주고받습니다.
 */

export type DenOAuthScope =
  | "identity:read"
  | "notifications:write"
  | "files:read"
  | "files:write"
  | "ontology:read";

export interface DenHostInitPayload {
  denOrigin: string;
  appSlug: string;
  mode: "light" | "dark";
  deepLinkPath: string | null;
  user: {
    id: string;
    displayName: string;
    role: "owner" | "admin" | "member";
  };
}

export interface DenAuthCodeResult {
  code: string;
  codeVerifier: string;
  state: string;
}

export interface DenBridgeOptions {
  /** 허용할 Den 호스트 origin (예: "https://den.example.com"). 미지정 시 최초 수신 origin 고정 */
  denOrigin?: string;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomVerifier(byteLength = 48): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return base64UrlEncode(buf);
}

async function computeS256Challenge(verifier: string): Promise<string> {
  const encoded = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return base64UrlEncode(new Uint8Array(digest));
}

/** 현재 페이지가 Den 인앱 iframe 안에서 실행 중인지 판별합니다(듀얼 모드 웹앱 분기용). */
export function isInsideDen(): boolean {
  try {
    return typeof window !== "undefined" && window.parent !== window;
  } catch {
    return true;
  }
}

export function createDenBridge(options: DenBridgeOptions = {}) {
  let trustedOrigin = options.denOrigin ?? null;
  let initPayload: DenHostInitPayload | null = null;
  const initWaiters: Array<(payload: DenHostInitPayload) => void> = [];
  const deepLinkListeners = new Set<(path: string) => void>();
  const themeListeners = new Set<(mode: "light" | "dark") => void>();
  const pendingAuth = new Map<
    string,
    {
      codeVerifier: string;
      resolve: (res: DenAuthCodeResult) => void;
      reject: (err: Error) => void;
    }
  >();

  const onMessage = (event: MessageEvent) => {
    if (event.source !== window.parent) return;
    if (trustedOrigin && event.origin !== trustedOrigin) return;

    const data = event.data as Record<string, unknown> | null;
    if (!data || typeof data !== "object" || typeof data.type !== "string") return;

    if (data.type === "den:host:init") {
      if (!trustedOrigin) trustedOrigin = event.origin;
      const payload = data.payload as DenHostInitPayload;
      initPayload = payload;
      while (initWaiters.length > 0) {
        initWaiters.shift()?.(payload);
      }
      if (payload.deepLinkPath) {
        for (const cb of deepLinkListeners) cb(payload.deepLinkPath);
      }
      return;
    }

    if (data.type === "den:host:deeplink") {
      const nextPath = typeof data.path === "string" ? data.path : null;
      if (nextPath) {
        for (const cb of deepLinkListeners) cb(nextPath);
      }
      return;
    }

    if (data.type === "den:host:theme") {
      const payload = data.payload as { mode?: unknown } | undefined;
      if (payload?.mode === "light" || payload?.mode === "dark") {
        for (const cb of themeListeners) cb(payload.mode);
      }
      return;
    }

    if (data.type === "den:host:auth-response") {
      const state = typeof data.state === "string" ? data.state : "";
      const waiter = pendingAuth.get(state);
      if (!waiter) return;
      pendingAuth.delete(state);
      if (typeof data.code === "string" && data.code) {
        waiter.resolve({
          code: data.code,
          codeVerifier: waiter.codeVerifier,
          state,
        });
      } else {
        const message =
          typeof data.error === "string" ? data.error : "사용자가 연결을 거절했습니다.";
        waiter.reject(new Error(message));
      }
    }
  };

  window.addEventListener("message", onMessage);

  const postToHost = (message: Record<string, unknown>) => {
    if (window.parent === window) return;
    window.parent.postMessage(message, trustedOrigin ?? "*");
  };

  return {
    /** Den 호스트에 준비 완료 신호를 보내고 초기 컨텍스트(테마·딥링크)를 받습니다. */
    ready(timeoutMs = 5_000): Promise<DenHostInitPayload> {
      if (initPayload) return Promise.resolve(initPayload);
      return new Promise((resolve, reject) => {
        const timer = window.setTimeout(() => {
          reject(new Error("Den 호스트와 연결되지 않았습니다."));
        }, timeoutMs);
        initWaiters.push((payload) => {
          window.clearTimeout(timer);
          resolve(payload);
        });
        postToHost({ type: "den:app:ready" });
      });
    },

    /** Den 호스트에 1클릭 OAuth 2.0 + PKCE(S256) 인가 코드를 요청합니다. */
    async requestAuth(params: {
      clientId: string;
      scopes: DenOAuthScope[];
      redirectUri?: string;
    }): Promise<DenAuthCodeResult> {
      const codeVerifier = randomVerifier(48);
      const codeChallenge = await computeS256Challenge(codeVerifier);
      const state = randomVerifier(16);

      return new Promise<DenAuthCodeResult>((resolve, reject) => {
        pendingAuth.set(state, { codeVerifier, resolve, reject });
        postToHost({
          type: "den:app:auth-request",
          clientId: params.clientId,
          scopes: params.scopes,
          codeChallenge,
          codeChallengeMethod: "S256",
          redirectUri: params.redirectUri,
          state,
        });
      });
    },

    /** 알림 클릭 등으로 호스트가 새 딥링크를 전달할 때 구독합니다. */
    onDeepLink(listener: (path: string) => void): () => void {
      deepLinkListeners.add(listener);
      return () => deepLinkListeners.delete(listener);
    },

    /** Den 호스트의 라이트/다크 모드가 바뀔 때 구독합니다. */
    onThemeChange(listener: (mode: "light" | "dark") => void): () => void {
      themeListeners.add(listener);
      return () => themeListeners.delete(listener);
    },

    /** 호스트 상단 토스트 알림을 띄웁니다. */
    toast(title: string, color: "neutral" | "success" | "warning" | "danger" = "neutral"): void {
      postToHost({ type: "den:app:toast", title, color });
    },

    destroy(): void {
      window.removeEventListener("message", onMessage);
      pendingAuth.clear();
      deepLinkListeners.clear();
      themeListeners.clear();
    },
  };
}
