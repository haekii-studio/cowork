import { spawn } from "node:child_process";
import crypto from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  buildAuthorizeUrl,
  discoverOAuthMetadata,
  exchangeAuthorizationCode,
  FellowHttpClient,
  generatePkcePair,
  registerOAuthClient,
  tokenResponseToRecord,
} from "../src/infra/http-client.js";
import { createFileTokenBackend, resolveToken, saveToken } from "../src/infra/keychain.js";
import { upsertProfile } from "../src/infra/profiles.js";

const require = createRequire(import.meta.url);
const testDir = path.dirname(fileURLToPath(import.meta.url));
const cliRoot = path.resolve(testDir, "..");
const srcBinPath = path.join(cliRoot, "src", "bin", "fellow.ts");
const distBinPath = path.join(cliRoot, "dist", "bin", "fellow.js");
const tsxLoaderUrl = pathToFileURL(require.resolve("tsx")).href;

const VALID_PAT = ["fellow", "pat", "test_secret_123456"].join("_");
const INITIAL_ACCESS = "fellow_oauth_access_initial_999";
const INITIAL_REFRESH = "fellow_oauth_refresh_initial_888";
const REFRESHED_ACCESS = "fellow_oauth_access_refreshed_777";
const REFRESHED_REFRESH = "fellow_oauth_refresh_refreshed_666";
const ENV_OVERRIDE_TOKEN = ["fellow", "pat", "env_override_555"].join("_");

interface MockState {
  accessToken: string;
  refreshCalls: number;
  revokedTokens: string[];
  lastProposalBody: unknown;
  lastRegisterBody: unknown;
  lastTokenBody: Record<string, unknown> | null;
  force401Once: boolean;
}

let server: http.Server;
let baseUrl: string;
let mockState: MockState;
const tempDirs: string[] = [];

function createTempConfigDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fellow-cli-auth-"));
  tempDirs.push(dir);
  return dir;
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? (JSON.parse(text) as Record<string, unknown>) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function runFellow(
  args: string[],
  envOverrides: Record<string, string | undefined>,
  cwd: string = cliRoot,
): Promise<{ status: number; stdout: string; stderr: string }> {
  const useDist = existsSync(distBinPath);
  const runnerArgs = useDist ? [distBinPath, ...args] : ["--import", tsxLoaderUrl, srcBinPath, ...args];
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.FELLOW_TOKEN;
  delete env.FELLOW_PROFILE;
  delete env.FELLOW_SERVER_URL;
  delete env.FELLOW_PROJECT;
  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) {
      delete env[k];
    } else {
      env[k] = v;
    }
  }
  // spawnSync 를 쓰면 같은 프로세스 안의 mock HTTP 서버 이벤트 루프가 막히므로 비동기 spawn 을 사용합니다.
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, runnerArgs, {
      cwd,
      env,
      shell: false,
      windowsHide: true,
    });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({
        status: code ?? 1,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
      });
    });
  });
}

beforeAll(async () => {
  mockState = {
    accessToken: INITIAL_ACCESS,
    refreshCalls: 0,
    revokedTokens: [],
    lastProposalBody: null,
    lastRegisterBody: null,
    lastTokenBody: null,
    force401Once: false,
  };

  server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", baseUrl || "http://127.0.0.1");
    const sendJson = (status: number, body: unknown) => {
      res.statusCode = status;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(body));
    };

    if (req.method === "GET" && url.pathname === "/.well-known/oauth-authorization-server") {
      sendJson(200, {
        issuer: baseUrl,
        authorization_endpoint: `${baseUrl}/oauth/authorize`,
        token_endpoint: `${baseUrl}/oauth/token`,
        revocation_endpoint: `${baseUrl}/oauth/revoke`,
        registration_endpoint: `${baseUrl}/oauth/register`,
        scopes_supported: [
          "identity:read",
          "ontology:read",
          "ontology:propose",
          "ontology:write",
          "catalog:read",
        ],
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/oauth/register") {
      const body = await readJsonBody(req);
      mockState.lastRegisterBody = body;
      sendJson(201, {
        client_id: "fellow_cli_mock_client",
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name: body.client_name,
        redirect_uris: body.redirect_uris,
        grant_types: body.grant_types ?? ["authorization_code", "refresh_token"],
        response_types: body.response_types ?? ["code"],
        token_endpoint_auth_method: "none",
        scope: body.scope ?? "identity:read ontology:read ontology:propose ontology:write",
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/oauth/token") {
      const body = await readJsonBody(req);
      mockState.lastTokenBody = body;
      if (body.grant_type === "authorization_code") {
        if (!body.code || !body.code_verifier) {
          sendJson(400, { error: "invalid_grant", error_description: "Missing code or verifier" });
          return;
        }
        sendJson(200, {
          token_type: "Bearer",
          access_token: INITIAL_ACCESS,
          refresh_token: INITIAL_REFRESH,
          expires_in: 3600,
          scope: "identity:read ontology:read ontology:propose ontology:write",
          iss: baseUrl,
        });
        return;
      }
      if (body.grant_type === "refresh_token") {
        mockState.refreshCalls += 1;
        mockState.accessToken = REFRESHED_ACCESS;
        sendJson(200, {
          token_type: "Bearer",
          access_token: REFRESHED_ACCESS,
          refresh_token: REFRESHED_REFRESH,
          expires_in: 3600,
          scope: "identity:read ontology:read ontology:propose ontology:write",
          iss: baseUrl,
        });
        return;
      }
      sendJson(400, { error: "unsupported_grant_type" });
      return;
    }

    if (req.method === "POST" && url.pathname === "/oauth/revoke") {
      const body = await readJsonBody(req);
      if (typeof body.token === "string") {
        mockState.revokedTokens.push(body.token);
      }
      res.statusCode = 200;
      res.end();
      return;
    }

    // 보호 API 인증 검사
    const authHeader = req.headers.authorization ?? "";
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

    if (mockState.force401Once && bearer === INITIAL_ACCESS) {
      mockState.force401Once = false;
      sendJson(401, { error: "unauthorized", message: "Token expired" });
      return;
    }

    const allowed = new Set([VALID_PAT, mockState.accessToken, ENV_OVERRIDE_TOKEN]);
    if (!allowed.has(bearer)) {
      sendJson(401, { error: "unauthorized", message: "Invalid token" });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/v1/auth/me") {
      sendJson(200, {
        id: "user-1",
        email: "dev@example.com",
        displayName: "Developer",
        role: "member",
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/v1/ontology/pinned-summary") {
      sendJson(200, {
        asOf: "2027-01-02T00:00:00.000Z",
        markdown: "- `service:api`: Core API service",
        items: [
          {
            entityKey: "service:api",
            namespace: "service",
            domainGroup: "services",
            title: "Core API",
            summary: "Main backend service",
            status: "verified",
          },
        ],
        totalPinnedCount: 1,
        truncated: false,
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/v1/ontology/entities") {
      sendJson(200, {
        items: [
          {
            id: "ent-1",
            entityKey: "service:api",
            namespace: "service",
            domainGroup: "services",
            title: "Core API",
            summary: `matched query=${url.searchParams.get("q") ?? ""}`,
            status: "verified",
            pinned: true,
            validFrom: null,
            validTo: null,
            currentRevisionNo: 2,
            sourceChannel: "web",
          },
        ],
        nextCursor: null,
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/v1/ontology/entities/service%3Aapi") {
      sendJson(200, {
        id: "ent-1",
        entityKey: "service:api",
        namespace: "service",
        domainGroup: "services",
        title: "Core API",
        summary: "Main backend service",
        status: "verified",
        pinned: true,
        validFrom: null,
        validTo: null,
        currentRevisionNo: 2,
        sourceChannel: "web",
        attributes: { owner: "platform" },
        outgoingRelations: [],
        incomingRelations: [],
        createdAt: "2027-01-01T00:00:00.000Z",
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/v1/ontology/entities/service%3Aapi/impact") {
      sendJson(200, {
        rootEntityKey: "service:api",
        rootTitle: "Core API",
        directEntities: [
          {
            entityKey: "service:web",
            title: "Web App",
            domainGroup: "services",
            status: "verified",
            depth: 1,
            viaRelationType: "depends_on",
            relationLabel: "의존",
          },
        ],
        transitiveEntities: [],
        impactedAssets: [],
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/v1/ontology/proposals") {
      const body = await readJsonBody(req);
      mockState.lastProposalBody = body;
      sendJson(201, {
        id: "prop-1",
        entityKey: body.entityKey,
        domainGroup: body.domainGroup,
        kind: body.kind,
        status: "pending",
        afterPatch: body.afterPatch,
        reason: body.reason,
        sourceChannel: "mcp",
        createdAt: "2027-01-02T00:00:00.000Z",
      });
      return;
    }

    sendJson(404, { message: `Unhandled ${req.method} ${url.pathname}` });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        throw new Error("Mock server failed to bind");
      }
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  mockState.accessToken = INITIAL_ACCESS;
  mockState.refreshCalls = 0;
  mockState.revokedTokens = [];
  mockState.lastProposalBody = null;
  mockState.lastRegisterBody = null;
  mockState.lastTokenBody = null;
  mockState.force401Once = false;
});

afterEach(() => {
  delete process.env.FELLOW_CONFIG_DIR;
  delete process.env.FELLOW_TOKEN_STORE_MODE;
  delete process.env.FELLOW_TOKEN;
  delete process.env.FELLOW_PROFILE;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("OAuth 2.1 PKCE, auto-refresh, profiles, and KB API", () => {
  it("OAuth 메타데이터 탐색, DCR, PKCE S256 코드 교환을 수행한다", async () => {
    const configDir = createTempConfigDir();
    process.env.FELLOW_CONFIG_DIR = configDir;
    process.env.FELLOW_TOKEN_STORE_MODE = "file";

    const metadata = await discoverOAuthMetadata(baseUrl);
    expect(metadata.token_endpoint).toBe(`${baseUrl}/oauth/token`);

    const redirectUri = "http://127.0.0.1:41234/callback";
    const client = await registerOAuthClient({
      registrationEndpoint: metadata.registration_endpoint!,
      redirectUri,
    });
    expect(client.client_id).toBe("fellow_cli_mock_client");
    expect(mockState.lastRegisterBody).toMatchObject({
      client_name: "fellow-cli",
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: "none",
    });

    const { codeVerifier, codeChallenge } = generatePkcePair();
    const expectedChallenge = crypto
      .createHash("sha256")
      .update(codeVerifier, "ascii")
      .digest("base64url");
    expect(codeChallenge).toBe(expectedChallenge);

    const authUrl = new URL(
      buildAuthorizeUrl({
        authorizationEndpoint: metadata.authorization_endpoint,
        clientId: client.client_id,
        redirectUri,
        scope: "identity:read ontology:read ontology:propose ontology:write",
        state: "state-123",
        codeChallenge,
      }),
    );
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");

    const tokenRes = await exchangeAuthorizationCode({
      tokenEndpoint: metadata.token_endpoint,
      clientId: client.client_id,
      code: "mock-code",
      codeVerifier,
      redirectUri,
    });
    const record = tokenResponseToRecord(tokenRes);
    const backend = createFileTokenBackend();
    await saveToken("oauth-prof", record, backend);

    const loaded = await resolveToken("oauth-prof", backend);
    expect(loaded?.record.accessToken).toBe(INITIAL_ACCESS);
    expect(loaded?.record.refreshToken).toBe(INITIAL_REFRESH);
  });

  it("만료된 토큰 또는 401 응답 시 자동으로 refresh_token 으로 갱신한다", async () => {
    const configDir = createTempConfigDir();
    process.env.FELLOW_CONFIG_DIR = configDir;
    process.env.FELLOW_TOKEN_STORE_MODE = "file";

    const backend = createFileTokenBackend();
    upsertProfile({
      name: "refresh-test",
      serverUrl: baseUrl,
      clientId: "fellow_cli_mock_client",
    });
    await saveToken(
      "refresh-test",
      {
        accessToken: INITIAL_ACCESS,
        refreshToken: INITIAL_REFRESH,
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
        authType: "oauth",
      },
      backend,
    );

    const client = new FellowHttpClient({
      serverUrl: baseUrl,
      profileName: "refresh-test",
      clientId: "fellow_cli_mock_client",
      tokenBackend: backend,
    });

    const me = await client.getMe();
    expect(me.email).toBe("dev@example.com");
    expect(mockState.refreshCalls).toBe(1);

    const updated = await resolveToken("refresh-test", backend);
    expect(updated?.record.accessToken).toBe(REFRESHED_ACCESS);

    // 401 기반 재시도도 검증
    mockState.accessToken = INITIAL_ACCESS;
    mockState.force401Once = true;
    await saveToken(
      "refresh-test",
      {
        accessToken: INITIAL_ACCESS,
        refreshToken: INITIAL_REFRESH,
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        authType: "oauth",
      },
      backend,
    );
    const meAfter401 = await client.getMe();
    expect(meAfter401.id).toBe("user-1");
    expect(mockState.refreshCalls).toBe(2);
  });

  it("CLI 명령은 멀티 프로필을 분리하고, 정확한 proposal DTO를 전송하며, 토큰 원문을 절대 출력하지 않는다", async () => {
    const configDir = createTempConfigDir();
    const env = {
      FELLOW_CONFIG_DIR: configDir,
      FELLOW_TOKEN_STORE_MODE: "file",
    };

    const loginWork = await runFellow(
      ["login", "--url", baseUrl, "--profile", "work", "--token", VALID_PAT],
      env,
    );
    expect(loginWork.status).toBe(0);
    expect(loginWork.stdout).not.toContain(VALID_PAT);
    expect(loginWork.stderr).not.toContain(VALID_PAT);

    const loginPersonal = await runFellow(
      ["login", "--url", baseUrl, "--profile", "personal", "--token", ENV_OVERRIDE_TOKEN],
      env,
    );
    expect(loginPersonal.status).toBe(0);
    expect(loginPersonal.stdout).not.toContain(ENV_OVERRIDE_TOKEN);

    const listRes = await runFellow(["profile", "list"], env);
    expect(listRes.status).toBe(0);
    expect(listRes.stdout).toContain("work");
    expect(listRes.stdout).toContain("personal");

    const useRes = await runFellow(["profile", "use", "work"], env);
    expect(useRes.status).toBe(0);

    const whoamiRes = await runFellow(["whoami"], env);
    expect(whoamiRes.status).toBe(0);
    expect(whoamiRes.stdout).toContain("dev@example.com");
    expect(whoamiRes.stdout).not.toContain(VALID_PAT);

    const pinnedRes = await runFellow(["kb", "pinned"], env);
    expect(pinnedRes.status).toBe(0);
    expect(pinnedRes.stdout).toContain("service:api");

    const searchRes = await runFellow(["kb", "search", "api", "--namespace", "service"], env);
    expect(searchRes.status).toBe(0);
    expect(searchRes.stdout).toContain("matched query=api");

    const getRes = await runFellow(["kb", "get", "service:api", "--impact"], env);
    expect(getRes.status).toBe(0);
    expect(getRes.stdout).toContain("Core API");
    expect(getRes.stdout).toContain("service:web");

    const proposeRes = await runFellow(
      [
        "kb",
        "propose",
        "service:api",
        "--domain",
        "services",
        "--kind",
        "update",
        "--patch",
        JSON.stringify({ summary: "Updated API summary" }),
        "--reason",
        "reflect architecture change",
      ],
      env,
    );
    expect(proposeRes.status).toBe(0);
    expect(mockState.lastProposalBody).toEqual({
      entityKey: "service:api",
      domainGroup: "services",
      kind: "update",
      afterPatch: { summary: "Updated API summary" },
      reason: "reflect architecture change",
    });

    const logoutRes = await runFellow(["logout", "--profile", "work"], env);
    expect(logoutRes.status).toBe(0);
    expect(mockState.revokedTokens).toContain(VALID_PAT);
    expect(logoutRes.stdout).not.toContain(VALID_PAT);
    expect(logoutRes.stderr).not.toContain(VALID_PAT);

    // 삭제 후 FELLOW_TOKEN 환경변수가 키체인보다 우선 동작해야 함
    const envWhoami = await runFellow(["whoami", "--profile", "work"], {
      ...env,
      FELLOW_TOKEN: ENV_OVERRIDE_TOKEN,
    });
    expect(envWhoami.status).toBe(0);
    expect(envWhoami.stdout).toContain("dev@example.com");
    expect(envWhoami.stdout).not.toContain(ENV_OVERRIDE_TOKEN);
  });

  it(".fellow/lock.json serverUrl 자동 감지 로그인, -o json, 닫힌 에러 코드를 반환한다", async () => {
    const configDir = createTempConfigDir();
    const projectDir = createTempConfigDir();
    const env = {
      FELLOW_CONFIG_DIR: configDir,
      FELLOW_TOKEN_STORE_MODE: "file",
    };

    // 미인증 상태 -o json -> E_AUTH_REQUIRED
    const unauthRes = await runFellow(["whoami", "-o", "json"], env, projectDir);
    expect(unauthRes.status).toBe(1);
    const unauthJson = JSON.parse(unauthRes.stdout) as { ok: boolean; error: { code: string } };
    expect(unauthJson.ok).toBe(false);
    expect(unauthJson.error.code).toBe("E_AUTH_REQUIRED");

    // 비대화형 -o json 로그인(URL 없음) -> E_INTERACTION_REQUIRED
    const noUrlRes = await runFellow(["login", "-o", "json"], env, projectDir);
    expect(noUrlRes.status).toBe(1);
    const noUrlJson = JSON.parse(noUrlRes.stdout) as { ok: boolean; error: { code: string } };
    expect(noUrlJson.ok).toBe(false);
    expect(noUrlJson.error.code).toBe("E_INTERACTION_REQUIRED");

    // .fellow/lock.json serverUrl 자동 감지 + PAT 로그인 -o json
    mkdirSync(path.join(projectDir, ".fellow"), { recursive: true });
    writeFileSync(
      path.join(projectDir, ".fellow", "lock.json"),
      JSON.stringify({
        schemaVersion: 1,
        serverUrl: baseUrl,
        project: "demo-app",
        targets: ["antigravity"],
        entries: {},
        updatedAt: "2027-01-02T00:00:00.000Z",
      }),
      "utf8",
    );

    const browserInJson = await runFellow(["login", "-o", "json"], env, projectDir);
    expect(browserInJson.status).toBe(1);
    expect(JSON.parse(browserInJson.stdout).error.code).toBe("E_INTERACTION_REQUIRED");

    const autoLoginRes = await runFellow(
      ["login", "--token", VALID_PAT, "-o", "json"],
      env,
      projectDir,
    );
    expect(autoLoginRes.status).toBe(0);
    const autoLoginJson = JSON.parse(autoLoginRes.stdout) as {
      ok: boolean;
      serverUrl: string;
      serverUrlSource: string;
    };
    expect(autoLoginJson.ok).toBe(true);
    expect(autoLoginJson.serverUrl).toBe(baseUrl);
    expect(autoLoginJson.serverUrlSource).toBe("lockfile");
  });
});
