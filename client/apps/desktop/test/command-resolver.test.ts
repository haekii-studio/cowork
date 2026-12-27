import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  resolveClaudeExecutablePath,
  resolveSpawnSpec,
} from "../src/main/process/command-resolver.js";

test("resolveSpawnSpec prefers .cmd over extensionless POSIX shim on win32", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cowork-win-shim-"));
  try {
    fs.writeFileSync(path.join(dir, "codex"), "#!/bin/sh\necho posix\n", "utf8");
    const cmdPath = path.join(dir, "codex.cmd");
    fs.writeFileSync(cmdPath, "@echo off\r\n", "utf8");

    const spec = resolveSpawnSpec("codex", ["--version"], { PATH: dir }, "win32");
    assert.ok(spec);
    assert.equal(spec.resolvedPath.toLowerCase(), cmdPath.toLowerCase());
    assert.ok(spec.args.includes("/c"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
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
