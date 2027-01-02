import { getActiveHostRuntime } from "@/shared/api/host-connection";
import { isDesktopRuntime } from "@/shared/platform/runtime";

/**
 * 데스크톱 다중 호스트 환경에서 호스트 종속 localStorage 키를 `hostId` 네임스페이스로 격리합니다.
 * 웹 브라우저에서는 기존 키를 그대로 유지합니다.
 */
function toLegacyBrandKeys(baseKey: string): string[] {
  if (!baseKey.startsWith("fellow:")) return [];
  const rest = baseKey.slice("fellow:".length);
  return [`cowork:${rest}`, `coop:${rest}`, `den:${rest}`];
}

export function getHostStorageKey(baseKey: string): string {
  if (!isDesktopRuntime()) return baseKey;
  const runtime = getActiveHostRuntime();
  const scope = runtime.hostId ?? runtime.connectionId ?? "none";
  return `fellow:host:${scope}:${baseKey}`;
}

export function getLegacyHostStorageKey(baseKey: string): string {
  if (!isDesktopRuntime()) return baseKey;
  const runtime = getActiveHostRuntime();
  const scope = runtime.hostId ?? runtime.connectionId ?? "none";
  return `coop:host:${scope}:${baseKey}`;
}

export function getHostStorageItem(baseKey: string): string | null {
  try {
    const primary = localStorage.getItem(getHostStorageKey(baseKey));
    if (primary !== null) return primary;

    if (isDesktopRuntime()) {
      const runtime = getActiveHostRuntime();
      const scope = runtime.hostId ?? runtime.connectionId ?? "none";
      const candidates = [
        `cowork:host:${scope}:${baseKey}`,
        ...toLegacyBrandKeys(baseKey).flatMap((legacyBase) => [
          `fellow:host:${scope}:${legacyBase}`,
          `cowork:host:${scope}:${legacyBase}`,
          `coop:host:${scope}:${legacyBase}`,
        ]),
        getLegacyHostStorageKey(baseKey),
      ];
      for (const candidate of candidates) {
        const value = localStorage.getItem(candidate);
        if (value !== null) return value;
      }
      return null;
    }

    for (const legacyKey of toLegacyBrandKeys(baseKey)) {
      const value = localStorage.getItem(legacyKey);
      if (value !== null) return value;
    }
    return null;
  } catch {
    return null;
  }
}

export function setHostStorageItem(baseKey: string, value: string): void {
  try {
    localStorage.setItem(getHostStorageKey(baseKey), value);
  } catch {
    // 저장소 접근이 제한된 환경에서는 무시합니다.
  }
}

export function removeHostStorageItem(baseKey: string): void {
  try {
    localStorage.removeItem(getHostStorageKey(baseKey));
  } catch {
    // 저장소 접근이 제한된 환경에서는 무시합니다.
  }
}
