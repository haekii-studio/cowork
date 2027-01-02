import { spawn } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { computeAggregateContentHash, getCacheBlob, sha256Hex } from "../src/infra/cas-cache.js";

const require = createRequire(import.meta.url);
const testDir = path.dirname(fileURLToPath(import.meta.url));
const cliRoot = path.resolve(testDir, "..");
const srcBinPath = path.join(cliRoot, "src", "bin", "fellow.ts");
const distBinPath = path.join(cliRoot, "dist", "bin", "fellow.js");
const tsxLoaderUrl = pathToFileURL(require.resolve("tsx")).href;

const VALID_PAT = ["fellow", "pat", "catalog_test_99999"].join("_");
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);

interface MockServerState {
  demoSkillBody: string;
  demoSkillVersion: string;
  lastPullKeys: string[];
  lastDriftPayload: { items?: Array<Record<string, unknown>> } | null;
  lastPublishPayload: Record<string, unknown> | null;
  lastProposalPayload: Record<string, unknown> | null;
  publishStatus: number;
  publishErrorCode?: string;
}

let server: http.Server;
let baseUrl: string;
let state: MockServerState;
const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      resolve(text ? (JSON.parse(text) as Record<string, unknown>) : {});
    });
    req.on("error", reject);
  });
}

function runFellow(
  args: string[],
  envOverrides: Record<string, string | undefined>,
  cwd: string,
): Promise<{ status: number; stdout: string; stderr: string }> {
  const useDist = existsSync(distBinPath);
  const runnerArgs = useDist ? [distBinPath, ...args] : ["--import", tsxLoaderUrl, srcBinPath, ...args];
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.FELLOW_TOKEN;
  delete env.FELLOW_PROFILE;
  delete env.FELLOW_SERVER_URL;
  delete env.FELLOW_PROJECT;
  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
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

function buildDemoItem() {
  const guideRef = "# 참고 문서\n세부 가이드";
  const body = state.demoSkillBody;
  const subFiles = [
    { relPath: "references/guide.md", contentHash: sha256Hex(guideRef), executable: false },
    { relPath: "assets/logo.png", contentHash: sha256Hex(PNG_BYTES), executable: false },
  ];
  return {
    canonicalKey: "skill.demo",
    itemType: "skill",
    deliveryHint: "skill",
    slug: "demo",
    title: "데모 스킬",
    description: "테스트용 표준 스킬",
    version: state.demoSkillVersion,
    targetPath: ".agents/skills/demo",
    baseHash: computeAggregateContentHash(body, subFiles),
    files: [
      {
        path: ".agents/skills/demo/SKILL.md",
        content: body,
        sha256: `sha256:${sha256Hex(body)}`,
        mimeType: "text/markdown; charset=utf-8",
        sizeBytes: Buffer.byteLength(body, "utf8"),
        isBinary: false,
        executable: false,
      },
      {
        path: ".agents/skills/demo/references/guide.md",
        content: guideRef,
        sha256: `sha256:${sha256Hex(guideRef)}`,
        mimeType: "text/markdown; charset=utf-8",
        sizeBytes: Buffer.byteLength(guideRef, "utf8"),
        isBinary: false,
        executable: false,
      },
      {
        path: ".agents/skills/demo/assets/logo.png",
        downloadUrl: "/api/v1/catalog/skills/demo/file/raw?path=assets%2Flogo.png",
        sha256: `sha256:${sha256Hex(PNG_BYTES)}`,
        mimeType: "image/png",
        sizeBytes: PNG_BYTES.length,
        isBinary: true,
        executable: false,
      },
    ],
  };
}

function buildRuleItem() {
  const body = "---\nname: backend-nestjs\ndescription: NestJS 백엔드 규칙\n---\n# NestJS 규칙\n- CQRS 준수\n";
  return {
    canonicalKey: "guide.backend-nestjs",
    itemType: "guide",
    deliveryHint: "agents_routed",
    slug: "backend-nestjs",
    title: "NestJS 백엔드 규칙",
    description: "NestJS 경량 CQRS 표준",
    version: "1.0.0",
    targetPath: ".agents/skills/backend-nestjs",
    baseHash: computeAggregateContentHash(body, []),
    files: [
      {
        path: ".agents/skills/backend-nestjs/SKILL.md",
        content: body,
        sha256: `sha256:${sha256Hex(body)}`,
        mimeType: "text/markdown; charset=utf-8",
        sizeBytes: Buffer.byteLength(body, "utf8"),
        isBinary: false,
        executable: false,
      },
    ],
  };
}

beforeAll(async () => {
  state = {
    demoSkillBody: "# Demo Skill v1\nOriginal content\n",
    demoSkillVersion: "1.0.0",
    lastPullKeys: [],
    lastDriftPayload: null,
    lastPublishPayload: null,
    lastProposalPayload: null,
    publishStatus: 201,
  };

  server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", baseUrl || "http://127.0.0.1");
    const sendJson = (status: number, body: unknown) => {
      res.statusCode = status;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(body));
    };

    const bearer = req.headers.authorization?.startsWith("Bearer ")
      ? req.headers.authorization.slice(7).trim()
      : "";
    if (bearer !== VALID_PAT) {
      sendJson(401, { code: "COMMON_UNAUTHORIZED", message: "Unauthorized" });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/v1/auth/me") {
      sendJson(200, { id: "u1", email: "dev@example.com", displayName: "Dev", role: "owner" });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/v1/catalog/skills/demo/file/raw") {
      res.statusCode = 200;
      res.setHeader("Content-Type", "image/png");
      res.end(PNG_BYTES);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/v1/catalog/items/mcp/github") {
      sendJson(200, {
        id: "mcp-1",
        itemType: "mcp",
        slug: "github",
        canonicalKey: "mcp.github",
        title: "GitHub MCP",
        description: "GitHub integration MCP",
        visibility: "org_private",
        origin: "local",
        audience: "dev",
        runtime: "workspace",
        status: "verified",
        version: "1.2.0",
        tags: ["git"],
        spec: {
          transport: "http",
          url: "https://mcp.example.com/github",
          headers: { "X-Team": "core" },
        },
        contentBody: null,
        files: [],
        createdAt: "2027-01-01T00:00:00.000Z",
        updatedAt: "2027-01-01T00:00:00.000Z",
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/v1/catalog/projects/my-app/pull") {
      const body = await readJsonBody(req);
      const keys = Array.isArray(body.canonicalKeys) ? body.canonicalKeys.map(String) : [];
      state.lastPullKeys = keys;
      const all = [buildDemoItem(), buildRuleItem()];
      const selected = all.filter((item) => keys.includes(item.canonicalKey));
      sendJson(200, {
        projectSlug: "my-app",
        items: selected,
        agentsManagedBlock: "",
        lockFilePath: ".agents/context.lock.json",
        lockEntries: {},
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/v1/catalog/projects/my-app/drift") {
      const body = await readJsonBody(req);
      const items = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [];
      state.lastDriftPayload = { items };
      const summary = { up_to_date: 0, outdated: 0, drifted: 0, frozen: 0 };
      const results = items.map((entry) => {
        const key = String(entry.canonicalKey);
        const mode = entry.mode === "frozen" ? "frozen" : "tracked";
        const latestVersion = key === "skill.demo" ? state.demoSkillVersion : "1.0.0";
        const status =
          mode === "frozen"
            ? "frozen"
            : entry.observedHash && entry.observedHash !== entry.baseHash
              ? "drifted"
              : entry.version !== latestVersion
                ? "outdated"
                : "up_to_date";
        summary[status] += 1;
        return {
          canonicalKey: key,
          itemType: key.startsWith("guide.") ? "guide" : "skill",
          title: key,
          targetPath: String(entry.targetPath ?? ""),
          status,
          mode,
          frozenReason: null,
          lockedVersion: String(entry.version),
          latestVersion,
          baseHash: String(entry.baseHash),
          observedHash: (entry.observedHash as string | null) ?? null,
          latestHash: null,
          changelog: null,
          suggestedActions: [],
        };
      });
      sendJson(200, {
        checkedAt: "2027-01-02T00:00:00.000Z",
        summary,
        items: results,
      });
      return;
    }

    if (req.method === "POST" && /^\/api\/v1\/catalog\/items\/[^/]+\/[^/]+\/revisions$/.test(url.pathname)) {
      const body = await readJsonBody(req);
      state.lastPublishPayload = body;
      if (state.publishStatus !== 201) {
        sendJson(state.publishStatus, {
          code: state.publishErrorCode ?? "COMMON_FORBIDDEN",
          message: state.publishStatus === 410 ? "Git source protected" : "Permission denied",
        });
        return;
      }
      sendJson(201, {
        id: "rev-1",
        catalogItemId: "item-1",
        revisionNo: 1,
        version: body.version,
        contentHash: "sha256:abc",
        contentBody: body.contentBody ?? null,
        files: [],
        changelog: body.changelog ?? "",
        createdBy: "u1",
        createdAt: "2027-01-02T00:00:00.000Z",
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/v1/catalog/proposals") {
      const body = await readJsonBody(req);
      state.lastProposalPayload = body;
      sendJson(201, {
        id: "prop-1",
        canonicalKey: body.canonicalKey,
        baseVersion: body.baseVersion,
        summary: body.summary,
        status: "pending",
        createdAt: "2027-01-02T00:00:00.000Z",
      });
      return;
    }

    sendJson(404, { message: `Unhandled ${req.method} ${url.pathname}` });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") throw new Error("Mock server bind failed");
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  state.demoSkillBody = "# Demo Skill v1\nOriginal content\n";
  state.demoSkillVersion = "1.0.0";
  state.lastPullKeys = [];
  state.lastDriftPayload = null;
  state.lastPublishPayload = null;
  state.lastProposalPayload = null;
  state.publishStatus = 201;
  state.publishErrorCode = undefined;
});

afterEach(() => {
  delete process.env.FELLOW_CONFIG_DIR;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Fellow CLI catalog deployment, native adapters, drift, publish, and propose", () => {
  it("init → install → 네이티브 어댑터(CAS 캐시/심링크/MDC/AGENTS/MCP) → pull --frozen → drift → pull → publish → propose", async () => {
    const configDir = createTempDir("fellow-cli-cfg-");
    const projectDir = createTempDir("fellow-cli-proj-");
    process.env.FELLOW_CONFIG_DIR = configDir;
    const env = {
      FELLOW_CONFIG_DIR: configDir,
      FELLOW_TOKEN_STORE_MODE: "file",
    };

    // 기존 수동 AGENTS.md / .mcp.json 보존 검증용 선행 파일
    writeFileSync(path.join(projectDir, "AGENTS.md"), "# My Project\nManual guideline.\n", "utf8");
    writeFileSync(
      path.join(projectDir, ".mcp.json"),
      JSON.stringify({ mcpServers: { "manual-server": { command: "npx", args: ["-y", "demo"] } } }, null, 2),
      "utf8",
    );

    // 1. init
    const initRes = await runFellow(
      ["init", "--project", "my-app", "--url", baseUrl, "-o", "json"],
      env,
      projectDir,
    );
    expect(initRes.status).toBe(0);
    expect(JSON.parse(initRes.stdout)).toMatchObject({ ok: true, project: "my-app", serverUrl: baseUrl });

    // 2. login (lockfile 자동 감지)
    const loginRes = await runFellow(["login", "--token", VALID_PAT, "-o", "json"], env, projectDir);
    expect(loginRes.status).toBe(0);

    // 3. install (skill.demo + rule.backend-nestjs + mcp.github)
    const installRes = await runFellow(
      ["install", "skill.demo", "rule.backend-nestjs", "mcp.github", "-o", "json"],
      env,
      projectDir,
    );
    expect(installRes.status).toBe(0);
    const installJson = JSON.parse(installRes.stdout) as { ok: boolean; skills: unknown[]; mcps: unknown[] };
    expect(installJson.ok).toBe(true);
    expect(installJson.skills).toHaveLength(2);
    expect(installJson.mcps).toHaveLength(1);
    expect(state.lastPullKeys).toEqual(["skill.demo", "guide.backend-nestjs"]);

    // CAS 캐시 저장 확인
    const pngSha = sha256Hex(PNG_BYTES);
    expect(getCacheBlob(pngSha)?.equals(PNG_BYTES)).toBe(true);

    // 단일 원본(.agents/skills) 배치 확인
    expect(readFileSync(path.join(projectDir, ".agents/skills/demo/SKILL.md"), "utf8")).toBe(
      state.demoSkillBody,
    );
    expect(readFileSync(path.join(projectDir, ".agents/skills/demo/assets/logo.png")).equals(PNG_BYTES)).toBe(
      true,
    );

    // 참여 도구 링크(Windows 정션/POSIX 심링크 또는 복사) 확인
    for (const rel of [".claude/skills/demo", ".cursor/skills/demo", ".codex/skills/demo"]) {
      const full = path.join(projectDir, rel);
      expect(existsSync(full)).toBe(true);
      expect(lstatSync(full).isSymbolicLink() || lstatSync(full).isDirectory()).toBe(true);
    }

    // Cursor .mdc 생성 + 이중 frontmatter 없음 확인
    const mdcContent = readFileSync(
      path.join(projectDir, ".cursor/rules/fellow-backend-nestjs.mdc"),
      "utf8",
    );
    expect(mdcContent).toContain("alwaysApply: true");
    expect(mdcContent.match(/^---$/gm)?.length).toBe(2);

    // AGENTS.md 수동 내용 보존 + 관리 섹션 갱신 확인
    const agentsContent = readFileSync(path.join(projectDir, "AGENTS.md"), "utf8");
    expect(agentsContent).toContain("Manual guideline.");
    expect(agentsContent).toContain("<!-- managed:context:start -->");
    expect(agentsContent).toContain(".agents/skills/backend-nestjs/SKILL.md");
    expect(agentsContent).not.toContain(".agents/skills/demo/SKILL.md");

    // .mcp.json 및 .cursor/mcp.json 수동 서버 보존 + github 병합 확인
    const rootMcp = JSON.parse(readFileSync(path.join(projectDir, ".mcp.json"), "utf8")) as {
      mcpServers: Record<string, unknown>;
    };
    expect(rootMcp.mcpServers["manual-server"]).toEqual({ command: "npx", args: ["-y", "demo"] });
    expect(rootMcp.mcpServers.github).toMatchObject({ type: "http", url: "https://mcp.example.com/github" });
    const cursorMcp = JSON.parse(readFileSync(path.join(projectDir, ".cursor/mcp.json"), "utf8")) as {
      mcpServers: Record<string, unknown>;
    };
    expect(cursorMcp.mcpServers.github).toMatchObject({ type: "http", url: "https://mcp.example.com/github" });

    // 4. pull --frozen (무결성 통과)
    const frozenOk = await runFellow(["pull", "--frozen", "-o", "json"], env, projectDir);
    expect(frozenOk.status).toBe(0);
    expect(JSON.parse(frozenOk.stdout)).toMatchObject({ ok: true, mode: "frozen", drifted: 0 });

    // 5. 로컬 수정 → pull --frozen E_DRIFT_DETECTED (파일 미변조)
    const demoSkillPath = path.join(projectDir, ".agents/skills/demo/SKILL.md");
    writeFileSync(demoSkillPath, "# Demo Skill v1\nLocal tweak\n", "utf8");
    const frozenFail = await runFellow(["pull", "--frozen", "-o", "json"], env, projectDir);
    expect(frozenFail.status).toBe(1);
    const frozenFailJson = JSON.parse(frozenFail.stdout) as {
      ok: boolean;
      error: { code: string };
    };
    expect(frozenFailJson.ok).toBe(false);
    expect(frozenFailJson.error.code).toBe("E_DRIFT_DETECTED");
    expect(readFileSync(demoSkillPath, "utf8")).toContain("Local tweak");

    // 6. drift 명령 서버 검진 확인
    const driftRes = await runFellow(["drift", "-o", "json"], env, projectDir);
    expect(driftRes.status).toBe(0);
    const driftJson = JSON.parse(driftRes.stdout) as { summary: { drifted: number; up_to_date: number } };
    expect(driftJson.summary.drifted).toBe(1);
    expect(driftJson.summary.up_to_date).toBe(2);

    // 7. frozen 항목 보호 + tracked 항목 복원
    const lockPath = path.join(projectDir, ".fellow/lock.json");
    const lockObj = JSON.parse(readFileSync(lockPath, "utf8")) as {
      entries: Record<string, { mode: string }>;
    };
    lockObj.entries["guide.backend-nestjs"]!.mode = "frozen";
    writeFileSync(lockPath, JSON.stringify(lockObj, null, 2), "utf8");
    const rulePath = path.join(projectDir, ".agents/skills/backend-nestjs/SKILL.md");
    writeFileSync(rulePath, "# Keep Frozen\n", "utf8");

    const pullRes = await runFellow(["pull", "-o", "json"], env, projectDir);
    expect(pullRes.status).toBe(0);
    expect(readFileSync(demoSkillPath, "utf8")).toBe(state.demoSkillBody);
    expect(readFileSync(rulePath, "utf8")).toBe("# Keep Frozen\n");

    // 8. publish 성공 + Git 보호(410 -> E_GIT_SOURCE_PROTECTED) + 권한 거부(403 -> E_PERMISSION_DENIED)
    const localSkillDir = path.join(projectDir, "local-skill");
    mkdirSync(path.join(localSkillDir, "references"), { recursive: true });
    writeFileSync(
      path.join(localSkillDir, "SKILL.md"),
      "---\nname: local-skill\ntitle: 로컬 스킬\ndescription: 발행 테스트\nversion: 0.2.0\n---\n# 본문\n",
      "utf8",
    );
    writeFileSync(path.join(localSkillDir, "references/note.md"), "참고\n", "utf8");

    const pubOk = await runFellow(
      ["publish", localSkillDir, "--version", "0.2.1", "--changelog", "첫 발행", "-o", "json"],
      env,
      projectDir,
    );
    expect(pubOk.status).toBe(0);
    expect(state.lastPublishPayload).toMatchObject({
      version: "0.2.1",
      changelog: "첫 발행",
      title: "로컬 스킬",
    });

    state.publishStatus = 410;
    state.publishErrorCode = "PLUGIN_SOURCE_GIT_ONLY";
    const pubGitErr = await runFellow(["publish", localSkillDir, "-o", "json"], env, projectDir);
    expect(pubGitErr.status).toBe(1);
    expect(JSON.parse(pubGitErr.stdout).error.code).toBe("E_GIT_SOURCE_PROTECTED");

    state.publishStatus = 403;
    state.publishErrorCode = "COMMON_FORBIDDEN";
    const pubPermErr = await runFellow(["publish", localSkillDir, "-o", "json"], env, projectDir);
    expect(pubPermErr.status).toBe(1);
    expect(JSON.parse(pubPermErr.stdout).error.code).toBe("E_PERMISSION_DENIED");

    // 9. propose: 락파일에서 canonicalKey / baseVersion 자동 추론
    const propRes = await runFellow(
      ["propose", path.join(projectDir, ".agents/skills/demo"), "--summary", "개선안 제출", "-o", "json"],
      env,
      projectDir,
    );
    expect(propRes.status).toBe(0);
    expect(state.lastProposalPayload).toMatchObject({
      canonicalKey: "skill.demo",
      baseVersion: "1.0.0",
      summary: "개선안 제출",
    });
  });

  it("init --no-server-url 은 install·pull 이후에도 .fellow/lock.json 에 serverUrl 을 기록하지 않는다", async () => {
    const configDir = createTempDir("fellow-cli-nosrv-cfg-");
    const projectDir = createTempDir("fellow-cli-nosrv-proj-");
    process.env.FELLOW_CONFIG_DIR = configDir;
    const env = {
      FELLOW_CONFIG_DIR: configDir,
      FELLOW_SERVER_URL: baseUrl,
      FELLOW_TOKEN: VALID_PAT,
    };

    const initRes = await runFellow(
      ["init", "--project", "my-app", "--no-server-url", "-o", "json"],
      env,
      projectDir,
    );
    expect(initRes.status).toBe(0);
    expect(JSON.parse(initRes.stdout).serverUrl).toBeNull();

    const lockAfterInit = JSON.parse(
      readFileSync(path.join(projectDir, ".fellow/lock.json"), "utf8"),
    ) as Record<string, unknown>;
    expect("serverUrl" in lockAfterInit).toBe(false);

    const installRes = await runFellow(["install", "skill.demo", "-o", "json"], env, projectDir);
    expect(installRes.status).toBe(0);
    const lockAfterInstall = JSON.parse(
      readFileSync(path.join(projectDir, ".fellow/lock.json"), "utf8"),
    ) as Record<string, unknown>;
    expect("serverUrl" in lockAfterInstall).toBe(false);

    const pullRes = await runFellow(["pull", "-o", "json"], env, projectDir);
    expect(pullRes.status).toBe(0);
    const lockAfterPull = JSON.parse(
      readFileSync(path.join(projectDir, ".fellow/lock.json"), "utf8"),
    ) as Record<string, unknown>;
    expect("serverUrl" in lockAfterPull).toBe(false);
  });
});
