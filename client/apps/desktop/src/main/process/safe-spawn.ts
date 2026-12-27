import { spawn, type ChildProcess, type StdioOptions } from "node:child_process";
import { buildSanitizedChildEnv } from "./env-sanitizer.js";
import { withSerializedSpawn } from "./spawn-serializer.js";
import type { ProcessTreeTracker } from "./windows-job.js";

export interface SafeSpawnOptions {
  command: string;
  args: ReadonlyArray<string>;
  cwd?: string;
  env?: Readonly<Record<string, string | undefined>>;
  extraStripEnvKeys?: ReadonlyArray<string>;
  envOverrides?: Readonly<Record<string, string | undefined>>;
  stdio?: StdioOptions;
  tracker?: ProcessTreeTracker;
  windowsVerbatimArguments?: boolean;
}

export interface SafeSpawnHandle {
  child: ChildProcess;
  releaseTracking: () => void;
}

/**
 * Windows 파이프 핸들 오상속 방지 직렬화, 환경 정제, 창 숨김, Job Object 추적을 모두 적용해
 * 자식 프로세스를 안전하게 실행합니다.
 */
export async function safeSpawn(options: SafeSpawnOptions): Promise<SafeSpawnHandle> {
  const sanitizedEnv = buildSanitizedChildEnv(options.env ?? process.env, {
    extraStripKeys: options.extraStripEnvKeys,
    overrides: options.envOverrides,
  });

  return withSerializedSpawn(() => {
    const child = spawn(options.command, [...options.args], {
      cwd: options.cwd,
      env: sanitizedEnv,
      stdio: options.stdio ?? ["pipe", "pipe", "pipe"],
      windowsHide: true,
      windowsVerbatimArguments: options.windowsVerbatimArguments,
      detached: process.platform !== "win32",
    });

    const releaseTracking = options.tracker?.track(child.pid) ?? (() => undefined);
    child.once("close", () => {
      releaseTracking();
    });

    return { child, releaseTracking };
  });
}

export interface SpawnAndCollectOptions extends SafeSpawnOptions {
  stdin?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  signal?: AbortSignal;
}

export interface SpawnAndCollectResult {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  cancelled: boolean;
}

/**
 * 단발 CLI 프로브(`--version`, `auth status`, `--help` 등)를 실행하고
 * 타임아웃·최대 바이트 제한·취소 신호·프로세스 트리 정리를 보장하며 출력을 수집합니다.
 */
export async function spawnAndCollect(
  options: SpawnAndCollectOptions,
): Promise<SpawnAndCollectResult> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxOutputBytes = options.maxOutputBytes ?? 512 * 1024;
  const { child } = await safeSpawn(options);

  let stdoutBytes = 0;
  let stderrBytes = 0;
  const stdoutChunks: Buffer[] = [];
  const stderrChunks: Buffer[] = [];
  let timedOut = false;
  let cancelled = false;

  const pushChunk = (target: Buffer[], chunk: Buffer, isStdout: boolean): void => {
    const used = isStdout ? stdoutBytes : stderrBytes;
    const remaining = maxOutputBytes - used;
    if (remaining <= 0) return;
    const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
    target.push(slice);
    if (isStdout) {
      stdoutBytes += slice.length;
    } else {
      stderrBytes += slice.length;
    }
  };

  child.stdout?.on("data", (chunk: Buffer) => pushChunk(stdoutChunks, chunk, true));
  child.stderr?.on("data", (chunk: Buffer) => pushChunk(stderrChunks, chunk, false));

  if (options.stdin !== undefined && child.stdin && !child.stdin.destroyed) {
    try {
      child.stdin.write(options.stdin);
      child.stdin.end();
    } catch {
      // 빠른 종료 시 EPIPE는 정상 무시합니다.
    }
  } else if (child.stdin && !child.stdin.destroyed) {
    child.stdin.end();
  }

  return new Promise<SpawnAndCollectResult>((resolve, reject) => {
    let settled = false;

    const killTree = () => {
      if (options.tracker && child.pid) {
        void options.tracker.terminate(child.pid);
      } else {
        try {
          child.kill();
        } catch {
          // 이미 종료된 프로세스는 무시합니다.
        }
      }
    };

    const timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      killTree();
    }, timeoutMs);

    const onAbort = () => {
      if (settled) return;
      cancelled = true;
      killTree();
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    const finish = (exitCode: number | null, signal: NodeJS.Signals | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      resolve({
        exitCode,
        signal,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
        timedOut,
        cancelled,
      });
    };

    child.once("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      reject(err);
    });

    child.once("close", (code, signal) => {
      finish(code, signal);
    });
  });
}
