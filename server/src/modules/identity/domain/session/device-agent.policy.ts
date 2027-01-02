export type DeviceType = "desktop" | "mobile" | "tablet";

export interface ParsedDeviceAgent {
  readonly deviceType: DeviceType;
  readonly os: string;
  readonly browser: string;
  readonly defaultDeviceName: string;
}

export interface ClientDeviceContext {
  readonly deviceId: string;
  readonly userAgent: string;
  readonly ipAddress: string | null;
}

/**
 * HTTP User-Agent 문자열에서 OS·브라우저·기기 유형을 추출해 사용자 기기 목록에 표시할 기본 이름을 생성합니다.
 * 외부 파서 의존 없이 주요 모바일·태블릿·데스크탑 브라우저를 정확히 구분합니다.
 */
export function parseDeviceAgent(userAgentRaw: string | undefined | null): ParsedDeviceAgent {
  const ua = (userAgentRaw ?? "").trim();
  if (!ua) {
    return {
      deviceType: "desktop",
      os: "알 수 없음",
      browser: "브라우저",
      defaultDeviceName: "알 수 없는 기기",
    };
  }

  // 데스크톱 앱(Fellow Desktop)은 OS 표기와 별도 클라이언트 이름을 명확히 노출해 기기 목록에서 구분합니다.
  if (/Fellow Desktop|Cowork Desktop|Co-op Desktop|Electron/i.test(ua)) {
    let desktopOs = "기타 OS";
    if (/Windows NT|win32/i.test(ua)) desktopOs = "Windows";
    else if (/Mac OS X|Macintosh|darwin/i.test(ua)) desktopOs = "macOS";
    else if (/Linux|linux/i.test(ua)) desktopOs = "Linux";
    return {
      deviceType: "desktop",
      os: desktopOs,
      browser: "Fellow Desktop",
      defaultDeviceName: `${desktopOs} · Fellow Desktop`,
    };
  }

  // iPadOS 13+ Safari는 데스크탑 UA(Macintosh)를 쓰기도 하지만 모바일/iPad 토큰이 있는 경우를 우선 판별합니다.
  const isIPad = /iPad/i.test(ua);
  const isIPhone = /iPhone|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isAndroidTablet = isAndroid && !/Mobile/i.test(ua);
  const isTablet = isIPad || isAndroidTablet || /Tablet/i.test(ua);
  const isMobile = !isTablet && (isIPhone || (isAndroid && /Mobile/i.test(ua)) || /Mobile/i.test(ua));

  const deviceType: DeviceType = isTablet ? "tablet" : isMobile ? "mobile" : "desktop";

  let os = "기타 OS";
  if (isIPad) os = "iPadOS";
  else if (isIPhone) os = "iOS";
  else if (isAndroid) os = "Android";
  else if (/Windows NT/i.test(ua)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/CrOS/i.test(ua)) os = "ChromeOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  let browser = "브라우저";
  if (/EdgA?|EdgiOS/i.test(ua)) browser = "Edge";
  else if (/OPR|Opera/i.test(ua)) browser = "Opera";
  else if (/SamsungBrowser/i.test(ua)) browser = "Samsung Internet";
  else if (/Whale/i.test(ua)) browser = "Whale";
  else if (/CriOS|Chrome/i.test(ua)) browser = "Chrome";
  else if (/FxiOS|Firefox/i.test(ua)) browser = "Firefox";
  else if (/Safari/i.test(ua)) browser = "Safari";

  const deviceLabel = isIPad
    ? "iPad"
    : isIPhone
      ? "iPhone"
      : isAndroidTablet
        ? "Android 태블릿"
        : isAndroid
          ? "Android"
          : os;

  return {
    deviceType,
    os,
    browser,
    defaultDeviceName: `${deviceLabel} · ${browser}`,
  };
}
