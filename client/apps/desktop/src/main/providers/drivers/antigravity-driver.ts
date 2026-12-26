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
const VERSION_PATTERN = /(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/;
const AUTH_URL_PATTERN = /https:\/\/accounts\.google\.com\/[^\s"'<>]+/i;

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

const AGY_THINKING_LEVELS: LocalProviderThinkingLevel[] = ["low", "medium", "high"];

export const ANTIGRAVITY_DEFAULT_MODELS: ReadonlyArray<LocalProviderModelOption> = [
  {
    id: "gemini-2.5-pro",
    name: "Gemini 2.5 Pro",
    isDefault: true,
    isCustom: false,
    hidden: false,
    favorite: false,
    thinkingLevels: AGY_THINKING_LEVELS,
    defaultThinking: "medium",
  },
  {
    id: "gemini-2.5-flash",
    name: "Gemini 2.5 Flash",
    isDefault: false,
    isCustom: false,
    hidden: false,
    favorite: false,
    thinkingLevels: AGY_THINKING_LEVELS,
    defaultThinking: "low",
  },
];

interface VersionCacheEntry {
  version: string | null;
  acpSupported: boolean;
}

interface AntigravityProfileDirs {
  profileRoot: string;
  geminiDir: string;
  appDataDir: string;
  authMarkerPath: string;
}

export class AntigravityProviderDriver implements LocalProviderDriver {
  readonly kind = "antigravity" as const;
  readonly minVersion = MIN_AGY_VERSION;
  readonly defaultModels = ANTIGRAVITY_DEFAULT_MODELS;
  private readonly tracker: ProcessTreeTracker;
  private readonly userDataDir: string;
  private readonly versionCache = new Map<string, VersionCacheEntry>();
  private readonly discoveredModels = new Map<string, LocalProviderModelOption[]>();

  constructor(tracker: ProcessTreeTracker, userDataDir: string) {
    this.tracker = tracker;
    this.userDataDir = userDataDir;
  }

  private resolveProfileDirs(instance: StoredProviderInstance): AntigravityProfileDirs {
    const key = crypto.createHash("sha256").update(instance.instanceId).digest("hex").slice(0, 16);
    const profileRoot = instance.homePath.trim()
      ? resolveHomeDir(instance.homePath, ".gemini")
      : path.join(this.userDataDir, "providers", "antigravity", key);
    return {
      profileRoot,
      geminiDir: path.join(profileRoot, "gemini"),
      appDataDir: path.join(profileRoot, "app-data"),
      authMarkerPath: path.join(profileRoot, "auth-state.json"),
    };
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
    if (fs.existsSync(dirs.authMarkerPath)) {
      return true;
    }
    // 격리 디렉토리 안에 기존 OAuth 토큰 파일이 있는지 확인합니다(ACP 기동 금지).
    const candidates = [
      path.join(dirs.geminiDir, "antigravity-acp", "token.json"),
      path.join(dirs.geminiDir, "oauth_creds.json"),
      path.join(dirs.geminiDir, "antigravity", "oauth_creds.json"),
    ];
    return candidates.some((p) => fs.existsSync(p));
  }

  /**
   * 수동 헬스체크는 압축 해제 지연을 피하기 위해 ACP 세션을 절대 기동하지 않고
   * mtime 캐시 기반 `--version` + `acp --help`만 수행합니다.
   */
  async probe(instance: StoredProviderInstance, options?: { force?: boolean }): Promise<ProviderProbeResult> {
    const dirs = this.resolveProfileDirs(instance);
    const env = this.buildEnv(instance, dirs);
    const binaryInput = instance.binaryPath.trim() || "agy";
    const resolved = resolveExecutablePath(binaryInput, env);
    const models = this.discoveredModels.get(instance.instanceId) ?? [...this.defaultModels];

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
            env,
            timeoutMs: 10_000,
            tracker: this.tracker,
          }),
          spawnAndCollect({
            command: helpSpec.command,
            args: helpSpec.args,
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

    return {
      status: "ready",
      version: cached.version,
      minVersion: this.minVersion,
      authLabel: instance.authMethod === "gemini-api-key" ? "Gemini API 키" : "Google 계정",
      statusMessage: null,
      cliLoginHint: "agy acp --login",
      models,
    };
  }

  async startLogin(ctx: LoginFlowContext): Promise<ActiveLoginHandle> {
    const dirs = this.resolveProfileDirs(ctx.instance);
    fs.mkdirSync(dirs.geminiDir, { recursive: true });
    fs.mkdirSync(dirs.appDataDir, { recursive: true });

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
        dirs.appDataDir,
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
    fs.mkdirSync(dirs.geminiDir, { recursive: true });
    fs.mkdirSync(dirs.appDataDir, { recursive: true });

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
        dirs.appDataDir,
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
        )) as {
          sessionId?: string;
          models?: { availableModels?: Array<{ modelId?: string; name?: string }>; currentModelId?: string };
        };

        sessionId = sessionRes.sessionId ?? null;
        if (!sessionId) {
          throw new Error("Antigravity ACP 세션을 생성하지 못했습니다.");
        }

        // 실제 런타임이 반환한 모델 목록을 캐시에 저장해 다음 조회에 반영합니다.
        const available = sessionRes.models?.availableModels;
        if (Array.isArray(available) && available.length > 0) {
          const mapped = available
            .map((m): LocalProviderModelOption | null => {
              if (!m.modelId) return null;
              return {
                id: m.modelId,
                name: m.name || m.modelId,
                isDefault: m.modelId === sessionRes.models?.currentModelId,
                isCustom: false,
                hidden: false,
                favorite: false,
                thinkingLevels: AGY_THINKING_LEVELS,
                defaultThinking: "medium",
              };
            })
            .filter((m): m is LocalProviderModelOption => m !== null);
          if (mapped.length > 0) {
            this.discoveredModels.set(instance.instanceId, mapped);
          }
        }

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
              { sessionId, configId: "thinking_level", value: request.thinkingLevel },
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
