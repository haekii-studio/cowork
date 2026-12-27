import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  resolveClaudeExecutablePath,
  resolveSpawnSpec,
} from "../src/main/process/command-resolver.js";
import { spawnAndCollect } from "../src/main/process/safe-spawn.js";

test("resolveSpawnSpec prefers .cmd over extensionless POSIX shim on win32", () => {
  const dir = "C:\\Users\\demo\\AppData\\Roaming\\npm";
  const posixPath = `${dir}\\codex`;
  const cmdPath = `${dir}\\codex.cmd`;
  const files = new Set([posixPath, cmdPath]);

  const spec = resolveSpawnSpec("codex", ["--version"], { PATH: dir }, "win32", {
    exists: (p) => files.has(p),
  });
  assert.ok(spec);
  assert.equal(spec.resolvedPath.toLowerCase(), cmdPath.toLowerCase());
  assert.ok(spec.args.includes("/c"));
});

test("resolveClaudeExecutablePath resolves npm .cmd shim to native claude.exe", () => {
  const shim = "C:\\Users\\demo\\AppData\\Roaming\\npm\\claude.cmd";
  const expected =
    "C:\\Users\\demo\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe";

  const hit = resolveClaudeExecutablePath("claude", {}, "win32", {
    resolvePath: () => shim,
    exists: (p) => p === expected,
    readText: () => null,
  });
  assert.equal(hit, expected);
});

test("resolveClaudeExecutablePath falls back to cli.js when native exe is missing", () => {
  const shim = "C:\\npm\\claude.cmd";
  const cliJs = "C:\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js";

  const hit = resolveClaudeExecutablePath("claude", {}, "win32", {
    resolvePath: () => shim,
    exists: (p) => p === cliJs,
    readText: () => null,
  });
  assert.equal(hit, cliJs);
});

test("resolveClaudeExecutablePath follows pnpm launcher target", () => {
  const shim = "C:\\pnpm\\claude.cmd";
  const target =
    "C:\\pnpm\\..\\global\\v11\\abc123\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe";
  const normalizedTarget =
    "C:\\global\\v11\\abc123\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe";

  const hit = resolveClaudeExecutablePath("claude", {}, "win32", {
    resolvePath: () => shim,
    exists: (p) => p === normalizedTarget,
    readText: () =>
      `@ECHO off\r\n@"%~dp0\\..\\global\\v11\\abc123\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"  %*\r\n`,
  });
  assert.equal(hit, normalizedTarget);
  assert.ok(target.length > 0);
});

test("resolveSpawnSpec wraps spaced .cmd paths with windowsVerbatimArguments on win32", () => {
  const cmdPath = "C:\\Program Files\\nodejs\\npm.cmd";
  const spec = resolveSpawnSpec(
    cmdPath,
    ["install", "-g", "@openai/codex@latest"],
    { ComSpec: "C:\\Windows\\System32\\cmd.exe" },
    "win32",
    { exists: (p) => p === cmdPath },
  );
  assert.ok(spec);
  assert.equal(spec.windowsVerbatimArguments, true);
  assert.deepEqual(spec.args.slice(0, 3), ["/d", "/s", "/c"]);
  assert.equal(
    spec.args[3],
    '""C:\\Program Files\\nodejs\\npm.cmd" install -g @openai/codex@latest"',
  );
});

test(
  "resolveSpawnSpec + spawnAndCollect executes .cmd inside spaced folder on Windows",
  { skip: process.platform !== "win32" },
  async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cowork cmd space test "));
    const cmdPath = path.join(tmpDir, "echo args.cmd");
    fs.writeFileSync(cmdPath, "@echo off\r\necho %*\r\n", "utf8");
    try {
      const spec = resolveSpawnSpec(cmdPath, ["hello world", "@openai/codex@latest"]);
      assert.ok(spec);
      const res = await spawnAndCollect({
        command: spec.command,
        args: spec.args,
        windowsVerbatimArguments: spec.windowsVerbatimArguments,
        timeoutMs: 10_000,
      });
      assert.equal(res.exitCode, 0, res.stderr);
      assert.match(res.stdout, /"hello world"/);
      assert.match(res.stdout, /@openai\/codex@latest/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  },
);
