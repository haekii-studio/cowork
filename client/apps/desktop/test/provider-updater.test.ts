import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { LocalProviderKind } from "@fellow/desktop-contract";
import { ProcessTreeTracker } from "../src/main/process/windows-job.js";
import type { LocalProviderDriver, ProviderProbeResult } from "../src/main/providers/drivers/driver-types.js";
import { ProviderRegistry } from "../src/main/providers/provider-registry.js";
import { ProviderStore, type SecretCodec } from "../src/main/providers/provider-store.js";
import { DesktopUpdaterCoordinator } from "../src/main/updater/desktop-updater.js";
import {
  ProviderUpdaterService,
  detectProviderInstallMethod,
} from "../src/main/updater/provider-updater.js";

const noopCodec: SecretCodec = {
  isEncryptionAvailable: false,
  encrypt: (plain) => Buffer.from(plain, "utf8").toString("base64"),
  decrypt: (encoded) => Buffer.from(encoded, "base64").toString("utf8"),
};

function createStubDriver(
  kind: LocalProviderKind,
  opts: {
    version: string;
    onPrepare?: () => void;
    runTurn?: LocalProviderDriver["runTurn"];
  },
): LocalProviderDriver {
  return {
    kind,
    minVersion: kind === "antigravity" ? "1.5.1" : null,
    defaultModels: [],
    async probe(): Promise<ProviderProbeResult> {
      return {
        status: "ready",
        version: opts.version,
        minVersion: kind === "antigravity" ? "1.5.1" : null,
        authLabel: "test",
        statusMessage: null,
        cliLoginHint: null,
        models: [],
      };
    },
    async startLogin() {
      return {
        submitInput: async () => {
          throw new Error("not implemented");
        },
        cancel: async () => undefined,
      };
    },
    async runTurn(ctx) {
      if (opts.runTurn) {
        await opts.runTurn(ctx);
      }
    },
    async prepareForUpdate() {
      opts.onPrepare?.();
    },
    async dispose() {
      return undefined;
    },
  };
}

test("detectProviderInstallMethod: OS 및 경로별 설치 방식 판별", () => {
  const winNativeClaude = detectProviderInstallMethod(
    "claude",
    "C:\\Users\\dev\\.local\\bin\\claude.exe",
    "win32",
  );
  assert.equal(winNativeClaude.installMethod, "native");
  assert.equal(winNativeClaude.displayCommand, "claude update");

  const winNpmCodex = detectProviderInstallMethod(
    "codex",
    "C:\\Users\\dev\\AppData\\Roaming\\npm\\codex.cmd",
    "win32",
  );
  assert.equal(winNpmCodex.installMethod, "npm");
  assert.equal(winNpmCodex.displayCommand, "npm install -g @openai/codex@latest");

  const pnpmCodex = detectProviderInstallMethod(
    "codex",
    "/Users/dev/Library/pnpm/codex",
    "darwin",
  );
  assert.equal(pnpmCodex.installMethod, "pnpm");
  assert.equal(pnpmCodex.displayCommand, "pnpm add -g @openai/codex@latest");

  const bunClaude = detectProviderInstallMethod(
    "claude",
    "/home/dev/.bun/bin/claude",
    "linux",
  );
  assert.equal(bunClaude.installMethod, "bun");
  assert.equal(bunClaude.displayCommand, "bun add -g @anthropic-ai/claude-code@latest");

  const brewClaude = detectProviderInstallMethod(
    "claude",
    "/opt/homebrew/Cellar/claude-code/2.0.0/bin/claude",
    "darwin",
  );
  assert.equal(brewClaude.installMethod, "brew");
  assert.equal(brewClaude.displayCommand, "brew upgrade claude-code");

  const agyNative = detectProviderInstallMethod(
    "antigravity",
    "C:\\Users\\dev\\AppData\\Local\\agy\\bin\\agy.EXE",
    "win32",
  );
  assert.equal(agyNative.installMethod, "native");
  assert.equal(agyNative.displayCommand, "agy update");
});

test("ProviderUpdaterService: npm 버전 비교 · prepareForUpdate 선행 · AGY_CLI_DISABLE_AUTO_UPDATE 제거", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fellow-provider-updater-"));
  const tracker = new ProcessTreeTracker();
  const callOrder: string[] = [];
  let sawAgyAutoUpdateEnv: string | undefined = "sentinel";

  try {
    const store = new ProviderStore(tmpDir, noopCodec);
    await store.load();
    const registry = new ProviderRegistry({
      store,
      tracker,
      userDataDir: tmpDir,
      drivers: {
        claude: createStubDriver("claude", {
          version: "2.1.0",
          onPrepare: () => callOrder.push("prepare:claude"),
        }),
        codex: createStubDriver("codex", {
          version: "0.179.0",
          onPrepare: () => callOrder.push("prepare:codex"),
        }),
        antigravity: createStubDriver("antigravity", {
          version: "1.6.1",
          onPrepare: () => callOrder.push("prepare:antigravity"),
        }),
      },
    });
    await registry.refresh({ force: true });

    const updater = new ProviderUpdaterService({
      registry,
      tracker,
      onStateChange: () => undefined,
      platform: "win32",
      baseEnv: {
        ...process.env,
        AGY_CLI_DISABLE_AUTO_UPDATE: "true",
      },
      fetchFn: (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("@anthropic-ai/claude-code")) {
          return new Response(JSON.stringify({ version: "2.2.0" }), { status: 200 });
        }
        if (url.includes("@openai/codex")) {
          return new Response(JSON.stringify({ version: "0.179.0" }), { status: 200 });
        }
        return new Response("not found", { status: 404 });
      }) as unknown as typeof fetch,
      resolveExec: (bin) => {
        if (bin === "claude") return "C:\\Users\\dev\\.local\\bin\\claude.exe";
        if (bin === "codex") return "C:\\Users\\dev\\AppData\\Roaming\\npm\\codex.cmd";
        if (bin === "agy") return "C:\\Users\\dev\\AppData\\Local\\agy\\bin\\agy.EXE";
        return null;
      },
      runCommand: async ({ command, args, env }) => {
        callOrder.push(`run:${path.win32.basename(command)}:${args.join(" ")}`);
        if (command.toLowerCase().includes("agy")) {
          sawAgyAutoUpdateEnv = env.AGY_CLI_DISABLE_AUTO_UPDATE;
        }
        return { exitCode: 0, stdout: "updated ok", stderr: "" };
      },
    });

    const checked = await updater.checkAll({ force: false });
    assert.equal(checked.claude.status, "update_available");
    assert.equal(checked.claude.latestVersion, "2.2.0");
    assert.equal(checked.codex.status, "up_to_date");
    assert.equal(checked.antigravity.status, "self_managed");

    const updatedClaude = await updater.updateProvider("claude");
    assert.equal(updatedClaude.status, "updated");
    assert.deepEqual(callOrder.slice(0, 2), [
      "prepare:claude",
      "run:claude.exe:update",
    ]);

    const updatedAgy = await updater.updateProvider("antigravity");
    assert.equal(updatedAgy.status, "updated");
    assert.equal(sawAgyAutoUpdateEnv, undefined);
  } finally {
    await tracker.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ProviderUpdaterService: 활성 턴 실행 중이면 업데이트를 차단", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fellow-provider-busy-"));
  const tracker = new ProcessTreeTracker();
  let releaseTurn: (() => void) | null = null;
  let prepareCalled = false;

  try {
    const store = new ProviderStore(tmpDir, noopCodec);
    await store.load();
    const registry = new ProviderRegistry({
      store,
      tracker,
      userDataDir: tmpDir,
      drivers: {
        codex: createStubDriver("codex", {
          version: "0.170.0",
          onPrepare: () => {
            prepareCalled = true;
          },
          runTurn: () =>
            new Promise<void>((resolve) => {
              releaseTurn = resolve;
            }),
        }),
      },
    });

    await registry.runTurn({
      runId: "busy-run-1",
      instanceId: "codex",
      modelId: "gpt-5.3-codex",
      prompt: "hello",
      history: [],
    });

    const updater = new ProviderUpdaterService({
      registry,
      tracker,
      onStateChange: () => undefined,
      resolveExec: () => "C:\\npm\\codex.cmd",
      runCommand: async () => ({ exitCode: 0, stdout: "ok", stderr: "" }),
    });

    const blocked = await updater.updateProvider("codex");
    assert.equal(blocked.status, "error");
    assert.equal(prepareCalled, false);
    assert.match(blocked.errorMessage ?? "", /실행 중인 대화/);
  } finally {
    releaseTurn?.();
    await tracker.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("DesktopUpdaterCoordinator: updateAll 실행 시 앱 다운로드와 스냅샷 일관성 유지", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fellow-updater-coord-"));
  const tracker = new ProcessTreeTracker();
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  let downloadCalled = 0;

  try {
    const store = new ProviderStore(tmpDir, noopCodec);
    await store.load();
    const registry = new ProviderRegistry({
      store,
      tracker,
      userDataDir: tmpDir,
      drivers: {
        claude: createStubDriver("claude", { version: "2.1.0" }),
        codex: createStubDriver("codex", { version: "0.179.0" }),
        antigravity: createStubDriver("antigravity", { version: "1.6.1" }),
      },
    });

    const coordinator = new DesktopUpdaterCoordinator({
      userDataDir: tmpDir,
      currentVersion: "0.3.0-rc.1",
      isPackaged: true,
      providerRegistry: registry,
      processTracker: tracker,
      onStateChanged: () => undefined,
      fetchFn: (async () =>
        new Response(JSON.stringify({ version: "0.179.0" }), { status: 200 })) as unknown as typeof fetch,
      appAdapter: {
        autoDownload: false,
        allowPrerelease: true,
        autoInstallOnAppQuit: true,
        on(event, fn) {
          const arr = listeners.get(event) ?? [];
          arr.push(fn as (...args: unknown[]) => void);
          listeners.set(event, arr);
        },
        async checkForUpdates() {
          for (const fn of listeners.get("update-available") ?? []) {
            fn({ version: "0.4.0" });
          }
        },
        async downloadUpdate() {
          downloadCalled += 1;
          for (const fn of listeners.get("update-downloaded") ?? []) {
            fn({ version: "0.4.0" });
          }
        },
        quitAndInstall() {
          return undefined;
        },
      },
    });

    await coordinator.checkApp();
    assert.equal(coordinator.getSnapshot().app.status, "available");

    const finalSnap = await coordinator.updateAll();
    assert.equal(downloadCalled, 1);
    assert.equal(finalSnap.app.status, "downloaded");
    assert.equal(finalSnap.updatingAll, false);
    coordinator.dispose();
  } finally {
    await tracker.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
