import { getActiveHostRuntime } from "@/shared/api/host-connection";
import { isDesktopRuntime } from "@/shared/platform/runtime";

/**
 * 데스크톱 다중 호스트 환경에서 호스트 종속 localStorage 키를 `hostId` 네임스페이스로 격리합니다.
 * 웹 브라우저에서는 기존 키를 그대로 유지합니다.
 */
export function getHostStorageKey(baseKey: string): string {
  if (!isDesktopRuntime()) return baseKey;
  const runtime = getActiveHostRuntime();
  const scope = runtime.hostId ?? runtime.connectionId ?? "none";
  return `cowork:host:${scope}:${baseKey}`;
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
    return localStorage.getItem(getLegacyHostStorageKey(baseKey));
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
