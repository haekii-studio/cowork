import type { Session } from "electron";
import { APP_HOST } from "./protocol.js";

function isLoopbackHost(hostname: string): boolean {
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]";
}

/**
 * 메인 윈도우가 외부 Cowork 셀프호스트 서버로 요청을 보낼 때
 * Electron이 자동으로 붙이는 합성 `Origin: cowork://app` 및 `Sec-Fetch-*` 헤더를 제거해
 * 리버스 프록시/CORS/CSRF 거부를 예방합니다. 개발용 루프백 요청은 유지합니다.
 */
export function installRemoteHeaderFilter(
  ses: Session,
  appScheme: string,
  devServerUrl: string | null,
): void {
  const syntheticOrigin = `${appScheme}://${APP_HOST}`;
  const devOrigin = devServerUrl ? safeOrigin(devServerUrl) : null;

  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    if (!details.url.startsWith("http://") && !details.url.startsWith("https://")) {
      callback({ requestHeaders: details.requestHeaders });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(details.url);
    } catch {
      callback({ requestHeaders: details.requestHeaders });
      return;
    }

    // 개발 서버 루프백(HMR 등) 요청은 헤더를 건드리지 않습니다.
    if (devOrigin && parsed.origin === devOrigin) {
      callback({ requestHeaders: details.requestHeaders });
      return;
    }

    // 로컬 테스트 서버 역시 origin이 합성 스킴일 때만 정리합니다.
    const nextHeaders: Record<string, string> = {};
    for (const [key, value] of Object.entries(details.requestHeaders)) {
      const lower = key.toLowerCase();
      if (lower === "origin" && value === syntheticOrigin) {
        continue;
      }
      if (lower.startsWith("sec-fetch-") && !isLoopbackHost(parsed.hostname)) {
        continue;
      }
      nextHeaders[key] = value;
    }

    callback({ requestHeaders: nextHeaders });
  });
}

function safeOrigin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}
