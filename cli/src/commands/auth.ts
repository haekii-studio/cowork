import { execFile } from "node:child_process";
import crypto from "node:crypto";
import http from "node:http";
import pc from "picocolors";
import { FellowCliError } from "../core/errors.js";
import { findLockfileUpwards, loadLockfile } from "../core/lockfile.js";
import { printJson, resolveOutputFormat, type OutputOptionInput } from "../core/output.js";
import {
  buildAuthorizeUrl,
  DEFAULT_OAUTH_SCOPE_STRING,
  discoverOAuthMetadata,
  exchangeAuthorizationCode,
  FellowHttpClient,
  generatePkcePair,
  registerOAuthClient,
  revokeOAuthToken,
  tokenResponseToRecord,
  verifyBearerTokenMe,
} from "../infra/http-client.js";
import { deleteToken, resolveToken, saveToken } from "../infra/keychain.js";
import {
  DEFAULT_PROFILE_NAME,
  getActiveProfile,
  listProfiles,
  normalizeServerUrl,
  setDefaultProfile,
  upsertProfile,
} from "../infra/profiles.js";

export interface LoginCommandOptions extends OutputOptionInput {
  url?: string;
  profile?: string;
  token?: string;
  openBrowser?: boolean;
  timeoutMs?: number;
}

export interface LogoutCommandOptions extends OutputOptionInput {
  profile?: string;
}

export interface WhoamiCommandOptions extends OutputOptionInput {
  profile?: string;
}

export interface AuthContext {
  client: FellowHttpClient;
  profileName: string;
  serverUrl: string;
}

const DEFAULT_OAUTH_TIMEOUT_MS = 180_000;

function openUrlInBrowser(url: string): void {
  try {
    if (process.platform === "win32") {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", "Start-Process $args[0]", url],
        { windowsHide: true },
        () => {},
      );
    } else if (process.platform === "darwin") {
      execFile("open", [url], () => {});
    } else {
      execFile("xdg-open", [url], () => {});
    }
  } catch {
    // 브라우저 자동 열기에 실패해도 URL을 터미널에 출력했으므로 무시합니다.
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderCallbackHtml(
  ok: boolean,
  message: string,
  meta?: { serverUrl?: string; profileName?: string },
): string {
  const title = ok ? "Fellow CLI 연결 완료" : "Fellow CLI 연결 실패";
  const statusIcon = ok
    ? `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12.5L9.5 17L19 7.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`
    : `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.5 6.5L17.5 17.5M17.5 6.5L6.5 17.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>`;
  const metaRows =
    ok && (meta?.serverUrl || meta?.profileName)
      ? `<dl class="meta">
          ${meta.profileName ? `<div><dt>프로필</dt><dd>${escapeHtml(meta.profileName)}</dd></div>` : ""}
          ${meta.serverUrl ? `<div><dt>서버</dt><dd class="mono">${escapeHtml(meta.serverUrl)}</dd></div>` : ""}
        </dl>`
      : "";
  const hintBlock = ok
    ? `<div class="hint"><span>다음 확인:</span><code>fellow whoami</code></div>`
    : `<div class="hint"><span>터미널에서 다시 시도해 주세요:</span><code>fellow login</code></div>`;

  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title}</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f3f4f6;
      --card: #ffffff;
      --surface: #f4f5f7;
      --border: rgba(20, 22, 27, 0.08);
      --text: #14161b;
      --muted: #626975;
      --ok-bg: rgba(16, 185, 129, 0.12);
      --ok-fg: #059669;
      --err-bg: rgba(239, 68, 68, 0.12);
      --err-fg: #dc2626;
      --shadow: 0 24px 60px -20px rgba(20, 22, 27, 0.16), 0 4px 14px -4px rgba(20, 22, 27, 0.06);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0e1014;
        --card: #181b21;
        --surface: #111318;
        --border: rgba(255, 255, 255, 0.09);
        --text: #f3f4f6;
        --muted: #9aa2b1;
        --ok-bg: rgba(16, 185, 129, 0.16);
        --ok-fg: #34d399;
        --err-bg: rgba(248, 113, 113, 0.16);
        --err-fg: #f87171;
        --shadow: 0 28px 64px -18px rgba(0, 0, 0, 0.65), 0 4px 14px -2px rgba(0, 0, 0, 0.4);
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100dvh;
      display: grid;
      place-items: center;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Pretendard Variable", Pretendard, system-ui, sans-serif;
      color: var(--text);
      background:
        radial-gradient(640px 360px at 50% 0%, rgba(20, 22, 27, 0.06), transparent 70%),
        var(--bg);
    }
    .card {
      width: 100%;
      max-width: 420px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 28px;
      box-shadow: var(--shadow);
      text-align: center;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 13px;
      font-weight: 600;
      color: var(--muted);
      margin-bottom: 24px;
    }
    .badge {
      width: 56px;
      height: 56px;
      margin: 0 auto 18px;
      border-radius: 999px;
      display: grid;
      place-items: center;
      background: ${ok ? "var(--ok-bg)" : "var(--err-bg)"};
      color: ${ok ? "var(--ok-fg)" : "var(--err-fg)"};
    }
    h1 {
      margin: 0 0 8px;
      font-size: 21px;
      line-height: 1.3;
      letter-spacing: -0.025em;
    }
    .desc {
      margin: 0;
      font-size: 14px;
      line-height: 1.55;
      color: var(--muted);
      word-break: keep-all;
    }
    .meta {
      margin: 20px 0 0;
      padding: 12px 14px;
      border-radius: 12px;
      background: var(--surface);
      border: 1px solid var(--border);
      text-align: left;
      display: grid;
      gap: 8px;
    }
    .meta div {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      font-size: 12.5px;
    }
    .meta dt {
      color: var(--muted);
      flex-shrink: 0;
    }
    .meta dd {
      margin: 0;
      font-weight: 600;
      color: var(--text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .mono, code {
      font-family: ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Consolas, monospace;
    }
    .hint {
      margin-top: 20px;
      padding-top: 16px;
      border-top: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      font-size: 12px;
      color: var(--muted);
    }
    .hint code {
      padding: 3px 8px;
      border-radius: 7px;
      background: var(--surface);
      border: 1px solid var(--border);
      color: var(--text);
      font-size: 11.5px;
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="brand">
      <svg width="18" height="18" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <rect x="4" y="4" width="26" height="26" rx="3" fill="currentColor"/>
        <circle cx="47" cy="17" r="13" fill="currentColor"/>
        <rect x="4" y="34" width="26" height="26" rx="3" fill="currentColor"/>
        <rect x="34" y="34" width="26" height="26" rx="3" fill="currentColor"/>
      </svg>
      <span>Fellow CLI</span>
    </div>
    <div class="badge" aria-hidden="true">${statusIcon}</div>
    <h1>${title}</h1>
    <p class="desc">${escapeHtml(message)}</p>
    ${metaRows}
    ${hintBlock}
  </main>
</body>
</html>`;
}

function buildCliDoneRedirectUrl(
  serverUrl: string | undefined,
  ok: boolean,
  message: string,
  profileName?: string,
): string | null {
  if (!serverUrl) {
    return null;
  }
  try {
    const target = new URL("/oauth/cli-done", serverUrl);
    target.searchParams.set("status", ok ? "success" : "error");
    if (profileName) {
      target.searchParams.set("profile", profileName);
    }
    if (!ok && message) {
      target.searchParams.set("message", message.slice(0, 240));
    }
    return target.toString();
  } catch {
    return null;
  }
}

function sendCallbackResponse(
  res: http.ServerResponse,
  statusCode: number,
  ok: boolean,
  message: string,
  meta?: { serverUrl?: string; profileName?: string },
): void {
  const redirectUrl = buildCliDoneRedirectUrl(meta?.serverUrl, ok, message, meta?.profileName);
  res.setHeader("Cache-Control", "no-store");
  if (redirectUrl) {
    res.statusCode = 302;
    res.setHeader("Location", redirectUrl);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(renderCallbackHtml(ok, message, meta));
    return;
  }
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(renderCallbackHtml(ok, message, meta));
}

function startLoopbackCallbackServer(
  expectedState: string,
  timeoutMs: number,
  meta?: { serverUrl?: string; profileName?: string },
): Promise<{
  redirectUri: string;
  waitForCode: () => Promise<string>;
  close: () => Promise<void>;
}> {
  return new Promise((resolveReady, rejectReady) => {
    let settled = false;
    let resolveCode!: (code: string) => void;
    let rejectCode!: (err: Error) => void;
    const codePromise = new Promise<string>((res, rej) => {
      resolveCode = res;
      rejectCode = rej;
    });

    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      if (reqUrl.pathname !== "/callback") {
        res.statusCode = 404;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.end("Not Found");
        return;
      }

      const error = reqUrl.searchParams.get("error");
      const errorDesc = reqUrl.searchParams.get("error_description");
      const code = reqUrl.searchParams.get("code");
      const state = reqUrl.searchParams.get("state");

      if (error) {
        const msg = errorDesc || error;
        sendCallbackResponse(res, 400, false, `인증이 거부되었습니다: ${msg}`, meta);
        if (!settled) {
          settled = true;
          rejectCode(new FellowCliError("E_AUTH_REQUIRED", `OAuth 인증 거부: ${msg}`));
        }
        return;
      }

      if (!code || state !== expectedState) {
        sendCallbackResponse(
          res,
          400,
          false,
          "잘못된 콜백 요청입니다. (state 불일치 또는 code 누락)",
          meta,
        );
        if (!settled) {
          settled = true;
          rejectCode(
            new FellowCliError("E_AUTH_REQUIRED", "OAuth 콜백 검증 실패: state 불일치 또는 code 누락"),
          );
        }
        return;
      }

      sendCallbackResponse(
        res,
        200,
        true,
        "이 브라우저 탭은 닫고 터미널로 돌아가도 됩니다.",
        meta,
      );
      if (!settled) {
        settled = true;
        resolveCode(code);
      }
    });

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        rejectCode(new FellowCliError("E_AUTH_REQUIRED", "로그인 대기 시간이 초과되었습니다."));
      }
    }, timeoutMs);
    timer.unref();

    server.on("error", (err) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        rejectCode(err);
      }
      rejectReady(err);
    });

    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        clearTimeout(timer);
        rejectReady(new FellowCliError("E_VALIDATION_FAILED", "로컬 OAuth 콜백 포트를 열 수 없습니다."));
        return;
      }
      resolveReady({
        redirectUri: `http://127.0.0.1:${addr.port}/callback`,
        waitForCode: () => codePromise,
        close: () =>
          new Promise<void>((res) => {
            clearTimeout(timer);
            server.close(() => res());
          }),
      });
    });
  });
}

function safeNormalizeServerUrl(rawUrl: string): string {
  try {
    return normalizeServerUrl(rawUrl);
  } catch (err) {
    throw new FellowCliError(
      "E_VALIDATION_FAILED",
      err instanceof Error ? err.message : `잘못된 서버 URL입니다: '${rawUrl}'`,
      { hint: "http:// 또는 https:// 로 시작하는 서버 URL을 입력하세요." },
    );
  }
}

/**
 * 우선순위: --url > 명시된 프로필 > 프로젝트 .fellow/lock.json > 기본 프로필 > FELLOW_SERVER_URL.
 */
function resolveTargetServerUrl(options: LoginCommandOptions, profileName: string): {
  serverUrl: string;
  source: "flag" | "profile" | "lockfile" | "env";
} {
  if (options.url?.trim()) {
    return { serverUrl: safeNormalizeServerUrl(options.url), source: "flag" };
  }
  if (options.profile?.trim()) {
    const explicit = getActiveProfile(options.profile);
    if (explicit?.serverUrl) {
      return { serverUrl: safeNormalizeServerUrl(explicit.serverUrl), source: "profile" };
    }
  }
  const detected = findLockfileUpwards();
  if (detected?.lockfile.serverUrl) {
    return { serverUrl: safeNormalizeServerUrl(detected.lockfile.serverUrl), source: "lockfile" };
  }
  const existing = getActiveProfile(profileName);
  if (existing?.serverUrl) {
    return { serverUrl: safeNormalizeServerUrl(existing.serverUrl), source: "profile" };
  }
  const envUrl = process.env.FELLOW_SERVER_URL?.trim();
  if (envUrl) {
    return { serverUrl: safeNormalizeServerUrl(envUrl), source: "env" };
  }
  throw new FellowCliError(
    "E_INTERACTION_REQUIRED",
    "로그인할 Fellow 서버 URL을 감지하지 못했습니다.",
    {
      hint: "'fellow login --url https://your-fellow-server' 로 지정하거나 .fellow/lock.json 이 있는 프로젝트에서 실행하세요.",
    },
  );
}

/**
 * 프로필, 프로젝트 `.fellow/lock.json`, CI `FELLOW_TOKEN` 환경변수에서 인증 HTTP 클라이언트를 구성합니다.
 */
export function resolveAuthContext(params: {
  profile?: string;
  projectRoot?: string;
} = {}): AuthContext {
  const explicitProfile = params.profile?.trim() || process.env.FELLOW_PROFILE?.trim();
  if (explicitProfile) {
    const profile = getActiveProfile(explicitProfile);
    if (!profile) {
      throw new FellowCliError(
        "E_AUTH_REQUIRED",
        `등록된 프로필 '${explicitProfile}' 을(를) 찾을 수 없습니다.`,
        { hint: "'fellow login --url <서버URL> --profile <이름>' 을 먼저 실행하세요." },
      );
    }
    return {
      profileName: profile.name,
      serverUrl: profile.serverUrl,
      client: new FellowHttpClient({
        serverUrl: profile.serverUrl,
        profileName: profile.name,
        clientId: profile.clientId,
      }),
    };
  }

  const lockfile = params.projectRoot
    ? loadLockfile(params.projectRoot)
    : findLockfileUpwards()?.lockfile ?? null;
  const { defaultProfile, profiles } = listProfiles();

  if (lockfile?.serverUrl) {
    const normalizedLockUrl = safeNormalizeServerUrl(lockfile.serverUrl);
    const matchingDefault = profiles.find(
      (p) => p.name === defaultProfile && safeNormalizeServerUrl(p.serverUrl) === normalizedLockUrl,
    );
    const matchingAny =
      matchingDefault ??
      profiles.find((p) => safeNormalizeServerUrl(p.serverUrl) === normalizedLockUrl);
    if (matchingAny) {
      return {
        profileName: matchingAny.name,
        serverUrl: matchingAny.serverUrl,
        client: new FellowHttpClient({
          serverUrl: matchingAny.serverUrl,
          profileName: matchingAny.name,
          clientId: matchingAny.clientId,
        }),
      };
    }
  }

  const active = getActiveProfile();
  if (active) {
    return {
      profileName: active.name,
      serverUrl: active.serverUrl,
      client: new FellowHttpClient({
        serverUrl: active.serverUrl,
        profileName: active.name,
        clientId: active.clientId,
      }),
    };
  }

  const envToken = process.env.FELLOW_TOKEN?.trim();
  const ciServerUrl = lockfile?.serverUrl ?? process.env.FELLOW_SERVER_URL?.trim();
  if (envToken && ciServerUrl) {
    const normalized = safeNormalizeServerUrl(ciServerUrl);
    return {
      profileName: "env",
      serverUrl: normalized,
      client: new FellowHttpClient({
        serverUrl: normalized,
        profileName: "env",
      }),
    };
  }

  throw new FellowCliError(
    "E_AUTH_REQUIRED",
    "등록된 Fellow 프로필이 없습니다.",
    {
      hint: "'fellow login --url <서버URL>' 을 실행하거나 FELLOW_TOKEN 및 FELLOW_SERVER_URL 을 설정하세요.",
    },
  );
}

export async function runLoginCommand(options: LoginCommandOptions): Promise<void> {
  const format = resolveOutputFormat(options);
  const profileName =
    options.profile?.trim() || process.env.FELLOW_PROFILE?.trim() || DEFAULT_PROFILE_NAME;
  const { serverUrl, source } = resolveTargetServerUrl(options, profileName);

  // 비대화형 PAT 로그인 경로
  if (options.token !== undefined) {
    const token = options.token.trim();
    if (!token) {
      throw new FellowCliError("E_VALIDATION_FAILED", "--token 값이 비어 있습니다.");
    }
    const me = await verifyBearerTokenMe({ serverUrl, accessToken: token });
    await saveToken(profileName, {
      accessToken: token,
      authType: "pat",
    });
    upsertProfile({
      name: profileName,
      serverUrl,
      userEmail: me.email,
      setAsDefault: true,
    });

    if (format === "json") {
      printJson({
        ok: true,
        authType: "pat",
        profile: profileName,
        serverUrl,
        serverUrlSource: source,
        user: {
          id: me.id,
          email: me.email,
          displayName: me.displayName,
          role: me.role,
        },
      });
      return;
    }

    console.log(pc.green("✓ 로그인 완료 (PAT)"));
    console.log(`  프로필: ${pc.bold(profileName)}`);
    console.log(`  서버:   ${serverUrl}${source === "lockfile" ? pc.dim(" (.fellow/lock.json 자동 감지)") : ""}`);
    console.log(`  계정:   ${me.displayName} <${me.email}>`);
    return;
  }

  // 에이전트·CI 환경에서 브라우저 대기 멈춤을 방지합니다.
  if (format === "json" || !process.stdin.isTTY || !process.stdout.isTTY) {
    throw new FellowCliError(
      "E_INTERACTION_REQUIRED",
      "비대화형 환경에서는 브라우저 OAuth 로그인을 수행할 수 없습니다.",
      {
        hint: "'fellow login --url <서버URL> --token <PAT>' 또는 FELLOW_TOKEN 환경변수를 사용하세요.",
      },
    );
  }

  const metadata = await discoverOAuthMetadata(serverUrl);
  const registrationEndpoint = metadata.registration_endpoint ?? `${serverUrl}/oauth/register`;
  const authorizationEndpoint = metadata.authorization_endpoint ?? `${serverUrl}/oauth/authorize`;
  const tokenEndpoint = metadata.token_endpoint ?? `${serverUrl}/oauth/token`;

  const state = crypto.randomBytes(16).toString("base64url");
  const { codeVerifier, codeChallenge } = generatePkcePair();
  const callbackServer = await startLoopbackCallbackServer(
    state,
    options.timeoutMs ?? DEFAULT_OAUTH_TIMEOUT_MS,
    { serverUrl, profileName },
  );

  try {
    const registered = await registerOAuthClient({
      registrationEndpoint,
      redirectUri: callbackServer.redirectUri,
      scope: DEFAULT_OAUTH_SCOPE_STRING,
    });
    const authorizeUrl = buildAuthorizeUrl({
      authorizationEndpoint,
      clientId: registered.client_id,
      redirectUri: callbackServer.redirectUri,
      scope: DEFAULT_OAUTH_SCOPE_STRING,
      state,
      codeChallenge,
    });

    console.log(pc.cyan("브라우저에서 Fellow 로그인 및 승인을 진행하세요:"));
    console.log(`  ${authorizeUrl}`);
    if (options.openBrowser !== false) {
      openUrlInBrowser(authorizeUrl);
    }

    const code = await callbackServer.waitForCode();
    const tokenResponse = await exchangeAuthorizationCode({
      tokenEndpoint,
      clientId: registered.client_id,
      code,
      codeVerifier,
      redirectUri: callbackServer.redirectUri,
    });

    const tokenRecord = tokenResponseToRecord(tokenResponse);
    await saveToken(profileName, tokenRecord);

    const me = await verifyBearerTokenMe({
      serverUrl,
      accessToken: tokenRecord.accessToken,
    });
    upsertProfile({
      name: profileName,
      serverUrl,
      userEmail: me.email,
      clientId: registered.client_id,
      setAsDefault: true,
    });

    console.log(pc.green("✓ 로그인 완료 (OAuth 2.1 PKCE)"));
    console.log(`  프로필: ${pc.bold(profileName)}`);
    console.log(`  서버:   ${serverUrl}`);
    console.log(`  계정:   ${me.displayName} <${me.email}>`);
  } finally {
    await callbackServer.close();
  }
}

export async function runLogoutCommand(options: LogoutCommandOptions): Promise<void> {
  const format = resolveOutputFormat(options);
  const profile = getActiveProfile(options.profile);
  const profileName = options.profile?.trim() || profile?.name || DEFAULT_PROFILE_NAME;

  const resolved = await resolveToken(profileName);
  let revokedOnServer = false;
  if (resolved?.source === "keychain" && profile?.serverUrl) {
    try {
      let revocationEndpoint = `${profile.serverUrl}/oauth/revoke`;
      try {
        const meta = await discoverOAuthMetadata(profile.serverUrl);
        if (meta.revocation_endpoint) {
          revocationEndpoint = meta.revocation_endpoint;
        }
      } catch {
        // 기본 /oauth/revoke 사용
      }
      await revokeOAuthToken({
        revocationEndpoint,
        token: resolved.record.accessToken,
      });
      if (resolved.record.refreshToken) {
        await revokeOAuthToken({
          revocationEndpoint,
          token: resolved.record.refreshToken,
        });
      }
      revokedOnServer = true;
    } catch {
      if (format === "text") {
        console.error(
          pc.yellow("안내: 서버 토큰 폐기 요청에 실패했습니다. 로컬 키체인 항목만 삭제합니다."),
        );
      }
    }
  }

  await deleteToken(profileName);
  if (format === "json") {
    printJson({
      ok: true,
      profile: profileName,
      revokedOnServer,
      envTokenPresent: resolved?.source === "env",
    });
    return;
  }

  console.log(pc.green(`✓ 프로필 '${profileName}' 의 저장된 인증 토큰을 삭제했습니다.`));
  if (resolved?.source === "env") {
    console.log(pc.dim("  참고: FELLOW_TOKEN 환경변수는 현재 셸에서 별도로 해제해야 합니다."));
  }
}

export async function runWhoamiCommand(options: WhoamiCommandOptions): Promise<void> {
  const format = resolveOutputFormat(options);
  const auth = resolveAuthContext({ profile: options.profile });
  const me = await auth.client.getMe();

  if (format === "json") {
    printJson({
      ok: true,
      profile: auth.profileName,
      serverUrl: auth.serverUrl,
      user: {
        id: me.id,
        email: me.email,
        displayName: me.displayName,
        title: me.title,
        role: me.role,
      },
    });
    return;
  }

  console.log(`${pc.bold("프로필:")} ${auth.profileName}`);
  console.log(`${pc.bold("서버:")}   ${auth.serverUrl}`);
  console.log(`${pc.bold("이름:")}   ${me.displayName}`);
  console.log(`${pc.bold("이메일:")} ${me.email}`);
  if (me.role) {
    console.log(`${pc.bold("역할:")}   ${me.role}`);
  }
}

export function runProfileListCommand(options: OutputOptionInput = {}): void {
  const format = resolveOutputFormat(options);
  const { defaultProfile, profiles } = listProfiles();
  if (format === "json") {
    printJson({ ok: true, defaultProfile: defaultProfile ?? null, profiles });
    return;
  }
  if (profiles.length === 0) {
    console.log(pc.dim("등록된 프로필이 없습니다. 'fellow login --url <서버URL>' 로 추가하세요."));
    return;
  }
  for (const profile of profiles) {
    const marker = profile.name === defaultProfile ? pc.green("*") : " ";
    const emailPart = profile.userEmail ? ` <${profile.userEmail}>` : "";
    console.log(`${marker} ${pc.bold(profile.name)}  ${profile.serverUrl}${pc.dim(emailPart)}`);
  }
}

export function runProfileUseCommand(name: string, options: OutputOptionInput = {}): void {
  const format = resolveOutputFormat(options);
  const profile = setDefaultProfile(name);
  if (format === "json") {
    printJson({ ok: true, defaultProfile: profile.name, profile });
    return;
  }
  console.log(pc.green(`✓ 기본 프로필이 '${profile.name}' (${profile.serverUrl}) 으로 변경되었습니다.`));
}
