import fs from "node:fs";
import path from "node:path";
import { protocol } from "electron";
import type { HostIdentityGuard } from "./host-client.js";
import type { SecureCatalogStore } from "./secure-catalog.js";

export const APP_HOST = "app";
export const PROD_APP_SCHEME = "fellow";
export const DEV_APP_SCHEME = "fellow-dev";
const HOST_PROXY_PREFIX = "/__fellow_host/";
const ALLOWED_PROXY_PATH_PREFIXES = ["/api/", "/oauth/", "/manifest.webmanifest", "/brand/"];
const ALLOWED_REQUEST_HEADERS = new Set([
  "content-type",
  "accept",
  "if-none-match",
  "range",
  "x-fellow-auth-mode",
  "x-fellow-device-id",
  "x-cowork-auth-mode",
  "x-cowork-device-id",
  "x-coop-auth-mode",
  "x-coop-device-id",
  "authorization",
]);
const STRIPPED_RESPONSE_HEADERS = new Set([
  "content-encoding",
  "content-length",
  "transfer-encoding",
  "set-cookie",
]);

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

export function getAppScheme(isDev: boolean): string {
  return isDev ? DEV_APP_SCHEME : PROD_APP_SCHEME;
}

export function getAppOriginUrl(isDev: boolean): string {
  return `${getAppScheme(isDev)}://${APP_HOST}/`;
}

/**
 * `app.whenReady()` 전에 동기 호출해 커스텀 스킴을 표준 보안 오리진으로 등록합니다.
 */
export function registerPrivilegedSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: PROD_APP_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
        codeCache: true,
      },
    },
    {
      scheme: DEV_APP_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
  ]);
}

/**
 * 커스텀 스킴은 `new URL(url).origin`이 `"null"`로 직렬화될 수 있으므로 `protocol`과 `host`를 직접 비교합니다.
 */
export function isSameAppOrigin(targetUrl: string, scheme: string): boolean {
  try {
    const parsed = new URL(targetUrl);
    return parsed.protocol === `${scheme}:` && parsed.host === APP_HOST;
  } catch {
    return false;
  }
}

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

function resolveSafeStaticFile(realRoot: string, requestPathname: string): string | null {
  const decoded = decodeURIComponent(requestPathname);
  const relativePath = decoded.replace(/^\/+/, "");
  const candidate = path.resolve(realRoot, relativePath || "index.html");
  const rootPrefix = realRoot.endsWith(path.sep) ? realRoot : `${realRoot}${path.sep}`;

  if (candidate !== realRoot && !candidate.startsWith(rootPrefix)) {
    return null;
  }

  try {
    const stat = fs.statSync(candidate);
    if (stat.isFile()) {
      const realCandidate = fs.realpathSync(candidate);
      if (realCandidate === realRoot || realCandidate.startsWith(rootPrefix)) {
        return realCandidate;
      }
      return null;
    }
  } catch {
    // 존재하지 않는 경로는 SPA 폴백 판단으로 넘깁니다.
  }

  if (!path.extname(relativePath)) {
    const indexPath = path.resolve(realRoot, "index.html");
    try {
      const realIndex = fs.realpathSync(indexPath);
      if (realIndex.startsWith(rootPrefix) && fs.statSync(realIndex).isFile()) {
        return realIndex;
      }
    } catch {
      return null;
    }
  }

  return null;
}

async function proxyToDevServer(request: Request, devServerUrl: string): Promise<Response> {
  const incoming = new URL(request.url);
  const upstream = new URL(devServerUrl);
  upstream.pathname = incoming.pathname;
  upstream.search = incoming.search;

  const headers = new Headers(request.headers);
  headers.delete("host");

  const init: RequestInit = {
    method: request.method,
    headers,
    redirect: "manual",
  };

  if (request.method !== "GET" && request.method !== "HEAD" && request.body) {
    init.body = await request.arrayBuffer();
  }

  try {
    return await fetch(upstream.toString(), init);
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : "Vite 개발 서버에 연결할 수 없습니다.";
    return new Response(
      `<!doctype html><html lang="ko"><meta charset="utf-8"><title>Fellow Desktop</title><body style="font-family:system-ui;padding:32px;background:#14161b;color:#f5f6f8;"><h1>개발 서버 연결 대기 중</h1><p>${detail}</p></body></html>`,
      { status: 502, headers: { "content-type": "text/html; charset=utf-8" } },
    );
  }
}

function jsonProblemResponse(status: number, code: string, title: string, detail: string): Response {
  return new Response(
    JSON.stringify({ type: "about:blank", title, status, detail, code }),
    {
      status,
      headers: { "content-type": "application/problem+json; charset=utf-8" },
    },
  );
}

function isPublicAuthOrBrandingPath(upstreamPath: string): boolean {
  if (upstreamPath === "/api/v1/branding" || upstreamPath === "/api/v1/auth/setup-status") {
    return true;
  }
  if (upstreamPath === "/api/v1/auth/setup" || upstreamPath === "/api/v1/auth/login") {
    return true;
  }
  return upstreamPath.startsWith("/api/v1/auth/login/") || upstreamPath.startsWith("/brand/");
}

async function proxyToFellowHost(
  request: Request,
  parsedUrl: URL,
  options: {
    catalogStore: SecureCatalogStore;
    hostGuard: HostIdentityGuard;
    appVersion: string;
  },
): Promise<Response> {
  const rest = parsedUrl.pathname.slice(HOST_PROXY_PREFIX.length);
  const slashIndex = rest.indexOf("/");
  if (slashIndex <= 0) {
    return jsonProblemResponse(400, "INVALID_HOST_PROXY_PATH", "Bad Request", "잘못된 호스트 프록시 경로입니다.");
  }

  let connectionId: string;
  try {
    connectionId = decodeURIComponent(rest.slice(0, slashIndex));
  } catch {
    return jsonProblemResponse(400, "INVALID_HOST_PROXY_PATH", "Bad Request", "호스트 식별자를 해석할 수 없습니다.");
  }

  const upstreamPath = rest.slice(slashIndex);
  const isAllowedPath = ALLOWED_PROXY_PATH_PREFIXES.some(
    (prefix) => upstreamPath === prefix || upstreamPath.startsWith(prefix),
  );
  if (!isAllowedPath) {
    return jsonProblemResponse(403, "HOST_PROXY_PATH_FORBIDDEN", "Forbidden", "허용되지 않은 호스트 경로입니다.");
  }

  const catalog = await options.catalogStore.getCachedSnapshot();
  const profile = catalog.profiles[connectionId];
  if (!profile) {
    return jsonProblemResponse(404, "HOST_NOT_FOUND", "Not Found", "등록되지 않은 Fellow 호스트입니다.");
  }

  const credential = catalog.credentials[connectionId];
  const headers = new Headers();
  request.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (ALLOWED_REQUEST_HEADERS.has(lower)) {
      headers.set(key, value);
    }
  });
  headers.set("User-Agent", `Fellow Desktop/${options.appVersion} (${process.platform})`);
  if (
    !headers.has("x-fellow-device-id") &&
    !headers.has("x-cowork-device-id") &&
    !headers.has("x-coop-device-id") &&
    catalog.deviceId
  ) {
    headers.set("X-Fellow-Device-Id", catalog.deviceId);
  }

  const isPublic = isPublicAuthOrBrandingPath(upstreamPath);
  const shouldAttachStoredToken =
    !headers.has("authorization") && Boolean(credential?.accessToken) && !isPublic;
  const shouldVerifyHostIdentity =
    headers.has("authorization") || shouldAttachStoredToken;

  if (shouldVerifyHostIdentity) {
    const verified = await options.hostGuard.ensureVerifiedBeforeAuth(profile);
    if (!verified.ok) {
      return jsonProblemResponse(
        409,
        "HOST_IDENTITY_MISMATCH",
        "Host Identity Verification Failed",
        verified.detail,
      );
    }
  }

  if (shouldAttachStoredToken && credential?.accessToken) {
    headers.set("Authorization", `Bearer ${credential.accessToken}`);
  }

  const upstreamUrl = new URL(`${upstreamPath}${parsedUrl.search}`, profile.serverUrl);
  const init: RequestInit = {
    method: request.method,
    headers,
    redirect: "manual",
  };

  if (request.method !== "GET" && request.method !== "HEAD" && request.body) {
    init.body = await request.arrayBuffer();
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(upstreamUrl.toString(), init);
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : "Fellow 호스트에 연결하지 못했습니다.";
    return jsonProblemResponse(502, "HOST_UNREACHABLE", "Bad Gateway", detail);
  }

  const responseHeaders = new Headers();
  upstreamRes.headers.forEach((value, key) => {
    if (!STRIPPED_RESPONSE_HEADERS.has(key.toLowerCase())) {
      responseHeaders.set(key, value);
    }
  });

  // 204/304 응답은 본문을 포함하면 Electron Response 생성자가 예외를 던집니다.
  const hasNullBody = upstreamRes.status === 204 || upstreamRes.status === 205 || upstreamRes.status === 304;
  return new Response(hasNullBody ? null : upstreamRes.body, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers: responseHeaders,
  });
}

export function registerAppProtocolHandler(options: {
  isDev: boolean;
  devServerUrl: string | null;
  staticRootDir: string;
  catalogStore: SecureCatalogStore;
  hostGuard: HostIdentityGuard;
  appVersion: string;
}): void {
  const scheme = getAppScheme(options.isDev);
  const realRoot =
    !options.isDev && fs.existsSync(options.staticRootDir)
      ? fs.realpathSync(options.staticRootDir)
      : path.resolve(options.staticRootDir);

  protocol.handle(scheme, async (request) => {
    const parsed = new URL(request.url);
    if (parsed.host === APP_HOST && parsed.pathname.startsWith(HOST_PROXY_PREFIX)) {
      return proxyToFellowHost(request, parsed, {
        catalogStore: options.catalogStore,
        hostGuard: options.hostGuard,
        appVersion: options.appVersion,
      });
    }

    if (options.isDev && options.devServerUrl) {
      return proxyToDevServer(request, options.devServerUrl);
    }

    if (parsed.host !== APP_HOST) {
      return new Response("Not Found", { status: 404 });
    }

    const targetFile = resolveSafeStaticFile(realRoot, parsed.pathname);
    if (!targetFile) {
      return new Response("Not Found", { status: 404 });
    }

    const body = fs.readFileSync(targetFile);
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": getMimeType(targetFile),
        "x-content-type-options": "nosniff",
      },
    });
  });
}
