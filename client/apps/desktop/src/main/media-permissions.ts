import type { Session } from "electron";

export const AUTO_GRANTED_UI_PERMISSIONS = new Set<string>([
  "clipboard-sanitized-write",
  "fullscreen",
  "notifications",
]);

export interface MediaPermissionRequestDetails {
  mediaTypes?: readonly string[];
  requestingUrl?: string;
  securityOrigin?: string;
}

export interface MediaPermissionHandlerDeps {
  confirmMicrophone: (origin: string) => Promise<boolean>;
  ensureOsMicrophoneAccess: () => Promise<boolean>;
}

/**
 * 권한 요청이 오디오 전용 미디어 요청(`media` + `["audio"]`)인지 판정합니다.
 * 비디오·혼합 요청이나 빈 배열은 모두 거부합니다.
 */
export function isAudioOnlyMediaRequest(
  permission: string,
  details: Pick<MediaPermissionRequestDetails, "mediaTypes">,
): boolean {
  if (permission !== "media") return false;
  if (!Array.isArray(details.mediaTypes) || details.mediaTypes.length === 0) return false;
  return details.mediaTypes.every((type) => type === "audio");
}

/**
 * 마이크 요청 출처를 검증하고 정규화합니다.
 * `https:`, `fellow:`, `fellow-dev:`, 레거시 `cowork:`, 또는 루프백(`localhost`/`127.0.0.1`/`[::1]`)만 허용합니다.
 */
export function resolveAllowedMediaOrigin(rawUrl: string | undefined | null): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (
    parsed.protocol === "fellow:" ||
    parsed.protocol === "fellow-dev:" ||
    parsed.protocol === "cowork:"
  ) {
    return `${parsed.protocol}//${parsed.host}`;
  }
  if (parsed.protocol === "https:") {
    return parsed.origin;
  }
  if (
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "[::1]")
  ) {
    return parsed.origin;
  }
  return null;
}

/**
 * Electron 세션용 권한 요청 핸들러를 생성합니다.
 * - 기본 UI 권한(`clipboard-sanitized-write`, `fullscreen`, `notifications`)은 자동 허용합니다.
 * - `media` 권한은 허용 출처의 오디오 전용 요청에 한해 사용자 확인과 OS 마이크 권한을 거쳐 허용합니다.
 * - 동일 출처의 중복 동시 요청은 in-flight 프롬프트로 합쳐 다이얼로그 중복 노출을 막습니다.
 */
export function createPermissionRequestHandler(deps: MediaPermissionHandlerDeps) {
  const grantedOrigins = new Set<string>();
  const inFlightByOrigin = new Map<string, Promise<boolean>>();

  const evaluateMicrophone = async (origin: string): Promise<boolean> => {
    try {
      if (grantedOrigins.has(origin)) {
        return await deps.ensureOsMicrophoneAccess();
      }
      const existing = inFlightByOrigin.get(origin);
      if (existing) {
        return await existing;
      }

      const task = (async () => {
        const userAllowed = await deps.confirmMicrophone(origin);
        if (!userAllowed) return false;
        const osAllowed = await deps.ensureOsMicrophoneAccess();
        if (!osAllowed) return false;
        grantedOrigins.add(origin);
        return true;
      })();

      inFlightByOrigin.set(origin, task);
      try {
        return await task;
      } finally {
        inFlightByOrigin.delete(origin);
      }
    } catch {
      return false;
    }
  };

  return (
    _webContents: unknown,
    permission: string,
    callback: (permissionGranted: boolean) => void,
    details: MediaPermissionRequestDetails = {},
  ): void => {
    if (AUTO_GRANTED_UI_PERMISSIONS.has(permission)) {
      callback(true);
      return;
    }
    if (!isAudioOnlyMediaRequest(permission, details)) {
      callback(false);
      return;
    }
    const origin = resolveAllowedMediaOrigin(details.requestingUrl || details.securityOrigin);
    if (!origin) {
      callback(false);
      return;
    }

    void evaluateMicrophone(origin).then(
      (allowed) => callback(allowed),
      () => callback(false),
    );
  };
}

/**
 * Electron 기본 세션에 미디어/UI 권한 요청 핸들러를 등록합니다.
 */
export function installMediaPermissionHandler(
  ses: Session,
  deps: MediaPermissionHandlerDeps,
): void {
  const handler = createPermissionRequestHandler(deps);
  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    handler(webContents, permission, callback, details as MediaPermissionRequestDetails);
  });
}
