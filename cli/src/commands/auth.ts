import { execFile } from "node:child_process";
import crypto from "node:crypto";
import http from "node:http";
import pc from "picocolors";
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

export interface LoginCommandOptions {
  url?: string;
  profile?: string;
  token?: string;
  openBrowser?: boolean;
  timeoutMs?: number;
}

export interface LogoutCommandOptions {
  profile?: string;
}

export interface WhoamiCommandOptions {
  profile?: string;
  json?: boolean;
}

const DEFAULT_OAUTH_TIMEOUT_MS = 180_000;

function openUrlInBrowser(url: string): void {
  try {
    if (process.platform === "win32") {
      // cmd start 는 빈 제목 인자("")가 필요합니다. URL의 & 문자는 ^& 로 이스케이프하지 않고 explorer/rundll32 또는 pwsh로 안전하게 엽니다.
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
    // 브라우저 자동 열기에 실패해도 URL을 stdout에 출력했으므로 무시합니다.
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderCallbackHtml(ok: boolean, message: string): string {
  const heading = ok ? "Fellow CLI 로그인 완료" : "Fellow CLI 로그인 실패";
  return `<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><title>${heading}</title></head>
<body style="font-family:system-ui,sans-serif;max-width:480px;margin:80px auto;padding:24px;color:#14161B;">
  <h1 style="font-size:20px;margin-bottom:12px;">${heading}</h1>
  <p style="font-size:14px;line-height:1.5;">${escapeHtml(message)}</p>
</body>
</html>`;
}

function startLoopbackCallbackServer(expectedState: string, timeoutMs: number): Promise<{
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
        res.statusCode = 400;
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(renderCallbackHtml(false, `인증이 거부되었습니다: ${msg}`));
        if (!settled) {
          settled = true;
          rejectCode(new Error(`OAuth 인증 거부: ${msg}`));
        }
        return;
      }

      if (!code || state !== expectedState) {
        res.statusCode = 400;
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(renderCallbackHtml(false, "잘못된 콜백 요청입니다. (state 불일치 또는 code 누락)"));
        if (!settled) {
          settled = true;
          rejectCode(new Error("OAuth 콜백 검증 실패: state 불일치 또는 code 누락"));
        }
        return;
      }

      res.statusCode = 200;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(renderCallbackHtml(true, "이 창을 닫고 터미널로 돌아가도 됩니다."));
      if (!settled) {
        settled = true;
        resolveCode(code);
      }
    });

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        rejectCode(new Error("로그인 대기 시간이 초과되었습니다. 다시 시도하세요."));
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
        rejectReady(new Error("로컬 OAuth 콜백 포트를 열 수 없습니다."));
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

function resolveTargetServerUrl(options: LoginCommandOptions, profileName: string): string {
  if (options.url?.trim()) {
    return normalizeServerUrl(options.url);
  }
  const existing = getActiveProfile(profileName);
  if (existing?.serverUrl) {
    return existing.serverUrl;
  }
  const envUrl = process.env.FELLOW_SERVER_URL?.trim();
  if (envUrl) {
    return normalizeServerUrl(envUrl);
  }
  throw new Error(
    "서버 URL이 필요합니다. 'fellow login --url https://your-fellow-server' 형식으로 실행하세요.",
  );
}

export async function runLoginCommand(options: LoginCommandOptions): Promise<void> {
  const profileName = options.profile?.trim() || process.env.FELLOW_PROFILE?.trim() || DEFAULT_PROFILE_NAME;
  const serverUrl = resolveTargetServerUrl(options, profileName);

  // 비대화형 PAT 로그인 경로
  if (options.token !== undefined) {
    const token = options.token.trim();
    if (!token) {
      throw new Error("--token 값이 비어 있습니다.");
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
    console.log(pc.green("✓ 로그인 완료 (PAT)"));
    console.log(`  프로필: ${pc.bold(profileName)}`);
    console.log(`  서버:   ${serverUrl}`);
    console.log(`  계정:   ${me.displayName} <${me.email}>`);
    return;
  }

  // 브라우저 OAuth 2.1 + PKCE S256 로그인 경로
  const metadata = await discoverOAuthMetadata(serverUrl);
  const registrationEndpoint = metadata.registration_endpoint ?? `${serverUrl}/oauth/register`;
  const authorizationEndpoint = metadata.authorization_endpoint ?? `${serverUrl}/oauth/authorize`;
  const tokenEndpoint = metadata.token_endpoint ?? `${serverUrl}/oauth/token`;

  const state = crypto.randomBytes(16).toString("base64url");
  const { codeVerifier, codeChallenge } = generatePkcePair();
  const callbackServer = await startLoopbackCallbackServer(
    state,
    options.timeoutMs ?? DEFAULT_OAUTH_TIMEOUT_MS,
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
  const profile = getActiveProfile(options.profile);
  const profileName = options.profile?.trim() || profile?.name || DEFAULT_PROFILE_NAME;

  const resolved = await resolveToken(profileName);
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
    } catch {
      // 오프라인 또는 이미 만료된 토큰이어도 로컬 키체인 정리를 계속 진행합니다.
      console.error(pc.yellow("안내: 서버 토큰 폐기 요청에 실패했습니다. 로컬 키체인 항목만 삭제합니다."));
    }
  }

  await deleteToken(profileName);
  console.log(pc.green(`✓ 프로필 '${profileName}' 의 저장된 인증 토큰을 삭제했습니다.`));
  if (resolved?.source === "env") {
    console.log(pc.dim("  참고: FELLOW_TOKEN 환경변수는 현재 셸에서 별도로 해제해야 합니다."));
  }
}

export async function runWhoamiCommand(options: WhoamiCommandOptions): Promise<void> {
  const profile = getActiveProfile(options.profile);
  if (!profile) {
    throw new Error("등록된 프로필이 없습니다. 'fellow login --url <서버URL>' 을 먼저 실행하세요.");
  }

  const client = new FellowHttpClient({
    serverUrl: profile.serverUrl,
    profileName: profile.name,
    clientId: profile.clientId,
  });
  const me = await client.getMe();

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          profile: profile.name,
          serverUrl: profile.serverUrl,
          user: {
            id: me.id,
            email: me.email,
            displayName: me.displayName,
            title: me.title,
            role: me.role,
          },
        },
        null,
        2,
      ),
    );
    return;
  }

  console.log(`${pc.bold("프로필:")} ${profile.name}`);
  console.log(`${pc.bold("서버:")}   ${profile.serverUrl}`);
  console.log(`${pc.bold("이름:")}   ${me.displayName}`);
  console.log(`${pc.bold("이메일:")} ${me.email}`);
  if (me.role) {
    console.log(`${pc.bold("역할:")}   ${me.role}`);
  }
}

export function runProfileListCommand(): void {
  const { defaultProfile, profiles } = listProfiles();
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

export function runProfileUseCommand(name: string): void {
  const profile = setDefaultProfile(name);
  console.log(pc.green(`✓ 기본 프로필이 '${profile.name}' (${profile.serverUrl}) 으로 변경되었습니다.`));
}
