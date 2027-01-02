import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  ensureCodexShadowHome,
  isCodexPrivateEntry,
} from "../src/main/providers/drivers/codex-shadow-home.js";

test("isCodexPrivateEntry identifies auth and models cache files", () => {
  assert.equal(isCodexPrivateEntry("auth.json"), true);
  assert.equal(isCodexPrivateEntry("auth.lock"), true);
  assert.equal(isCodexPrivateEntry("models_cache.json"), true);
  assert.equal(isCodexPrivateEntry("models_cache.Fellow.json"), true);
  assert.equal(isCodexPrivateEntry("config.toml"), false);
  assert.equal(isCodexPrivateEntry("sessions"), false);
});

test("ensureCodexShadowHome isolates private auth/cache files and links shared entries", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fellow-codex-shadow-"));
  try {
    const shared = path.join(root, "shared");
    const shadow = path.join(root, "shadow");
    fs.mkdirSync(path.join(shared, "sessions"), { recursive: true });
    fs.writeFileSync(path.join(shared, "auth.json"), '{"token":"shared"}', "utf8");
    fs.writeFileSync(path.join(shared, "models_cache.origin.json"), "{}", "utf8");
    fs.writeFileSync(path.join(shared, "config.toml"), "model = 'gpt-5'\n", "utf8");

    const layout = ensureCodexShadowHome({ homePath: shared, shadowHomePath: shadow });
    assert.equal(layout.mode, "shadow");
    assert.equal(fs.existsSync(path.join(shadow, "auth.json")), false);
    assert.equal(fs.existsSync(path.join(shadow, "models_cache.origin.json")), false);
    assert.equal(fs.existsSync(path.join(shadow, "config.toml")), true);
    assert.equal(fs.existsSync(path.join(shadow, "sessions")), true);

    assert.throws(() => {
      ensureCodexShadowHome({ homePath: shared, shadowHomePath: shared });
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
