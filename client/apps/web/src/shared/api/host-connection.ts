import { isDesktopRuntime } from "@/shared/platform/runtime";

export interface ActiveHostRuntime {
  connectionId: string | null;
  hostId: string | null;
  serverUrl: string | null;
  accessToken: string | null;
  deviceId: string | null;
}

const EMPTY_RUNTIME: ActiveHostRuntime = {
  connectionId: null,
  hostId: null,
  serverUrl: null,
  accessToken: null,
  deviceId: null,
};

let currentRuntime: ActiveHostRuntime = EMPTY_RUNTIME;
const listeners = new Set<() => void>();

export function getActiveHostRuntime(): ActiveHostRuntime {
  return currentRuntime;
}

export function setActiveHostRuntime(next: ActiveHostRuntime): void {
  if (
    currentRuntime.connectionId === next.connectionId &&
    currentRuntime.hostId === next.hostId &&
    currentRuntime.serverUrl === next.serverUrl &&
    currentRuntime.accessToken === next.accessToken &&
    currentRuntime.deviceId === next.deviceId
  ) {
    return;
  }
  currentRuntime = next;
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeActiveHostRuntime(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resolveApiUrl(path: string): string {
  if (!isDesktopRuntime()) return path;
  if (/^https?:\/\//i.test(path)) return path;
  const { connectionId } = currentRuntime;
  if (!connectionId) return path;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `/__cowork_host/${encodeURIComponent(connectionId)}${normalized}`;
}

/**
 * 데스크톱 앱에서 서버가 내려준 상대 `/api/...` 자산 경로(로고·첨부·아바타 등)를
 * 활성 호스트의 동일 출처 프록시 경로(`/__cowork_host/<connectionId>/...`)로 변환합니다.
 */
export function resolveHostAssetUrl(url: string | null | undefined): string {
  if (!url) return "";
  if (!isDesktopRuntime()) return url;
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  if (url.startsWith("/__cowork_host/") || url.startsWith("/brand/")) return url;
  if (url.startsWith("/api/") && currentRuntime.connectionId) {
    return `/__cowork_host/${encodeURIComponent(currentRuntime.connectionId)}${url}`;
  }
  return url;
}

export function resolveWsUrl(wsPath: string, ticket?: string | null): string {
  const normalizedPath = wsPath.startsWith("/") ? wsPath : `/${wsPath}`;
  if (isDesktopRuntime() && currentRuntime.serverUrl) {
    const wsBase = currentRuntime.serverUrl.replace(/^http/i, "ws").replace(/\/+$/, "");
    const suffix = ticket ? `?ticket=${encodeURIComponent(ticket)}` : "";
    return `${wsBase}${normalizedPath}${suffix}`;
  }
  const protocol = typeof window !== "undefined" && window.location.protocol === "https:" ? "wss:" : "ws:";
  const host = typeof window !== "undefined" ? window.location.host : "";
  const suffix = ticket ? `?ticket=${encodeURIComponent(ticket)}` : "";
  return `${protocol}//${host}${normalizedPath}${suffix}`;
}

export function buildAuthHeaders(initHeaders?: HeadersInit): Headers {
  const headers = new Headers(initHeaders);
  if (!isDesktopRuntime()) {
    return headers;
  }
  headers.set("X-Cowork-Auth-Mode", "bearer");
  if (currentRuntime.deviceId && !headers.has("X-Cowork-Device-Id")) {
    headers.set("X-Cowork-Device-Id", currentRuntime.deviceId);
  }
  if (currentRuntime.accessToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${currentRuntime.accessToken}`);
  }
  return headers;
}

export function getFetchCredentials(): RequestCredentials {
  return isDesktopRuntime() ? "omit" : "include";
}
