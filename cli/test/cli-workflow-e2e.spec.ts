import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const testDir = path.dirname(fileURLToPath(import.meta.url));
const cliRoot = path.resolve(testDir, "..");
const srcBinPath = path.join(cliRoot, "src", "bin", "fellow.ts");
const distBinPath = path.join(cliRoot, "dist", "bin", "fellow.js");
const tsxLoaderUrl = pathToFileURL(require.resolve("tsx")).href;

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function runGit(args: string[], cwd: string): void {
  const res = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    shell: false,
    windowsHide: true,
  });
  if (res.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${res.stderr || res.stdout}`);
  }
}

function runFellow(
  args: string[],
  cwd: string,
  extraEnv: Record<string, string | undefined> = {},
): { status: number; stdout: string; stderr: string } {
  const useDist = existsSync(distBinPath);
  const runnerArgs = useDist ? [distBinPath, ...args] : ["--import", tsxLoaderUrl, srcBinPath, ...args];

  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.FELLOW_SKIP_HOOK;
  for (const [k, v] of Object.entries(extraEnv)) {
    if (v === undefined) {
      delete env[k];
    } else {
      env[k] = v;
    }
  }

  const res = spawnSync(process.execPath, runnerArgs, {
    cwd,
    env,
    encoding: "utf8",
    shell: false,
    windowsHide: true,
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
  };
}

function setupSampleGitRepo(): { repoRoot: string; adrPath: string; originalAdr: string } {
  const repoRoot = createTempDir("fellow-cli-e2e-");
  runGit(["init"], repoRoot);
  runGit(["config", "user.name", "Test User"], repoRoot);
  runGit(["config", "user.email", "test@example.com"], repoRoot);

  const adrDir = path.join(repoRoot, "docs", "adr");
  const adrPath = path.join(adrDir, "0001-sample.md");
  const originalAdr = "# ADR-0001: Sample Decision\n\n- Status: Accepted\n";
  writeFileSync(path.join(repoRoot, "AGENTS.md"), "# Existing Project Notes\n\nKeep me.\n", "utf8");
  runGit(["config", "core.autocrlf", "false"], repoRoot);
  mkdirSync(adrDir, { recursive: true });
  writeFileSync(adrPath, originalAdr, "utf8");
  runGit(["add", "."], repoRoot);
  runGit(["commit", "-m", "chore: initial commit"], repoRoot);

  return { repoRoot, adrPath, originalAdr };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("fellow CLI workflow E2E", () => {
  it("init -> start -> hook block -> next -> adrImmutable fail/pass -> hook pass", () => {
    const { repoRoot, adrPath, originalAdr } = setupSampleGitRepo();

    // 1. init --hooks githooks (1회차)
    const init1 = runFellow(["init", "--hooks", "githooks"], repoRoot);
    expect(init1.status).toBe(0);
    expect(existsSync(path.join(repoRoot, ".fellow", "config.yml"))).toBe(true);
    expect(existsSync(path.join(repoRoot, ".githooks", "pre-commit"))).toBe(true);

    const hooksPathRes = spawnSync("git", ["config", "--get", "core.hooksPath"], {
      cwd: repoRoot,
      encoding: "utf8",
      shell: false,
    });
    expect(hooksPathRes.stdout.trim()).toBe(".githooks");

    // 2. init --hooks githooks (2회차 — AGENTS.md 멱등성 및 기존 내용 보존)
    const init2 = runFellow(["init", "--hooks", "githooks"], repoRoot);
    expect(init2.status).toBe(0);
    const agentsMd = readFileSync(path.join(repoRoot, "AGENTS.md"), "utf8");
    expect(agentsMd).toContain("Keep me.");
    expect(agentsMd.match(/<!-- fellow:start -->/g)?.length).toBe(1);
    expect(agentsMd.match(/<!-- fellow:end -->/g)?.length).toBe(1);

    // 3. start builtin:spec-and-decision
    const startRes = runFellow(["start", "builtin:spec-and-decision"], repoRoot);
    expect(startRes.status).toBe(0);
    expect(existsSync(path.join(repoRoot, ".fellow", "state.json"))).toBe(true);

    // 4. pre-commit 훅은 비최종 상태에서 차단되어야 함
    const hookBlocked = runFellow(["hook", "pre-commit"], repoRoot);
    expect(hookBlocked.status).toBe(1);
    expect(hookBlocked.stderr).toContain("fellow verify");
    expect(hookBlocked.stderr).toContain("FELLOW_SKIP_HOOK=1");

    // 5. next FEATURE -> spec_agree (템플릿 복사) -> next (단일 이벤트 자동 선택) -> implement
    const nextFeature = runFellow(["next", "FEATURE"], repoRoot);
    expect(nextFeature.status).toBe(0);
    expect(existsSync(path.join(repoRoot, "docs", "specs", "draft-spec.md"))).toBe(true);

    const nextImplement = runFellow(["next"], repoRoot);
    expect(nextImplement.status).toBe(0);

    const statusJson = runFellow(["status", "--json"], repoRoot);
    expect(statusJson.status).toBe(0);
    const parsedStatus = JSON.parse(statusJson.stdout) as { currentState: string; isFinal: boolean };
    expect(parsedStatus.currentState).toBe("implement");
    expect(parsedStatus.isFinal).toBe(false);

    // 6. 커밋된 ADR 수정 -> verify 실패
    writeFileSync(adrPath, `${originalAdr}\nTampered line\n`, "utf8");
    const verifyFail = runFellow(["verify"], repoRoot);
    expect(verifyFail.status).toBe(1);
    expect(verifyFail.stdout).toContain("adr-immutable");
    expect(verifyFail.stdout).toContain("복구 안내");

    // 7. ADR 복구 -> verify 통과 및 최종 상태 도달 -> hook 통과
    writeFileSync(adrPath, originalAdr, "utf8");
    const verifyPass = runFellow(["verify"], repoRoot);
    expect(verifyPass.status).toBe(0);
    expect(verifyPass.stdout).toContain("verified");

    const hookPass = runFellow(["hook", "pre-commit"], repoRoot);
    expect(hookPass.status).toBe(0);
  });

  it("FELLOW_SKIP_HOOK=1 및 --quick 모드로 pre-commit 게이트를 우회한다", () => {
    const { repoRoot } = setupSampleGitRepo();

    const startRes = runFellow(["start", "builtin:spec-and-decision"], repoRoot);
    expect(startRes.status).toBe(0);

    const skipRes = runFellow(["hook", "pre-commit"], repoRoot, { FELLOW_SKIP_HOOK: "1" });
    expect(skipRes.status).toBe(0);

    const quickStart = runFellow(["start", "builtin:spec-and-decision", "--quick"], repoRoot);
    expect(quickStart.status).toBe(0);

    const quickHook = runFellow(["hook", "pre-commit"], repoRoot);
    expect(quickHook.status).toBe(0);
  });

  it("init --hooks lefthook 은 lefthook.yml 에 workflow-gate 를 멱등적으로 추가한다", () => {
    const { repoRoot } = setupSampleGitRepo();

    const res1 = runFellow(["init", "--hooks", "lefthook"], repoRoot);
    expect(res1.status).toBe(0);
    const res2 = runFellow(["init", "--hooks", "lefthook"], repoRoot);
    expect(res2.status).toBe(0);

    const lefthookYml = readFileSync(path.join(repoRoot, "lefthook.yml"), "utf8");
    expect(lefthookYml).toContain("fellow hook pre-commit");
    expect(lefthookYml.match(/workflow-gate:/g)?.length).toBe(1);
  });
});
