import type {
  LocalProviderKind,
  ProviderInstallMethod,
  ProviderUpdateItem,
} from "@fellow/desktop-contract";
import { resolveExecutablePath, resolveSpawnSpec } from "../process/command-resolver.js";
import { buildSanitizedChildEnv } from "../process/env-sanitizer.js";
import { spawnAndCollect, type SpawnAndCollectResult } from "../process/safe-spawn.js";
import type { ProcessTreeTracker } from "../process/windows-job.js";
import { compareSemver } from "../providers/drivers/driver-types.js";
import { DEFAULT_PROVIDER_LABELS } from "../providers/provider-store.js";
import type { ProviderRegistry } from "../providers/provider-registry.js";

const PROVIDER_KINDS: readonly LocalProviderKind[] = ["claude", "codex", "antigravity"];
const NPM_REGISTRY_URLS: Partial<Record<LocalProviderKind, string>> = {
  claude: "https://registry.npmjs.org/@anthropic-ai/claude-code/latest",
  codex: "https://registry.npmjs.org/@openai/codex/latest",
};
const NPM_PACKAGE_NAMES: Partial<Record<LocalProviderKind, string>> = {
  claude: "@anthropic-ai/claude-code@latest",
  codex: "@openai/codex@latest",
};
const REGISTRY_TIMEOUT_MS = 6_000;
const UPDATE_TIMEOUT_MS = 180_000;
const OUTPUT_TAIL_LIMIT = 4_000;

export interface ResolvedProviderUpdateCommand {
  installMethod: ProviderInstallMethod;
  command: string;
  args: string[];
  displayCommand: string;
}

/**
 * 실행 파일 경로와 OS 규칙을 바탕으로 로컬 CLI 설치 방식과 업데이트 명령을 판별합니다.
 */
export function detectProviderInstallMethod(
  kind: LocalProviderKind,
  resolvedPath: string | null,
  _platform: NodeJS.Platform = process.platform,
): ResolvedProviderUpdateCommand {
  const normalized = (resolvedPath ?? "").toLowerCase().replace(/\\/g, "/");

  if (kind === "antigravity") {
    return {
      installMethod: "native",
      command: resolvedPath || "agy",
      args: ["update"],
      displayCommand: "agy update",
    };
  }

  const pkg = NPM_PACKAGE_NAMES[kind]!;
  if (normalized.includes("/pnpm/") || normalized.includes(".pnpm")) {
    return {
      installMethod: "pnpm",
      command: "pnpm",
      args: ["add", "-g", pkg],
      displayCommand: `pnpm add -g ${pkg}`,
    };
  }
  if (normalized.includes("/.bun/") || normalized.includes("/bun/bin/")) {
    return {
      installMethod: "bun",
      command: "bun",
      args: ["add", "-g", pkg],
      displayCommand: `bun add -g ${pkg}`,
    };
  }
  if (normalized.includes("/homebrew/") || normalized.includes("/cellar/")) {
    const formula = kind === "claude" ? "claude-code" : "codex";
    return {
      installMethod: "brew",
      command: "brew",
      args: ["upgrade", formula],
      displayCommand: `brew upgrade ${formula}`,
    };
  }

  if (kind === "claude") {
    if (normalized.includes("node_modules") || normalized.includes("/appdata/roaming/npm/")) {
      return {
        installMethod: "npm",
        command: "npm",
        args: ["install", "-g", pkg],
        displayCommand: `npm install -g ${pkg}`,
      };
    }
    return {
      installMethod: "native",
      command: resolvedPath || "claude",
      args: ["update"],
      displayCommand: "claude update",
    };
  }

  // Codex CLI는 기본적으로 npm 글로벌 설치로 관리합니다.
  return {
    installMethod: "npm",
    command: "npm",
    args: ["install", "-g", pkg],
    displayCommand: `npm install -g ${pkg}`,
  };
}

function createInitialItem(kind: LocalProviderKind): ProviderUpdateItem {
  return {
    kind,
    label: DEFAULT_PROVIDER_LABELS[kind],
    installed: false,
    currentVersion: null,
    latestVersion: null,
    minVersion: kind === "antigravity" ? "1.5.1" : null,
    status: "idle",
    installMethod: "unknown",
    updateCommand: null,
    canAutoUpdate: false,
    lastOutput: null,
    errorMessage: null,
    checkedAt: null,
  };
}

function tailOutput(stdout: string, stderr: string): string | null {
  const combined = [stdout.trim(), stderr.trim()].filter(Boolean).join("\n");
  if (!combined) return null;
  return combined.length > OUTPUT_TAIL_LIMIT
    ? combined.slice(combined.length - OUTPUT_TAIL_LIMIT)
    : combined;
}

export interface ProviderUpdaterServiceOptions {
  registry: ProviderRegistry;
  tracker: ProcessTreeTracker;
  onStateChange: (providers: Record<LocalProviderKind, ProviderUpdateItem>) => void;
  fetchFn?: typeof fetch;
  platform?: NodeJS.Platform;
  baseEnv?: NodeJS.ProcessEnv;
  resolveExec?: (binaryPath: string, env: Record<string, string>) => string | null;
  runCommand?: (params: {
    command: string;
    args: string[];
    env: Record<string, string>;
    timeoutMs: number;
  }) => Promise<SpawnAndCollectResult>;
}

/**
 * 로컬 CLI 프로바이더 3종(Claude · Codex · Antigravity)의 버전 확인 및 안전 업데이트 서비스.
 */
export class ProviderUpdaterService {
  private readonly registry: ProviderRegistry;
  private readonly tracker: ProcessTreeTracker;
  private readonly onStateChange: (providers: Record<LocalProviderKind, ProviderUpdateItem>) => void;
  private readonly fetchFn: typeof fetch;
  private readonly platform: NodeJS.Platform;
  private readonly baseEnv: NodeJS.ProcessEnv;
  private readonly resolveExec: (binaryPath: string, env: Record<string, string>) => string | null;
  private readonly runCommand?: ProviderUpdaterServiceOptions["runCommand"];
  private readonly inFlightKinds = new Set<LocalProviderKind>();
  private items: Record<LocalProviderKind, ProviderUpdateItem>;

  constructor(options: ProviderUpdaterServiceOptions) {
    this.registry = options.registry;
    this.tracker = options.tracker;
    this.onStateChange = options.onStateChange;
    this.fetchFn = options.fetchFn ?? fetch;
    this.platform = options.platform ?? process.platform;
    this.baseEnv = options.baseEnv ?? process.env;
    this.resolveExec =
      options.resolveExec ??
      ((binaryPath, env) => resolveExecutablePath(binaryPath, env, this.platform));
    this.runCommand = options.runCommand;
    this.items = {
      claude: createInitialItem("claude"),
      codex: createInitialItem("codex"),
      antigravity: createInitialItem("antigravity"),
    };
  }

  getState(): Record<LocalProviderKind, ProviderUpdateItem> {
    return {
      claude: this.items.claude,
      codex: this.items.codex,
      antigravity: this.items.antigravity,
    };
  }

  private emitItem(kind: LocalProviderKind, patch: Partial<ProviderUpdateItem>): ProviderUpdateItem {
    const next: ProviderUpdateItem = { ...this.items[kind], ...patch };
    this.items = {
      ...this.items,
      [kind]: next,
    };
    this.onStateChange(this.getState());
    return next;
  }

  private async fetchLatestNpmVersion(kind: LocalProviderKind): Promise<string | null> {
    const url = NPM_REGISTRY_URLS[kind];
    if (!url) return null;
    try {
      const response = await this.fetchFn(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS),
      });
      if (!response.ok) return null;
      const data = (await response.json()) as { version?: unknown };
      return typeof data.version === "string" && data.version.trim()
        ? data.version.trim()
        : null;
    } catch {
      return null;
    }
  }

  async checkAll(options?: { force?: boolean }): Promise<Record<LocalProviderKind, ProviderUpdateItem>> {
    for (const kind of PROVIDER_KINDS) {
      if (!this.inFlightKinds.has(kind)) {
        this.emitItem(kind, { status: "checking", errorMessage: null });
      }
    }

    const summaries = options?.force
      ? await this.registry.refresh({ force: true })
      : await this.registry.list();

    const cleanEnv = buildSanitizedChildEnv(this.baseEnv, {
      extraStripKeys: ["AGY_CLI_DISABLE_AUTO_UPDATE"],
    });

    await Promise.all(
      PROVIDER_KINDS.map(async (kind) => {
        if (this.inFlightKinds.has(kind)) return;

        const primaryInst = await this.registry.getPrimaryInstanceByKind(kind);
        const primarySummary =
          summaries.find((s) => s.instanceId === primaryInst?.instanceId) ??
          summaries.find((s) => s.kind === kind) ??
          null;

        const defaultBinary = kind === "antigravity" ? "agy" : kind;
        const binaryInput = primaryInst?.binaryPath.trim() || defaultBinary;
        const resolved = this.resolveExec(binaryInput, cleanEnv);
        const installed =
          Boolean(resolved) &&
          primarySummary?.status !== "not_installed";
        const currentVersion = primarySummary?.version ?? null;
        const minVersion = primarySummary?.minVersion ?? (kind === "antigravity" ? "1.5.1" : null);
        const cmdSpec = detectProviderInstallMethod(kind, resolved, this.platform);
        const now = new Date().toISOString();

        if (!installed) {
          this.emitItem(kind, {
            installed: false,
            currentVersion: null,
            latestVersion: await this.fetchLatestNpmVersion(kind),
            minVersion,
            status: "not_installed",
            installMethod: "unknown",
            updateCommand: cmdSpec.displayCommand,
            canAutoUpdate: false,
            errorMessage: null,
            checkedAt: now,
          });
          return;
        }

        if (kind === "antigravity") {
          const isBelowMin =
            Boolean(currentVersion && minVersion) &&
            (compareSemver(currentVersion!, minVersion!) ?? 0) < 0;
          const status =
            isBelowMin || primarySummary?.status === "outdated"
              ? "update_available"
              : "self_managed";
          this.emitItem(kind, {
            installed: true,
            currentVersion,
            latestVersion: isBelowMin ? minVersion : null,
            minVersion,
            status,
            installMethod: cmdSpec.installMethod,
            updateCommand: cmdSpec.displayCommand,
            canAutoUpdate: true,
            errorMessage: null,
            checkedAt: now,
          });
          return;
        }

        const latestVersion = await this.fetchLatestNpmVersion(kind);
        let status: ProviderUpdateItem["status"] = "up_to_date";
        if (currentVersion && latestVersion) {
          const cmp = compareSemver(latestVersion, currentVersion);
          if (cmp !== null && cmp > 0) {
            status = "update_available";
          }
        } else if (primarySummary?.status === "outdated") {
          status = "update_available";
        } else if (!latestVersion) {
          status = "self_managed";
        }

        this.emitItem(kind, {
          installed: true,
          currentVersion,
          latestVersion,
          minVersion,
          status,
          installMethod: cmdSpec.installMethod,
          updateCommand: cmdSpec.displayCommand,
          canAutoUpdate: true,
          errorMessage: null,
          checkedAt: now,
        });
      }),
    );

    return this.getState();
  }

  async updateProvider(kind: LocalProviderKind): Promise<ProviderUpdateItem> {
    if (this.inFlightKinds.has(kind)) {
      return this.items[kind];
    }

    if (this.registry.hasActiveTurnForKind(kind)) {
      return this.emitItem(kind, {
        status: "error",
        errorMessage: "실행 중인 대화가 끝난 뒤 업데이트할 수 있어요.",
      });
    }

    this.inFlightKinds.add(kind);
    try {
      this.emitItem(kind, {
        status: "updating",
        errorMessage: null,
        lastOutput: null,
      });

      // 업데이트 중 Windows 파일 잠금을 피하기 위해 해당 드라이버의 유휴 헬퍼·캐시를 먼저 정리합니다.
      await this.registry.prepareForUpdate(kind);

      const primaryInst = await this.registry.getPrimaryInstanceByKind(kind);
      const defaultBinary = kind === "antigravity" ? "agy" : kind;
      const binaryInput = primaryInst?.binaryPath.trim() || defaultBinary;

      // Antigravity 자체 업데이터가 동작하도록 AGY_CLI_DISABLE_AUTO_UPDATE를 명시적으로 제거합니다.
      const env = buildSanitizedChildEnv(this.baseEnv, {
        extraStripKeys: ["AGY_CLI_DISABLE_AUTO_UPDATE"],
      });
      const resolved = this.resolveExec(binaryInput, env);
      const cmdSpec = detectProviderInstallMethod(kind, resolved, this.platform);

      let result: SpawnAndCollectResult;
      if (this.runCommand) {
        result = await this.runCommand({
          command: cmdSpec.command,
          args: cmdSpec.args,
          env,
          timeoutMs: UPDATE_TIMEOUT_MS,
        });
      } else {
        const spec = resolveSpawnSpec(cmdSpec.command, cmdSpec.args, env, this.platform);
        if (!spec) {
          return this.emitItem(kind, {
            status: "error",
            updateCommand: cmdSpec.displayCommand,
            errorMessage: `업데이트 명령(${cmdSpec.command})을 찾을 수 없습니다.`,
            checkedAt: new Date().toISOString(),
          });
        }
        result = await spawnAndCollect({
          command: spec.command,
          args: spec.args,
          windowsVerbatimArguments: spec.windowsVerbatimArguments,
          env,
          timeoutMs: UPDATE_TIMEOUT_MS,
          tracker: this.tracker,
        });
      }

      const output = tailOutput(result.stdout, result.stderr);
      if (result.exitCode !== 0) {
        return this.emitItem(kind, {
          status: "error",
          installMethod: cmdSpec.installMethod,
          updateCommand: cmdSpec.displayCommand,
          lastOutput: output,
          errorMessage: `업데이트 명령이 오류 코드(${result.exitCode ?? "unknown"})로 종료되었습니다.`,
          checkedAt: new Date().toISOString(),
        });
      }

      const refreshed = await this.registry.refresh({ force: true });
      const updatedSummary =
        refreshed.find((s) => s.instanceId === primaryInst?.instanceId) ??
        refreshed.find((s) => s.kind === kind) ??
        null;
      const latestAfter =
        kind === "antigravity"
          ? this.items[kind].latestVersion
          : await this.fetchLatestNpmVersion(kind);

      return this.emitItem(kind, {
        installed: true,
        currentVersion: updatedSummary?.version ?? this.items[kind].currentVersion,
        latestVersion: latestAfter,
        status: "updated",
        installMethod: cmdSpec.installMethod,
        updateCommand: cmdSpec.displayCommand,
        canAutoUpdate: true,
        lastOutput: output,
        errorMessage: null,
        checkedAt: new Date().toISOString(),
      });
    } catch (err) {
      return this.emitItem(kind, {
        status: "error",
        errorMessage:
          err instanceof Error ? err.message : "로컬 프로바이더 업데이트 중 오류가 발생했습니다.",
        checkedAt: new Date().toISOString(),
      });
    } finally {
      this.inFlightKinds.delete(kind);
    }
  }
}
