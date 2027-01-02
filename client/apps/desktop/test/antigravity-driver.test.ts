import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  migrateLegacyAppDataIfNeeded,
  parseAntigravitySessionMetadata,
  resolveAntigravityProfileDirs,
  type AntigravitySessionNewResponse,
} from "../src/main/providers/drivers/antigravity-driver.js";

test("resolveAntigravityProfileDirs keeps appDataDirName relative under geminiDir", () => {
  const userDataDir = path.join(os.tmpdir(), "fellow-agy-userdata");
  const dirs = resolveAntigravityProfileDirs(userDataDir, {
    instanceId: "antigravity",
    homePath: "",
  });

  assert.equal(path.isAbsolute(dirs.appDataDirName), false);
  assert.equal(dirs.appDataDirName, "app-data");
  assert.equal(dirs.appDataDirPath, path.join(dirs.geminiDir, dirs.appDataDirName));
  assert.equal(dirs.legacyAppDataDirPath, path.join(dirs.profileRoot, dirs.appDataDirName));
});

test("migrateLegacyAppDataIfNeeded copies legacy token without overwriting existing target", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fellow-agy-migrate-"));
  try {
    const dirs = resolveAntigravityProfileDirs(root, {
      instanceId: "antigravity",
      homePath: "",
    });
    fs.mkdirSync(path.join(dirs.legacyAppDataDirPath, "cache"), { recursive: true });
    fs.writeFileSync(
      path.join(dirs.legacyAppDataDirPath, "antigravity-oauth-token"),
      "legacy-token",
      "utf8",
    );
    fs.writeFileSync(
      path.join(dirs.legacyAppDataDirPath, "cache", "acp-auth-state.json"),
      '{"signedIn":true}',
      "utf8",
    );

    const migrated = migrateLegacyAppDataIfNeeded(dirs);
    assert.equal(migrated, true);
    assert.equal(
      fs.readFileSync(path.join(dirs.appDataDirPath, "antigravity-oauth-token"), "utf8"),
      "legacy-token",
    );

    // 대상 토큰이 이미 있으면 덮어쓰지 않아야 합니다.
    fs.writeFileSync(
      path.join(dirs.appDataDirPath, "antigravity-oauth-token"),
      "current-token",
      "utf8",
    );
    fs.writeFileSync(
      path.join(dirs.legacyAppDataDirPath, "antigravity-oauth-token"),
      "newer-legacy-should-not-overwrite",
      "utf8",
    );

    const migratedAgain = migrateLegacyAppDataIfNeeded(dirs);
    assert.equal(migratedAgain, false);
    assert.equal(
      fs.readFileSync(path.join(dirs.appDataDirPath, "antigravity-oauth-token"), "utf8"),
      "current-token",
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("parseAntigravitySessionMetadata parses agy 1.6.1 configOptions, availableModels, and tier", () => {
  const payload: AntigravitySessionNewResponse = {
    sessionId: "sess-1",
    models: {
      currentModelId: "gemini-4-neon-high",
      availableModels: [
        { modelId: "gemini-4-neon-high", name: "Gemini Neon (High)" },
        { modelId: "gemini-4-neon-xhigh", name: "Gemini Neon (XHigh)" },
        { modelId: "gemini-4-neon-medium", name: "Gemini Neon (Medium)" },
        { modelId: "gemini-4-neon-low", name: "Gemini Neon (Low)" },
        { modelId: "gemini-4-carbon-medium", name: "Gemini Carbon (Medium)" },
        { modelId: "gemini-4-carbon-high", name: "Gemini Carbon (High)" },
        { modelId: "gemini-4-carbon-low", name: "Gemini Carbon (Low)" },
        { modelId: "gemini-helium-high", name: "Gemini Helium (High)" },
        { modelId: "gemini-helium-xhigh", name: "Gemini Helium (XHigh)" },
        { modelId: "gemini-helium-medium", name: "Gemini Helium (Medium)" },
        { modelId: "gemini-helium-low", name: "Gemini Helium (Low)" },
        { modelId: "gemini-4-hydrogen-high", name: "Gemini Hydrogen (High)" },
        { modelId: "gemini-4-hydrogen-xhigh", name: "Gemini Hydrogen (XHigh)" },
        { modelId: "gemini-4-hydrogen-medium", name: "Gemini Hydrogen (Medium)" },
        { modelId: "gemini-4-hydrogen-low", name: "Gemini Hydrogen (Low)" },
        { modelId: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
        { modelId: "gemini-pro-orchestrator", name: "Orchestrator (Carbon)" },
        { modelId: "claude-opus-5-5-low", name: "Claude Opus 5.5 (Low)" },
        { modelId: "claude-opus-5-5-medium", name: "Claude Opus 5.5 (Medium)" },
        { modelId: "claude-opus-5-5-high", name: "Claude Opus 5.5 (High)" },
        { modelId: "claude-sonnet-5-5-low", name: "Claude Sonnet 5.5 (Low)" },
        { modelId: "claude-sonnet-5-5-medium", name: "Claude Sonnet 5.5 (Medium)" },
        { modelId: "claude-sonnet-5-5-high", name: "Claude Sonnet 5.5 (High)" },
      ],
    },
    configOptions: [
      {
        id: "model",
        category: "model",
        currentValue: "gemini-4-neon",
        options: [
          { value: "gemini-4-neon", name: "Gemini Neon" },
          { value: "gemini-4-carbon", name: "Gemini Carbon" },
          { value: "gemini-helium", name: "Gemini Helium" },
          { value: "gemini-4-hydrogen", name: "Gemini Hydrogen" },
          { value: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
          { value: "gemini-pro-orchestrator", name: "Orchestrator (Carbon)" },
          { value: "claude-opus-5-5", name: "Claude Opus 5.5" },
          { value: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" },
        ],
      },
      {
        id: "thought_level",
        category: "thought_level",
        currentValue: "high",
        options: [
          { value: "low", name: "Low" },
          { value: "medium", name: "Medium" },
          { value: "high", name: "High" },
          { value: "xhigh", name: "Extra" },
        ],
      },
    ],
    _meta: {
      antigravity: {
        tier: { name: "Google AI Ultra", id: "g1-ultra-lite-tier" },
      },
    },
  };

  const parsed = parseAntigravitySessionMetadata(payload);
  assert.equal(parsed.models.length, 8);
  assert.equal(parsed.thoughtConfigId, "thought_level");
  assert.equal(parsed.tierLabel, "Google AI Ultra");

  const neon = parsed.models.find((m) => m.id === "gemini-4-neon");
  assert.ok(neon);
  assert.equal(neon.isDefault, true);
  assert.deepEqual(neon.thinkingLevels, ["low", "medium", "high", "xhigh"]);
  assert.equal(neon.defaultThinking, "high");

  const carbon = parsed.models.find((m) => m.id === "gemini-4-carbon");
  assert.ok(carbon);
  assert.deepEqual(carbon.thinkingLevels, ["low", "medium", "high"]);

  const opus = parsed.models.find((m) => m.id === "claude-opus-5-5");
  assert.ok(opus);
  assert.deepEqual(opus.thinkingLevels, ["low", "medium", "high"]);

  const orch = parsed.models.find((m) => m.id === "gemini-pro-orchestrator-neon");
  assert.ok(orch);
  assert.deepEqual(orch.thinkingLevels, []);
  assert.equal(orch.defaultThinking, null);
});

test("parseAntigravitySessionMetadata falls back to availableModels when configOptions are absent", () => {
  const parsed = parseAntigravitySessionMetadata({
    sessionId: "sess-legacy",
    models: {
      currentModelId: "model-b",
      availableModels: [
        { modelId: "model-a", name: "Model A" },
        { modelId: "model-b", name: "Model B" },
      ],
    },
  });

  assert.equal(parsed.models.length, 2);
  assert.equal(parsed.thoughtConfigId, "thought_level");
  assert.equal(parsed.tierLabel, null);
  assert.equal(parsed.models[0]?.isDefault, false);
  assert.equal(parsed.models[1]?.isDefault, true);
  assert.deepEqual(parsed.models[0]?.thinkingLevels, ["low", "medium", "high", "xhigh"]);
});
