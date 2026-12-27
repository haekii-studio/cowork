import crypto from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  LocalProviderLoginState,
  LocalProviderModelOption,
  LocalProviderThinkingLevel,
  LocalProviderToolCallSummary,
} from "@cowork/desktop-contract";
import { resolveExecutablePath, resolveSpawnSpec } from "../../process/command-resolver.js";
import { buildSanitizedChildEnv, tokenizeCliArgs } from "../../process/env-sanitizer.js";
import { safeSpawn, spawnAndCollect } from "../../process/safe-spawn.js";
import { withSerializedSpawn } from "../../process/spawn-serializer.js";
import type { ProcessTreeTracker } from "../../process/windows-job.js";
import type { StoredProviderInstance } from "../provider-store.js";
import { resolveHomeDir } from "./codex-shadow-home.js";
import {
  compareSemverCore,
  formatHistoryPrefix,
  truncatePreview,
  type ActiveLoginHandle,
  type LocalProviderDriver,
  type LoginFlowContext,
  type ProviderProbeResult,
  type RunTurnContext,
} from "./driver-types.js";
import { JsonRpcStdioClient } from "./json-rpc-stdio.js";

const MIN_AGY_VERSION = "1.5.1";
const ANTIGRAVITY_APP_DATA_DIR_NAME = "app-data";
const VERSION_PATTERN = /(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/;
const AUTH_URL_PATTERN = /https:\/\/accounts\.google\.com\/[^\s"'<>]+/i;
const AUTH_ERROR_PATTERN = /not signed in|unauthenticated|sign in|login required/i;

const ANTIGRAVITY_STRIPPED_ENV_KEYS = [
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "GOOGLE_APPLICATION_CREDENTIALS",
  "GOOGLE_CLOUD_PROJECT",
  "GOOGLE_CLOUD_LOCATION",
  "GOOGLE_CLOUD_QUOTA_PROJECT",
  "GOOGLE_GENAI_USE_VERTEXAI",
  "GCLOUD_PROJECT",
  "CLOUDSDK_CORE_PROJECT",
  "AGY_ACP_CCPA_PROJECT",
  "AGY_ACP_ENABLE_OAUTH",
  "GEMINI_HOME",
  "AGY_ACP_FORCE_FILE_STORAGE",
  "AGY_CLI_DISABLE_AUTO_UPDATE",
  "BROWSER",
  "PYTHONUNBUFFERED",
] as const;

const AGY_ALL_THINKING_LEVELS: LocalProviderThinkingLevel[] = ["low", "medium", "high", "xhigh"];
const AGY_STANDARD_THINKING_LEVELS: LocalProviderThinkingLevel[] = ["low", "medium", "high"];
const VALID_THINKING_LEVELS = new Set<LocalProviderThinkingLevel>([
  "off",
  "low",
  "medium",
  "high",
  "xhigh",
]);

export const ANTIGRAVITY_DEFAULT_MODELS: ReadonlyArray<LocalProviderModelOption> = [
  {
    id: "gemini-4-neon",
    name: "Gemini Neon",
    isDefault: true,
    isCustom: false,
    hidden: false,
    favorite: false,
    thinkingLevels: AGY_ALL_THINKING_LEVELS,
    defaultThinking: "high",
  },
  {
    id: "gemini-4-carbon",
    name: "Gemini Carbon",
    isDefault: false,
    isCustom: false,
    hidden: false,
    favorite: false,
    thinkingLevels: AGY_STANDARD_THINKING_LEVELS,
    defaultThinking: "medium",
  },
  {
    id: "gemini-helium",
    name: "Gemini Helium",
    isDefault: false,
    isCustom: false,
    hidden: false,
    favorite: false,
    thinkingLevels: AGY_ALL_THINKING_LEVELS,
    defaultThinking: "high",
  },
  {
    id: "gemini-4-hydrogen",
    name: "Gemini Hydrogen",
    isDefault: false,
    isCustom: false,
    hidden: false,
    favorite: false,
    thinkingLevels: AGY_ALL_THINKING_LEVELS,
    defaultThinking: "high",
  },
  {
    id: "gemini-pro-orchestrator-neon",
    name: "Orchestrator (Neon)",
    isDefault: false,
    isCustom: false,
    hidden: false,
    favorite: false,
    thinkingLevels: [],
    defaultThinking: null,
  },
  {
    id: "gemini-pro-orchestrator",
    name: "Orchestrator (Carbon)",
    isDefault: false,
    isCustom: false,
    hidden: false,
    favorite: false,
    thinkingLevels: [],
    defaultThinking: null,
  },
  {
    id: "claude-opus-5-5",
    name: "Claude Opus 5.5",
    isDefault: false,
    isCustom: false,
    hidden: false,
    favorite: false,
    thinkingLevels: AGY_STANDARD_THINKING_LEVELS,
    defaultThinking: "high",
  },
  {
    id: "claude-sonnet-5-5",
    name: "Claude Sonnet 5.5",
    isDefault: false,
    isCustom: false,
    hidden: false,
    favorite: false,
    thinkingLevels: AGY_STANDARD_THINKING_LEVELS,
    defaultThinking: "medium",
  },
];

interface VersionCacheEntry {
  version: string | null;
  acpSupported: boolean;
}

interface AntigravityModelsCacheFile {
  version: string | null;
  tierLabel: string | null;
  thoughtConfigId?: string;
  fetchedAt: string;
  models: LocalProviderModelOption[];
}

export interface AntigravityConfigOptionEntry {
  id?: string;
  name?: string;
  category?: string;
  type?: string;
  currentValue?: string;
  options?: Array<{ value?: string; name?: string }>;
}

export interface AntigravitySessionNewResponse {
  sessionId?: string;
  models?: {
    availableModels?: Array<{ modelId?: string; name?: string }>;
    currentModelId?: string;
  };
  configOptions?: AntigravityConfigOptionEntry[];
  _meta?: {
    antigravity?: {
      tier?: {
        name?: string;
        id?: string;
      };
    };
  };
}

export interface ParsedAntigravitySessionMetadata {
  models: LocalProviderModelOption[];
  thoughtConfigId: string;
  tierLabel: string | null;
}

export interface AntigravityProfileDirs {
  profileRoot: string;
  geminiDir: string;
  /** `agy acp --app-data-dir`는 절대 경로를 거부하므로 `--gemini-dir` 하위 상대 디렉토리명을 유지합니다. */
  appDataDirName: string;
  appDataDirPath: string;
  legacyAppDataDirPath: string;
  authMarkerPath: string;
  modelsCachePath: string;
}

export function resolveAntigravityProfileDirs(
  userDataDir: string,
  instance: Pick<StoredProviderInstance, "instanceId" | "homePath">,
): AntigravityProfileDirs {
  const key = crypto.createHash("sha256").update(instance.instanceId).digest("hex").slice(0, 16);
  const profileRoot = instance.homePath.trim()
    ? resolveHomeDir(instance.homePath, ".gemini")
    : path.join(userDataDir, "providers", "antigravity", key);
  const geminiDir = path.join(profileRoot, "gemini");
  return {
    profileRoot,
    geminiDir,
    appDataDirName: ANTIGRAVITY_APP_DATA_DIR_NAME,
    appDataDirPath: path.join(geminiDir, ANTIGRAVITY_APP_DATA_DIR_NAME),
    legacyAppDataDirPath: path.join(profileRoot, ANTIGRAVITY_APP_DATA_DIR_NAME),
    authMarkerPath: path.join(profileRoot, "auth-state.json"),
    modelsCachePath: path.join(profileRoot, "models-cache.json"),
  };
}

/**
 * 이전 버전이 `<profileRoot>/app-data`에 저장해 둔 로그인 토큰과 상태를
 * 언어 서버가 읽는 `<geminiDir>/app-data`로 안전하게 1회 복사합니다.
 */
export function migrateLegacyAppDataIfNeeded(dirs: AntigravityProfileDirs): boolean {
  const targetTokenPath = path.join(dirs.appDataDirPath, "antigravity-oauth-token");
  if (fs.existsSync(targetTokenPath)) {
    return false;
  }
  const hasLegacyToken = fs.existsSync(
    path.join(dirs.legacyAppDataDirPath, "antigravity-oauth-token"),
  );
  const hasLegacyAuthState = fs.existsSync(
    path.join(dirs.legacyAppDataDirPath, "cache", "acp-auth-state.json"),
  );
  if (!hasLegacyToken && !hasLegacyAuthState) {
    return false;
  }
  try {
    fs.mkdirSync(dirs.appDataDirPath, { recursive: true });
    fs.cpSync(dirs.legacyAppDataDirPath, dirs.appDataDirPath, {
      recursive: true,
      force: false,
      errorOnExist: false,
    });
    return true;
  } catch {
    // 복사 실패 시 기존 흐름을 깨지 않고 다음 인증 검사로 진행합니다.
    return false;
  }
}

/**
 * `session/new` 응답의 `configOptions`, `models.availableModels`, `_meta.antigravity.tier`를
 * 통합 모델 카탈로그와 추론 강도 옵션 ID로 정규화합니다.
 */
export function parseAntigravitySessionMetadata(
  sessionRes: AntigravitySessionNewResponse,
): ParsedAntigravitySessionMetadata {
  const configOptions = Array.isArray(sessionRes.configOptions) ? sessionRes.configOptions : [];
  const availableModels = Array.isArray(sessionRes.models?.availableModels)
    ? sessionRes.models!.availableModels!.filter(
        (m): m is { modelId: string; name?: string } => Boolean(m?.modelId),
      )
    : [];
  const availableIdSet = new Set(availableModels.map((m) => m.modelId));

  const modelConfig = configOptions.find(
    (opt) => opt.id === "model" || opt.category === "model",
  );
  const thoughtConfig = configOptions.find(
    (opt) =>
      opt.id === "thought_level" ||
      opt.id === "thinking_level" ||
      opt.category === "thought_level",
  );
  const thoughtConfigId = thoughtConfig?.id?.trim() || "thought_level";
  const tierLabel = sessionRes._meta?.antigravity?.tier?.name?.trim() || null;

  const configThoughtLevels: LocalProviderThinkingLevel[] = [];
  if (Array.isArray(thoughtConfig?.options)) {
    for (const opt of thoughtConfig.options) {
      const val = opt.value?.trim() as LocalProviderThinkingLevel | undefined;
      if (val && VALID_THINKING_LEVELS.has(val) && !configThoughtLevels.includes(val)) {
        configThoughtLevels.push(val);
      }
    }
  }
  const fallbackThinkingLevels =
    configThoughtLevels.length > 0 ? configThoughtLevels : AGY_ALL_THINKING_LEVELS;

  const pickDefaultThinking = (
    levels: LocalProviderThinkingLevel[],
  ): LocalProviderThinkingLevel | null => {
    if (levels.length === 0) return null;
    const currentThought = thoughtConfig?.currentValue?.trim() as
      | LocalProviderThinkingLevel
      | undefined;
    if (currentThought && levels.includes(currentThought)) {
      return currentThought;
    }
    if (levels.includes("high")) {
      return "high";
    }
    return levels[0] ?? null;
  };

  if (modelConfig && Array.isArray(modelConfig.options) && modelConfig.options.length > 0) {
    const validEntries = modelConfig.options.filter(
      (opt): opt is { value: string; name?: string } => Boolean(opt?.value?.trim()),
    );
    const hasCurrentMatch = Boolean(
      modelConfig.currentValue &&
        validEntries.some((opt) => opt.value.trim() === modelConfig.currentValue?.trim()),
    );

    const models = validEntries.map((opt, idx): LocalProviderModelOption => {
      const id = opt.value.trim();
      const name = opt.name?.trim() || id;

      let thinkingLevels: LocalProviderThinkingLevel[];
      if (availableIdSet.size > 0) {
        const matchedSuffixes = AGY_ALL_THINKING_LEVELS.filter((level) =>
          availableIdSet.has(`${id}-${level}`),
        );
        if (matchedSuffixes.length > 0) {
          thinkingLevels = matchedSuffixes;
        } else if (availableIdSet.has(id)) {
          thinkingLevels = [];
        } else {
          thinkingLevels = [...fallbackThinkingLevels];
        }
      } else {
        thinkingLevels = [...fallbackThinkingLevels];
      }

      return {
        id,
        name,
        isDefault: hasCurrentMatch ? id === modelConfig.currentValue?.trim() : idx === 0,
        isCustom: false,
        hidden: false,
        favorite: false,
        thinkingLevels,
        defaultThinking: pickDefaultThinking(thinkingLevels),
      };
    });

    return { models, thoughtConfigId, tierLabel };
  }

  // `configOptions`가 없는 구버전 응답은 `models.availableModels` 목록으로 폴백합니다.
  if (availableModels.length > 0) {
    const currentId = sessionRes.models?.currentModelId;
    const hasCurrentMatch = Boolean(
      currentId && availableModels.some((m) => m.modelId === currentId),
    );
    const models = availableModels.map((m, idx): LocalProviderModelOption => ({
      id: m.modelId,
      name: m.name?.trim() || m.modelId,
      isDefault: hasCurrentMatch ? m.modelId === currentId : idx === 0,
      isCustom: false,
      hidden: false,
      favorite: false,
      thinkingLevels: [...fallbackThinkingLevels],
      defaultThinking: pickDefaultThinking(fallbackThinkingLevels),
    }));
    return { models, thoughtConfigId, tierLabel };
  }

  return { models: [], thoughtConfigId, tierLabel };
}

function readModelsCache(dirs: AntigravityProfileDirs): AntigravityModelsCacheFile | null {
  try {
    if (!fs.existsSync(dirs.modelsCachePath)) return null;
    const raw = fs.readFileSync(dirs.modelsCachePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<AntigravityModelsCacheFile>;
    if (!Array.isArray(parsed.models) || parsed.models.length === 0) {
      return null;
    }
    return {
      version: typeof parsed.version === "string" ? parsed.version : null,
      tierLabel: typeof parsed.tierLabel === "string" ? parsed.tierLabel : null,
      thoughtConfigId:
        typeof parsed.thoughtConfigId === "string" ? parsed.thoughtConfigId : undefined,
      fetchedAt: typeof parsed.fetchedAt === "string" ? parsed.fetchedAt : new Date().toISOString(),
      models: parsed.models,
    };
  } catch {
    return null;
  }
}

function writeModelsCache(
  dirs: AntigravityProfileDirs,
  payload: AntigravityModelsCacheFile,
): void {
  try {
    fs.mkdirSync(dirs.profileRoot, { recursive: true });
    fs.writeFileSync(dirs.modelsCachePath, JSON.stringify(payload, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // 디스크 캐시 쓰기 실패가 실행 흐름을 막지 않도록 합니다.
  }
}

export class AntigravityProviderDriver implements LocalProviderDriver {
  readonly kind = "antigravity" as const;
  readonly minVersion = MIN_AGY_VERSION;
  readonly defaultModels = ANTIGRAVITY_DEFAULT_MODELS;
  private readonly tracker: ProcessTreeTracker;
  private readonly userDataDir: string;
  private readonly versionCache = new Map<string, VersionCacheEntry>();
  private readonly discoveredModels = new Map<string, LocalProviderModelOption[]>();
  private readonly discoveredTierLabels = new Map<string, string | null>();
  private readonly discoveryInFlight = new Map<
    string,
    Promise<ParsedAntigravitySessionMetadata>
  >();

  constructor(tracker: ProcessTreeTracker, userDataDir: string) {
    this.tracker = tracker;
    this.userDataDir = userDataDir;
  }

  private resolveProfileDirs(instance: StoredProviderInstance): AntigravityProfileDirs {
    return resolveAntigravityProfileDirs(this.userDataDir, instance);
  }

  private buildEnv(
    instance: StoredProviderInstance,
    dirs: AntigravityProfileDirs,
  ): Record<string, string> {
    const authMethod = instance.authMethod ?? "oauth-personal";
    const overrides: Record<string, string | undefined> = {
      ...instance.env,
      GEMINI_HOME: dirs.geminiDir,
      AGY_ACP_FORCE_FILE_STORAGE: "1",
      // 1이 아닌 "true"를 지정해야 대화형 CLI의 백그라운드 자동 업데이트가 비활성화됩니다.
      AGY_CLI_DISABLE_AUTO_UPDATE: "true",
      PYTHONUNBUFFERED: "1",
      // 1.5+ CLI가 OS 키링 단일 엔트리를 모든 프로필에 공유하는 동작을 우회합니다.
      ...(authMethod === "oauth-personal"
        ? { SSH_CONNECTION: process.env.SSH_CONNECTION || "127.0.0.1 0 127.0.0.1 0" }
        : {}),
    };
    return buildSanitizedChildEnv(process.env, {
      extraStripKeys: ANTIGRAVITY_STRIPPED_ENV_KEYS,
      overrides,
    });
  }

  private hasLocalAuthEvidence(instance: StoredProviderInstance, dirs: AntigravityProfileDirs): boolean {
    if (instance.authMethod === "gemini-api-key") {
      return Boolean(instance.env.GEMINI_API_KEY?.trim());
    }
    migrateLegacyAppDataIfNeeded(dirs);
    if (fs.existsSync(dirs.authMarkerPath)) {
      return true;
    }
    // 격리 디렉토리 안에 기존 OAuth 토큰 파일이 있는지 확인합니다.
    const candidates = [
      path.join(dirs.appDataDirPath, "antigravity-oauth-token"),
      path.join(dirs.appDataDirPath, "antigravity-oauth-token-unified"),
      path.join(dirs.geminiDir, "antigravity-acp", "token.json"),
      path.join(dirs.geminiDir, "oauth_creds.json"),
      path.join(dirs.geminiDir, "antigravity", "oauth_creds.json"),
    ];
    return candidates.some((p) => fs.existsSync(p));
  }

  private getCachedModels(
    instance: StoredProviderInstance,
    dirs: AntigravityProfileDirs,
  ): { models: LocalProviderModelOption[] | null; tierLabel: string | null } {
    const inMemModels = this.discoveredModels.get(instance.instanceId);
    if (inMemModels && inMemModels.length > 0) {
      return {
        models: inMemModels,
        tierLabel: this.discoveredTierLabels.get(instance.instanceId) ?? null,
      };
    }
    const diskCache = readModelsCache(dirs);
    if (diskCache && diskCache.models.length > 0) {
      this.discoveredModels.set(instance.instanceId, diskCache.models);
      this.discoveredTierLabels.set(instance.instanceId, diskCache.tierLabel);
      return { models: diskCache.models, tierLabel: diskCache.tierLabel };
    }
    return { models: null, tierLabel: this.discoveredTierLabels.get(instance.instanceId) ?? null };
  }

  private persistMetadata(
    instance: StoredProviderInstance,
    dirs: AntigravityProfileDirs,
    version: string | null,
    meta: ParsedAntigravitySessionMetadata,
  ): void {
    if (meta.models.length > 0) {
      this.discoveredModels.set(instance.instanceId, meta.models);
    }
    this.discoveredTierLabels.set(instance.instanceId, meta.tierLabel);
    if (meta.models.length > 0) {
      writeModelsCache(dirs, {
        version,
        tierLabel: meta.tierLabel,
        thoughtConfigId: meta.thoughtConfigId,
        fetchedAt: new Date().toISOString(),
        models: meta.models,
      });
    }
  }

  private discoverSessionMetadata(
    instance: StoredProviderInstance,
    dirs: AntigravityProfileDirs,
    env: Record<string, string>,
    binaryPath: string,
    version: string | null,
  ): Promise<ParsedAntigravitySessionMetadata> {
    const existing = this.discoveryInFlight.get(instance.instanceId);
    if (existing) {
      return existing;
    }

    const promise = (async (): Promise<ParsedAntigravitySessionMetadata> => {
      fs.mkdirSync(dirs.appDataDirPath, { recursive: true });
      migrateLegacyAppDataIfNeeded(dirs);
      const launchArgs = tokenizeCliArgs(instance.launchArgs);
      const spec = resolveSpawnSpec(
        binaryPath,
        [
          "acp",
          "--gemini-dir",
          dirs.geminiDir,
          "--app-data-dir",
          dirs.appDataDirName,
          ...launchArgs,
        ],
        env,
      );
      if (!spec) {
        throw new Error("Antigravity 실행 스펙을 만들지 못했습니다.");
      }

      let client: JsonRpcStdioClient | null = null;
      try {
        const { child } = await safeSpawn({
          command: spec.command,
          args: spec.args,
          windowsVerbatimArguments: spec.windowsVerbatimArguments,
          cwd: os.homedir(),
          env,
          tracker: this.tracker,
        });
        client = new JsonRpcStdioClient(child, this.tracker);

        await client.request(
          "initialize",
          {
            protocolVersion: 1,
            clientCapabilities: {
              fs: { readTextFile: true, writeTextFile: false },
              terminal: false,
            },
            clientInfo: {
              name: "cowork-desktop",
              version: "0.3.0",
            },
          },
          20_000,
        );

        const sessionRes = (await client.request(
          "session/new",
          {
            cwd: os.homedir(),
            mcpServers: [],
          },
          25_000,
        )) as AntigravitySessionNewResponse;

        const parsed = parseAntigravitySessionMetadata(sessionRes);
        this.persistMetadata(instance, dirs, version, parsed);
        return parsed;
      } finally {
        if (client) {
          await client.close();
        }
      }
    })();

    this.discoveryInFlight.set(instance.instanceId, promise);
    void promise
      .finally(() => {
        if (this.discoveryInFlight.get(instance.instanceId) === promise) {
          this.discoveryInFlight.delete(instance.instanceId);
        }
      })
      .catch(() => undefined);
    return promise;
  }

  /**
   * 수동/주기 헬스체크는 mtime 캐시 기반 `--version` + `acp --help`를 기본으로 하며,
   * 인증된 상태에서 `force`이거나 아직 모델 캐시가 없을 때만 ACP 세션을 1회 조회해 모델·요금제를 동기화합니다.
   */
  async probe(
    instance: StoredProviderInstance,
    options?: { force?: boolean },
  ): Promise<ProviderProbeResult> {
    const dirs = this.resolveProfileDirs(instance);
    const env = this.buildEnv(instance, dirs);
    const binaryInput = instance.binaryPath.trim() || "agy";
    const resolved = resolveExecutablePath(binaryInput, env);
    const cachedMeta = this.getCachedModels(instance, dirs);
    let models = cachedMeta.models ?? [...this.defaultModels];
    let tierLabel = cachedMeta.tierLabel;

    if (!resolved) {
      return {
        status: "not_installed",
        version: null,
        minVersion: this.minVersion,
        authLabel: null,
        statusMessage: "Antigravity CLI(`agy`)를 찾을 수 없습니다. 설치 후 다시 확인해 주세요.",
        cliLoginHint: "agy acp --login",
        models,
      };
    }

    let cacheKey = resolved;
    try {
      const stat = fs.statSync(resolved);
      cacheKey = `${resolved}:${stat.mtimeMs}:${stat.size}`;
    } catch {
      // stat 실패 시 기본 키로 진행합니다.
    }

    let cached = options?.force ? undefined : this.versionCache.get(cacheKey);
    if (!cached) {
      try {
        const versionSpec = resolveSpawnSpec(resolved, ["--version"], env);
        const helpSpec = resolveSpawnSpec(resolved, ["acp", "--help"], env);
        if (!versionSpec || !helpSpec) {
          throw new Error("Antigravity 실행 스펙을 만들지 못했습니다.");
        }
        const [verRes, helpRes] = await Promise.all([
          spawnAndCollect({
            command: versionSpec.command,
            args: versionSpec.args,
            windowsVerbatimArguments: versionSpec.windowsVerbatimArguments,
            env,
            timeoutMs: 10_000,
            tracker: this.tracker,
          }),
          spawnAndCollect({
            command: helpSpec.command,
            args: helpSpec.args,
            windowsVerbatimArguments: helpSpec.windowsVerbatimArguments,
            env,
            timeoutMs: 10_000,
            tracker: this.tracker,
          }),
        ]);
        const match = VERSION_PATTERN.exec(`${verRes.stdout}\n${verRes.stderr}`);
        cached = {
          version: match?.[1] ?? null,
          acpSupported: helpRes.exitCode === 0,
        };
        this.versionCache.set(cacheKey, cached);
      } catch (err) {
        return {
          status: "error",
          version: null,
          minVersion: this.minVersion,
          authLabel: null,
          statusMessage:
            err instanceof Error ? err.message : "Antigravity 버전 확인에 실패했습니다.",
          cliLoginHint: "agy acp --login",
          models,
        };
      }
    }

    if (cached.version) {
      const cmp = compareSemverCore(cached.version, MIN_AGY_VERSION);
      if (cmp !== null && cmp < 0) {
        return {
          status: "outdated",
          version: cached.version,
          minVersion: this.minVersion,
          authLabel: null,
          statusMessage: `Antigravity CLI ${MIN_AGY_VERSION} 이상이 필요합니다(현재: ${cached.version}).`,
          cliLoginHint: "agy update",
          models,
        };
      }
    }

    if (!cached.acpSupported) {
      return {
        status: "outdated",
        version: cached.version,
        minVersion: this.minVersion,
        authLabel: null,
        statusMessage: "설치된 Antigravity CLI가 ACP 모드를 지원하지 않습니다.",
        cliLoginHint: "agy update",
        models,
      };
    }

    const signedIn = this.hasLocalAuthEvidence(instance, dirs);
    if (!signedIn) {
      return {
        status: "unauthenticated",
        version: cached.version,
        minVersion: this.minVersion,
        authLabel: null,
        statusMessage: "Google 계정 로그인이 필요합니다.",
        cliLoginHint: "agy acp --login",
        models,
      };
    }

    if (options?.force || !cachedMeta.models) {
      try {
        const discovered = await this.discoverSessionMetadata(
          instance,
          dirs,
          env,
          resolved,
          cached.version,
        );
        if (discovered.models.length > 0) {
          models = discovered.models;
        }
        if (discovered.tierLabel) {
          tierLabel = discovered.tierLabel;
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "";
        if (AUTH_ERROR_PATTERN.test(message)) {
          return {
            status: "unauthenticated",
            version: cached.version,
            minVersion: this.minVersion,
            authLabel: null,
            statusMessage: "Google 계정 로그인이 필요합니다.",
            cliLoginHint: "agy acp --login",
            models,
          };
        }
        // 일시적 네트워크/타임아웃 오류는 캐시 또는 최신 기본 모델 목록으로 폴백합니다.
      }
    }

    return {
      status: "ready",
      version: cached.version,
      minVersion: this.minVersion,
      authLabel:
        tierLabel ?? (instance.authMethod === "gemini-api-key" ? "Gemini API 키" : "Google 계정"),
      statusMessage: null,
      cliLoginHint: "agy acp --login",
      models,
    };
  }

  async startLogin(ctx: LoginFlowContext): Promise<ActiveLoginHandle> {
    const dirs = this.resolveProfileDirs(ctx.instance);
    fs.mkdirSync(dirs.appDataDirPath, { recursive: true });
    migrateLegacyAppDataIfNeeded(dirs);

    let currentState: LocalProviderLoginState = {
      instanceId: ctx.instance.instanceId,
      flowId: ctx.flowId,
      phase: "starting",
      authorizationUrl: null,
      userCode: null,
      promptLabel: null,
      message: "Antigravity 로그인을 준비하고 있습니다...",
    };

    const emitState = (next: LocalProviderLoginState) => {
      currentState = next;
      ctx.onState(next);
    };

    if (ctx.method === "gemini-api-key") {
      emitState({
        instanceId: ctx.instance.instanceId,
        flowId: ctx.flowId,
        phase: "completed",
        authorizationUrl: null,
        userCode: null,
        promptLabel: null,
        message: "Gemini API 키 방식이 설정되었습니다. 환경변수에 GEMINI_API_KEY를 입력해 주세요.",
      });
      await ctx.onAuthenticated();
      return {
        submitInput: async () => currentState,
        cancel: async () => undefined,
      };
    }

    const env = this.buildEnv(ctx.instance, dirs);
    const binaryInput = ctx.instance.binaryPath.trim() || "agy";
    const spec = resolveSpawnSpec(
      binaryInput,
      [
        "acp",
        "--login",
        "--gemini-dir",
        dirs.geminiDir,
        "--app-data-dir",
        dirs.appDataDirName,
      ],
      env,
    );

    if (!spec) {
      emitState({
        instanceId: ctx.instance.instanceId,
        flowId: ctx.flowId,
        phase: "failed",
        authorizationUrl: null,
        userCode: null,
        promptLabel: null,
        message: "Antigravity CLI(`agy`)를 찾을 수 없습니다.",
      });
      return {
        submitInput: async () => currentState,
        cancel: async () => undefined,
      };
    }

    emitState(currentState);
    let settled = false;
    let cancelled = false;
    let capturedUrl: string | null = null;

    const child = await withSerializedSpawn(() =>
      spawn(spec.command, spec.args, {
        cwd: os.homedir(),
        env,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
        windowsVerbatimArguments: spec.windowsVerbatimArguments,
        detached: process.platform !== "win32",
      }),
    );
    const release = this.tracker.track(child.pid);

    const onOutput = (chunk: Buffer) => {
      if (settled) return;
      const text = chunk.toString("utf8");
      const match = AUTH_URL_PATTERN.exec(text);
      if (match?.[0] && match[0] !== capturedUrl) {
        capturedUrl = match[0].replace(/[).,;]+$/, "");
        emitState({
          instanceId: ctx.instance.instanceId,
          flowId: ctx.flowId,
          phase: "waiting_code",
          authorizationUrl: capturedUrl,
          userCode: null,
          promptLabel: "Google 로그인 후 표시된 인증 코드 붙여넣기",
          message: "브라우저에서 Google 계정으로 로그인하고 표시된 코드를 입력해 주세요.",
        });
      }
    };

    child.stdout?.on("data", onOutput);
    child.stderr?.on("data", onOutput);

    child.once("exit", (code) => {
      release();
      if (settled) return;
      settled = true;
      if (cancelled) {
        emitState({
          instanceId: ctx.instance.instanceId,
          flowId: ctx.flowId,
          phase: "cancelled",
          authorizationUrl: null,
          userCode: null,
          promptLabel: null,
          message: "로그인이 취소되었습니다.",
        });
        return;
      }
      if (code === 0) {
        fs.writeFileSync(
          dirs.authMarkerPath,
          JSON.stringify({ method: "oauth-personal", authenticatedAt: new Date().toISOString() }),
          { encoding: "utf8", mode: 0o600 },
        );
        // 새 계정 로그인 직후 실제 모델·요금제를 다시 읽어 오도록 캐시를 초기화합니다.
        this.discoveredModels.delete(ctx.instance.instanceId);
        this.discoveredTierLabels.delete(ctx.instance.instanceId);
        try {
          if (fs.existsSync(dirs.modelsCachePath)) {
            fs.unlinkSync(dirs.modelsCachePath);
          }
        } catch {
          // 캐시 삭제 실패는 무시합니다.
        }
        void ctx.onAuthenticated().then(() => {
          emitState({
            instanceId: ctx.instance.instanceId,
            flowId: ctx.flowId,
            phase: "completed",
            authorizationUrl: null,
            userCode: null,
            promptLabel: null,
            message: "Antigravity Google 로그인이 완료되었습니다.",
          });
        });
      } else {
        emitState({
          instanceId: ctx.instance.instanceId,
          flowId: ctx.flowId,
          phase: "failed",
          authorizationUrl: capturedUrl,
          userCode: null,
          promptLabel: null,
          message: `Antigravity 로그인이 실패했습니다(exit=${code ?? "unknown"}).`,
        });
      }
    });

    child.once("error", (err) => {
      release();
      if (settled) return;
      settled = true;
      emitState({
        instanceId: ctx.instance.instanceId,
        flowId: ctx.flowId,
        phase: "failed",
        authorizationUrl: null,
        userCode: null,
        promptLabel: null,
        message: err.message,
      });
    });

    return {
      submitInput: async (value: string) => {
        if (!settled && child.stdin && !child.stdin.destroyed) {
          child.stdin.write(`${value.trim()}\n`);
          emitState({
            ...currentState,
            phase: "verifying",
            message: "인증 코드를 확인하고 있습니다...",
          });
        }
        return currentState;
      },
      cancel: async () => {
        if (settled) return;
        cancelled = true;
        await this.tracker.terminate(child.pid);
      },
    };
  }

  async runTurn(ctx: RunTurnContext): Promise<void> {
    const { instance, request, signal, approvalGate, emit } = ctx;
    const dirs = this.resolveProfileDirs(instance);
    fs.mkdirSync(dirs.appDataDirPath, { recursive: true });
    migrateLegacyAppDataIfNeeded(dirs);

    const env = this.buildEnv(instance, dirs);
    const binaryInput = instance.binaryPath.trim() || "agy";
    const launchArgs = tokenizeCliArgs(instance.launchArgs);
    const spec = resolveSpawnSpec(
      binaryInput,
      [
        "acp",
        "--gemini-dir",
        dirs.geminiDir,
        "--app-data-dir",
        dirs.appDataDirName,
        ...launchArgs,
      ],
      env,
    );

    if (!spec) {
      emit({
        type: "error",
        runId: request.runId,
        message: "Antigravity CLI(`agy`)를 찾을 수 없습니다.",
      });
      return;
    }

    const cwd = request.cwd?.trim() && fs.existsSync(request.cwd) ? request.cwd : os.homedir();
    const promptText = `${formatHistoryPrefix(request.history)}${request.prompt}`;

    emit({
      type: "started",
      runId: request.runId,
      instanceId: instance.instanceId,
      modelId: request.modelId,
      roomId: request.roomId ?? null,
    });

    let client: JsonRpcStdioClient | null = null;
    try {
      const { child } = await safeSpawn({
        command: spec.command,
        args: spec.args,
        windowsVerbatimArguments: spec.windowsVerbatimArguments,
        cwd,
        env,
        tracker: this.tracker,
      });
      client = new JsonRpcStdioClient(child, this.tracker);
      const activeClient = client;

      await activeClient.request(
        "initialize",
        {
          protocolVersion: 1,
          // 파일 쓰기 권한은 클라이언트에 위임하지 않고 에이전트 승인 정책을 따릅니다.
          clientCapabilities: {
            fs: { readTextFile: true, writeTextFile: false },
            terminal: false,
          },
          clientInfo: {
            name: "cowork-desktop",
            version: "0.3.0",
          },
        },
        90_000,
      );

      let sessionId: string | null = null;
      let streamedText = "";
      const toolCalls = new Map<string, LocalProviderToolCallSummary>();

      activeClient.setServerRequestHandler(async (method, params) => {
        if (method === "session/request_permission") {
          const p = (params ?? {}) as {
            toolCall?: { toolCallId?: string; title?: string };
            options?: Array<{ optionId?: string; kind?: string; name?: string }>;
          };
          const options = Array.isArray(p.options) ? p.options : [];
          const decision = await approvalGate.requestApproval({
            runId: request.runId,
            toolName: p.toolCall?.title || "tool",
            title: "Antigravity 권한 요청",
            summary: p.toolCall?.title || "작업을 계속 진행할까요?",
            inputPreview: truncatePreview(params),
            allowSession: options.some((opt) => opt.kind === "allow_always"),
            signal,
          });
          const pickOption = (kind: string) => options.find((opt) => opt.kind === kind)?.optionId;
          const chosen =
            decision === "approve_session"
              ? pickOption("allow_always") ?? pickOption("allow_once")
              : decision === "approve"
                ? pickOption("allow_once")
                : pickOption("reject_once");
          if (chosen) {
            return { outcome: { outcome: "selected", optionId: chosen } };
          }
          return { outcome: { outcome: "cancelled" } };
        }

        if (method === "fs/read_text_file") {
          const p = (params ?? {}) as { path?: string };
          if (typeof p.path === "string" && fs.existsSync(p.path)) {
            return { content: fs.readFileSync(p.path, "utf8") };
          }
          throw new Error("파일을 읽을 수 없습니다.");
        }

        throw new Error(`지원하지 않는 ACP 요청입니다: ${method}`);
      });

      const unsub = activeClient.onNotification((method, params) => {
        if (method !== "session/update") return;
        const p = (params ?? {}) as {
          update?: {
            sessionUpdate?: string;
            content?: { type?: string; text?: string };
            toolCallId?: string;
            title?: string;
            status?: string;
            rawInput?: unknown;
          };
        };
        const update = p.update;
        if (!update) return;

        if (update.sessionUpdate === "agent_message_chunk" && update.content?.text) {
          streamedText += update.content.text;
          emit({ type: "delta", runId: request.runId, text: update.content.text });
          return;
        }
        if (update.sessionUpdate === "agent_thought_chunk" && update.content?.text) {
          emit({ type: "reasoning", runId: request.runId, text: update.content.text });
          return;
        }
        if (update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update") {
          const callId = update.toolCallId || `agy-${toolCalls.size + 1}`;
          const prev = toolCalls.get(callId);
          const status =
            update.status === "completed"
              ? "completed"
              : update.status === "failed"
                ? "failed"
                : "running";
          const next: LocalProviderToolCallSummary = {
            callId,
            toolName: update.title || prev?.toolName || "tool",
            status,
            inputPreview: update.rawInput ? truncatePreview(update.rawInput) : prev?.inputPreview,
          };
          toolCalls.set(callId, next);
          emit({ type: "tool_call", runId: request.runId, toolCall: next });
        }
      });

      const onAbort = () => {
        if (sessionId) {
          activeClient.notify("session/cancel", { sessionId });
        }
        setTimeout(() => {
          void activeClient.close();
        }, 1_500);
      };
      signal.addEventListener("abort", onAbort, { once: true });

      try {
        const sessionRes = (await activeClient.request(
          "session/new",
          {
            cwd,
            mcpServers: [],
            ...(request.systemPrompt
              ? { _meta: { antigravity: { systemPrompt: { append: request.systemPrompt } } } }
              : {}),
          },
          60_000,
        )) as AntigravitySessionNewResponse;

        sessionId = sessionRes.sessionId ?? null;
        if (!sessionId) {
          throw new Error("Antigravity ACP 세션을 생성하지 못했습니다.");
        }

        // 실제 런타임이 반환한 모델 목록과 요금제를 메모리·디스크 캐시에 저장합니다.
        const parsedMeta = parseAntigravitySessionMetadata(sessionRes);
        this.persistMetadata(instance, dirs, null, parsedMeta);

        if (request.modelId) {
          await activeClient
            .request(
              "session/set_config_option",
              { sessionId, configId: "model", value: request.modelId },
              10_000,
            )
            .catch(() => undefined);
        }

        if (request.thinkingLevel && request.thinkingLevel !== "off") {
          await activeClient
            .request(
              "session/set_config_option",
              { sessionId, configId: parsedMeta.thoughtConfigId, value: request.thinkingLevel },
              10_000,
            )
            .catch(() => undefined);
        }

        await activeClient.request(
          "session/prompt",
          {
            sessionId,
            prompt: [{ type: "text", text: promptText }],
          },
          300_000,
        );

        if (signal.aborted) {
          emit({ type: "cancelled", runId: request.runId });
        } else {
          emit({
            type: "completed",
            runId: request.runId,
            instanceId: instance.instanceId,
            modelId: request.modelId,
            text: streamedText,
            toolCalls: [...toolCalls.values()],
          });
        }
      } finally {
        signal.removeEventListener("abort", onAbort);
        unsub();
        activeClient.setServerRequestHandler(null);
      }
    } catch (err) {
      if (signal.aborted) {
        emit({ type: "cancelled", runId: request.runId });
      } else {
        emit({
          type: "error",
          runId: request.runId,
          message:
            err instanceof Error ? err.message : "Antigravity 턴 실행 중 오류가 발생했습니다.",
        });
      }
    } finally {
      if (client) {
        await client.close();
      }
    }
  }

  async prepareForUpdate(): Promise<void> {
    this.versionCache.clear();
  }

  async dispose(): Promise<void> {
    // 턴 단위 종료 시 프로세스 트리를 정리합니다.
  }
}
