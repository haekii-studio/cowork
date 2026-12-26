import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSanitizedChildEnv,
  normalizeWindowsEnv,
  tokenizeCliArgs,
} from "../src/main/process/env-sanitizer.js";

test("normalizeWindowsEnv deduplicates case-insensitive keys on win32", () => {
  const normalized = normalizeWindowsEnv(
    {
      PATH: "C:\\first",
      Path: "C:\\second",
      FOO: "bar",
    },
    "win32",
  );
  assert.equal(normalized.Path, "C:\\second");
  assert.equal("PATH" in normalized, false);
  assert.equal(normalized.FOO, "bar");
});

test("buildSanitizedChildEnv strips ELECTRON_RUN_AS_NODE and CHROME_CRASHPAD_PIPE_NAME case-insensitively", () => {
  const env = buildSanitizedChildEnv(
    {
      electron_run_as_node: "1",
      CHROME_CRASHPAD_PIPE_NAME: "\\\\.\\pipe\\crashpad",
      CLAUDECODE: "1",
      KEEP_ME: "yes",
    },
    {
      extraStripKeys: ["CLAUDECODE"],
      overrides: { CUSTOM_KEY: "val" },
      platform: "win32",
    },
  );
  assert.equal("electron_run_as_node" in env, false);
  assert.equal("CHROME_CRASHPAD_PIPE_NAME" in env, false);
  assert.equal("CLAUDECODE" in env, false);
  assert.equal(env.KEEP_ME, "yes");
  assert.equal(env.CUSTOM_KEY, "val");
});

test("tokenizeCliArgs handles single/double quotes and escaped spaces", () => {
  assert.deepEqual(tokenizeCliArgs('--model "gpt-5 codex" -c \'a=b c\' foo\\ bar'), [
    "--model",
    "gpt-5 codex",
    "-c",
    "a=b c",
    "foo bar",
  ]);
  assert.deepEqual(tokenizeCliArgs(""), []);
});
