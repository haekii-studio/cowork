import os from "node:os";
import { resolveSpawnSpec } from "../../process/command-resolver.js";
import { buildSanitizedChildEnv, tokenizeCliArgs } from "../../process/env-sanitizer.js";
import { safeSpawn } from "../../process/safe-spawn.js";
import type { ProcessTreeTracker } from "../../process/windows-job.js";
import type { StoredProviderInstance } from "../provider-store.js";
import { ensureCodexShadowHome } from "./codex-shadow-home.js";
import { JsonRpcStdioClient } from "./json-rpc-stdio.js";

const CODEX_ORIGINATOR = "Cowork Desktop";
const IDLE_TTL_MS = 30_000;

export interface CodexClientEntry {
  readonly key: string;
  readonly client: JsonRpcStdioClient;
  activeRefs: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
}

export function buildCodexEnv(
  instance: StoredProviderInstance,
  effectiveHomePath: string,
  hasExplicitHome: boolean,
): Record<string, string> {
  const overrides: Record<string, string | undefined> = {
    ...instance.env,
    // Codex 모델 캐시가 다른 클라이언트에 의해 덮어써지지 않도록 originator를 고정합니다.
    CODEX_INTERNAL_ORIGINATOR_OVERRIDE: CODEX_ORIGINATOR,
  };
  if (hasExplicitHome) {
    overrides.CODEX_HOME = effectiveHomePath;
  }
  return buildSanitizedChildEnv(process.env, { overrides });
}

export async function spawnCodexAppServerClient(options: {
  instance: StoredProviderInstance;
  tracker: ProcessTreeTracker;
  cwd?: string;
}): Promise<{ client: JsonRpcStdioClient; resolvedPath: string; effectiveHomePath: string }> {
  const layout = ensureCodexShadowHome({
    homePath: options.instance.homePath,
    shadowHomePath: options.instance.shadowHomePath,
  });
  const hasExplicitHome =
    options.instance.homePath.trim().length > 0 ||
    options.instance.shadowHomePath.trim().length > 0;
  const env = buildCodexEnv(options.instance, layout.effectiveHomePath, hasExplicitHome);
  const binaryInput = options.instance.binaryPath.trim() || "codex";
  const launchArgs = tokenizeCliArgs(options.instance.launchArgs);
  const appServerArgs = ["app-server", "-c", "thread_unload_delay_secs=0", ...launchArgs];
  const spec = resolveSpawnSpec(binaryInput, appServerArgs, env);

  if (!spec) {
    throw new Error("Codex CLI를 찾을 수 없습니다.");
  }

  const { child } = await safeSpawn({
    command: spec.command,
    args: spec.args,
    windowsVerbatimArguments: spec.windowsVerbatimArguments,
    cwd: options.cwd || os.homedir(),
    env,
    tracker: options.tracker,
  });

  const client = new JsonRpcStdioClient(child, options.tracker);
  try {
    await client.request(
      "initialize",
      {
        clientInfo: {
          name: "cowork_desktop",
          title: CODEX_ORIGINATOR,
          version: "0.3.0",
        },
        capabilities: {
          experimentalApi: true,
        },
      },
      20_000,
    );
    client.notify("initialized");
  } catch (err) {
    await client.close();
    throw err;
  }

  return {
    client,
    resolvedPath: spec.resolvedPath,
    effectiveHomePath: layout.effectiveHomePath,
  };
}

/**
 * Codex `app-server` 유휴 헬퍼 풀.
 * 동일 런치 설정당 1개 프로세스를 재사용하되, 활성 사용이 0건인 상태가 30초 지속되면
 * 자동으로 종료해 CLI 업데이트 시 파일 잠금 충돌을 방지합니다.
 */
export class CodexAppServerPool {
  private readonly entries = new Map<string, CodexClientEntry>();
  private readonly tracker: ProcessTreeTracker;

  constructor(tracker: ProcessTreeTracker) {
    this.tracker = tracker;
  }

  async withClient<T>(
    instance: StoredProviderInstance,
    fn: (client: JsonRpcStdioClient) => Promise<T>,
  ): Promise<T> {
    const key = [
      instance.binaryPath.trim() || "codex",
      instance.homePath.trim(),
      instance.shadowHomePath.trim(),
      instance.launchArgs.trim(),
      JSON.stringify(instance.env),
    ].join("\0");

    let entry = this.entries.get(key);
    if (!entry || !entry.client.isAlive) {
      if (entry) {
        this.clearIdleTimer(entry);
        await entry.client.close();
      }
      const spawned = await spawnCodexAppServerClient({
        instance,
        tracker: this.tracker,
      });
      entry = {
        key,
        client: spawned.client,
        activeRefs: 0,
        idleTimer: null,
      };
      this.entries.set(key, entry);
    }

    this.clearIdleTimer(entry);
    entry.activeRefs += 1;
    try {
      return await fn(entry.client);
    } finally {
      entry.activeRefs = Math.max(0, entry.activeRefs - 1);
      if (entry.activeRefs === 0) {
        this.scheduleIdleClose(entry);
      }
    }
  }

  async evict(instanceId?: string): Promise<void> {
    const targets = [...this.entries.values()];
    if (!instanceId) {
      this.entries.clear();
    }
    await Promise.all(
      targets.map(async (entry) => {
        this.clearIdleTimer(entry);
        if (!instanceId) {
          await entry.client.close();
        }
      }),
    );
  }

  async dispose(): Promise<void> {
    await this.evict();
  }

  private clearIdleTimer(entry: CodexClientEntry): void {
    if (entry.idleTimer) {
      clearTimeout(entry.idleTimer);
      entry.idleTimer = null;
    }
  }

  private scheduleIdleClose(entry: CodexClientEntry): void {
    this.clearIdleTimer(entry);
    entry.idleTimer = setTimeout(() => {
      if (entry.activeRefs > 0) return;
      this.entries.delete(entry.key);
      void entry.client.close();
    }, IDLE_TTL_MS);
  }
}
