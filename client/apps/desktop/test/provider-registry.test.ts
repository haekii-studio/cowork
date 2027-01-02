import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { LocalProviderKind } from "@fellow/desktop-contract";
import { ProcessTreeTracker } from "../src/main/process/windows-job.js";
import type {
  ActiveLoginHandle,
  LocalProviderDriver,
  ProviderProbeResult,
} from "../src/main/providers/drivers/driver-types.js";
import { ProviderRegistry } from "../src/main/providers/provider-registry.js";
import { ProviderStore, type SecretCodec } from "../src/main/providers/provider-store.js";

const mockCodec: SecretCodec = {
  isEncryptionAvailable: true,
  encrypt: (plain) => Buffer.from(plain, "utf8").toString("base64"),
  decrypt: (encoded) => Buffer.from(encoded, "base64").toString("utf8"),
};

function makeStubDriver(
  kind: LocalProviderKind,
  probeFn: () => Promise<ProviderProbeResult>,
): LocalProviderDriver {
  return {
    kind,
    minVersion: null,
    defaultModels: [],
    probe: () => probeFn(),
    startLogin: async (): Promise<ActiveLoginHandle> => ({
      submitInput: async () => ({
        instanceId: kind,
        flowId: null,
        phase: "idle",
        authorizationUrl: null,
        userCode: null,
        promptLabel: null,
        message: null,
      }),
      cancel: async () => undefined,
    }),
    runTurn: async () => undefined,
    dispose: async () => undefined,
  };
}

test("ProviderRegistry suppresses statusChanged broadcasts when only checkedAt changes", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fellow-registry-test-"));
  try {
    const store = new ProviderStore(dir, mockCodec);
    await store.load();
    const tracker = new ProcessTreeTracker();

    let statusValue: "ready" | "unauthenticated" = "ready";
    let pushCount = 0;

    const makeProbe = () => async (): Promise<ProviderProbeResult> => ({
      status: statusValue,
      version: "1.0.0",
      minVersion: null,
      authLabel: statusValue === "ready" ? "인증됨" : null,
      statusMessage: null,
      cliLoginHint: null,
      models: [],
    });

    const registry = new ProviderRegistry({
      store,
      tracker,
      userDataDir: dir,
      drivers: {
        claude: makeStubDriver("claude", makeProbe()),
        codex: makeStubDriver("codex", makeProbe()),
        antigravity: makeStubDriver("antigravity", makeProbe()),
      },
      onStatusChanged: () => {
        pushCount += 1;
      },
    });

    await registry.refresh({ force: false });
    assert.equal(pushCount, 1);

    // checkedAt만 바뀌는 재조회는 브로드캐스트하지 않아야 합니다.
    await registry.refresh({ force: false });
    assert.equal(pushCount, 1);

    // 실제 상태가 바뀌면 브로드캐스트합니다.
    statusValue = "unauthenticated";
    await registry.refresh({ force: false });
    assert.equal(pushCount, 2);

    await registry.dispose();
    await tracker.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
