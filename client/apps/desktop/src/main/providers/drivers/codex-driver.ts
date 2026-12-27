import fs from "node:fs";
import os from "node:os";
import type {
  LocalProviderLoginState,
  LocalProviderModelOption,
  LocalProviderThinkingLevel,
  LocalProviderToolCallSummary,
} from "@cowork/desktop-contract";
import { resolveSpawnSpec } from "../../process/command-resolver.js";
import { buildSanitizedChildEnv } from "../../process/env-sanitizer.js";
import { spawnAndCollect } from "../../process/safe-spawn.js";
import type { ProcessTreeTracker } from "../../process/windows-job.js";
import type { StoredProviderInstance } from "../provider-store.js";
import { CodexAppServerPool, spawnCodexAppServerClient } from "./codex-app-server.js";
import {
  formatHistoryPrefix,
  truncatePreview,
  type ActiveLoginHandle,
  type LocalProviderDriver,
  type LoginFlowContext,
  type ProviderProbeResult,
  type RunTurnContext,
} from "./driver-types.js";

const VERSION_PATTERN = /(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/;

const CODEX_DEFAULT_THINKING: LocalProviderThinkingLevel[] = [
  "low",
  "medium",
  "high",
  "xhigh",
];

export const CODEX_DEFAULT_MODELS: ReadonlyArray<LocalProviderModelOption> = [
  {
    id: "gpt-5.3-codex",
    name: "GPT-5.3 Codex",
    isDefault: true,
    isCustom: false,
    hidden: false,
    favorite: false,
    thinkingLevels: CODEX_DEFAULT_THINKING,
    defaultThinking: "medium",
  },
  {
    id: "gpt-5-codex",
    name: "GPT-5 Codex",
    isDefault: false,
    isCustom: false,
    hidden: false,
    favorite: false,
    thinkingLevels: CODEX_DEFAULT_THINKING,
    defaultThinking: "medium",
  },
  {
    id: "o4-mini",
    name: "o4-mini",
    isDefault: false,
    isCustom: false,
    hidden: false,
    favorite: false,
    thinkingLevels: ["low", "medium", "high"],
    defaultThinking: "medium",
  },
];

function parseThinkingLevels(raw: unknown): LocalProviderThinkingLevel[] {
  if (!Array.isArray(raw)) return CODEX_DEFAULT_THINKING;
  const allowed = new Set<LocalProviderThinkingLevel>(["off", "low", "medium", "high", "xhigh"]);
  const found: LocalProviderThinkingLevel[] = [];
  for (const item of raw) {
    const val =
      typeof item === "string"
        ? item
        : item && typeof item === "object" && "reasoningEffort" in item
          ? String((item as { reasoningEffort?: unknown }).reasoningEffort ?? "")
          : "";
    if (allowed.has(val as LocalProviderThinkingLevel)) {
      found.push(val as LocalProviderThinkingLevel);
    }
  }
  return found.length > 0 ? found : CODEX_DEFAULT_THINKING;
}

export class CodexProviderDriver implements LocalProviderDriver {
  readonly kind = "codex" as const;
  readonly minVersion = null;
  readonly defaultModels = CODEX_DEFAULT_MODELS;
  private readonly tracker: ProcessTreeTracker;
  private readonly pool: CodexAppServerPool;

  constructor(tracker: ProcessTreeTracker) {
    this.tracker = tracker;
    this.pool = new CodexAppServerPool(tracker);
  }

  async probe(instance: StoredProviderInstance): Promise<ProviderProbeResult> {
    const baseEnv = buildSanitizedChildEnv(process.env, { overrides: instance.env });
    const binaryInput = instance.binaryPath.trim() || "codex";
    const versionSpec = resolveSpawnSpec(binaryInput, ["--version"], baseEnv);

    if (!versionSpec) {
      return {
        status: "not_installed",
        version: null,
        minVersion: this.minVersion,
        authLabel: null,
        statusMessage: "Codex CLI를 찾을 수 없습니다. 설치 후 다시 확인해 주세요.",
        cliLoginHint: "npm install -g @openai/codex",
        models: [...this.defaultModels],
      };
    }

    try {
      const versionRes = await spawnAndCollect({
        command: versionSpec.command,
        args: versionSpec.args,
        windowsVerbatimArguments: versionSpec.windowsVerbatimArguments,
        env: baseEnv,
        timeoutMs: 10_000,
        tracker: this.tracker,
      });
      const versionMatch = VERSION_PATTERN.exec(`${versionRes.stdout}\n${versionRes.stderr}`);
      const version = versionMatch?.[1] ?? null;

      const helpSpec = resolveSpawnSpec(binaryInput, ["app-server", "--help"], baseEnv);
      if (helpSpec) {
        const helpRes = await spawnAndCollect({
          command: helpSpec.command,
          args: helpSpec.args,
          windowsVerbatimArguments: helpSpec.windowsVerbatimArguments,
          env: baseEnv,
          timeoutMs: 10_000,
          tracker: this.tracker,
        });
        if (helpRes.exitCode !== 0) {
          return {
            status: "outdated",
            version,
            minVersion: null,
            authLabel: null,
            statusMessage: "설치된 Codex CLI가 app-server 모드를 지원하지 않습니다. 업데이트해 주세요.",
            cliLoginHint: "npm install -g @openai/codex@latest",
            models: [...this.defaultModels],
          };
        }
      }

      const probeResult = await this.pool.withClient(instance, async (client) => {
        const account = (await client.request("account/read", { refreshToken: false }, 15_000)) as {
          account?: { type?: string; email?: string; planType?: string } | null;
          requiresOpenaiAuth?: boolean;
        };

        let models: LocalProviderModelOption[] = [...this.defaultModels];
        try {
          const modelList = (await client.request("model/list", { includeHidden: false }, 10_000)) as {
            data?: Array<{
              id?: string;
              model?: string;
              displayName?: string;
              isDefault?: boolean;
              supportedReasoningEfforts?: unknown;
              defaultReasoningEffort?: string;
            }>;
          };
          if (Array.isArray(modelList.data) && modelList.data.length > 0) {
            models = modelList.data
              .map((entry, idx): LocalProviderModelOption | null => {
                const id = entry.id || entry.model;
                if (!id) return null;
                const thinkingLevels = parseThinkingLevels(entry.supportedReasoningEfforts);
                return {
                  id,
                  name: entry.displayName || id,
                  isDefault: Boolean(entry.isDefault ?? idx === 0),
                  isCustom: false,
                  hidden: false,
                  favorite: false,
                  thinkingLevels,
                  defaultThinking: thinkingLevels.includes(
                    entry.defaultReasoningEffort as LocalProviderThinkingLevel,
                  )
                    ? (entry.defaultReasoningEffort as LocalProviderThinkingLevel)
                    : thinkingLevels[0] ?? null,
                };
              })
              .filter((m): m is LocalProviderModelOption => m !== null);
          }
        } catch {
          // 모델 목록 조회 실패는 기본 카탈로그로 폴백합니다.
        }

        return { account, models };
      });

      const signedIn = Boolean(probeResult.account.account);
      if (!signedIn && probeResult.account.requiresOpenaiAuth !== false) {
        return {
          status: "unauthenticated",
          version,
          minVersion: this.minVersion,
          authLabel: null,
          statusMessage: "Codex에 로그인되어 있지 않습니다.",
          cliLoginHint: "codex login",
          models: probeResult.models,
        };
      }

      const authLabel =
        probeResult.account.account?.type === "apiKey"
          ? "API 키 인증"
          : probeResult.account.account?.planType
            ? `ChatGPT ${probeResult.account.account.planType}`
            : "인증됨";

      return {
        status: "ready",
        version,
        minVersion: this.minVersion,
        authLabel,
        statusMessage: null,
        cliLoginHint: "codex login",
        models: probeResult.models,
      };
    } catch (err) {
      return {
        status: "error",
        version: null,
        minVersion: this.minVersion,
        authLabel: null,
        statusMessage: err instanceof Error ? err.message : "Codex 상태 점검 중 오류가 발생했습니다.",
        cliLoginHint: "codex login",
        models: [...this.defaultModels],
      };
    }
  }

  async startLogin(ctx: LoginFlowContext): Promise<ActiveLoginHandle> {
    let settled = false;
    let activeLoginId: string | null = null;
    let currentState: LocalProviderLoginState = {
      instanceId: ctx.instance.instanceId,
      flowId: ctx.flowId,
      phase: "starting",
      authorizationUrl: null,
      userCode: null,
      promptLabel: null,
      message: "Codex 로그인 세션을 시작하고 있습니다...",
    };

    const emitState = (next: LocalProviderLoginState) => {
      currentState = next;
      ctx.onState(next);
    };
    emitState(currentState);

    let activeClient: Awaited<ReturnType<typeof spawnCodexAppServerClient>>["client"];
    try {
      const spawned = await spawnCodexAppServerClient({
        instance: ctx.instance,
        tracker: this.tracker,
      });
      activeClient = spawned.client;
    } catch (err) {
      emitState({
        instanceId: ctx.instance.instanceId,
        flowId: ctx.flowId,
        phase: "failed",
        authorizationUrl: null,
        userCode: null,
        promptLabel: null,
        message: err instanceof Error ? err.message : "Codex app-server를 시작하지 못했습니다.",
      });
      return {
        submitInput: async () => currentState,
        cancel: async () => undefined,
      };
    }

    if (ctx.method === "apiKey") {
      const finishWithKey = async (apiKey: string) => {
        try {
          emitState({
            ...currentState,
            phase: "verifying",
            message: "OpenAI API 키를 확인하고 있습니다...",
          });
          await activeClient.request("account/login/start", { type: "apiKey", apiKey }, 20_000);
          await activeClient.request("account/read", { refreshToken: false }, 15_000);
          settled = true;
          await activeClient.close();
          await ctx.onAuthenticated();
          emitState({
            instanceId: ctx.instance.instanceId,
            flowId: ctx.flowId,
            phase: "completed",
            authorizationUrl: null,
            userCode: null,
            promptLabel: null,
            message: "Codex API 키 인증이 완료되었습니다.",
          });
        } catch (err) {
          settled = true;
          await activeClient.close();
          emitState({
            instanceId: ctx.instance.instanceId,
            flowId: ctx.flowId,
            phase: "failed",
            authorizationUrl: null,
            userCode: null,
            promptLabel: null,
            message: err instanceof Error ? err.message : "API 키 인증에 실패했습니다.",
          });
        }
      };

      if (ctx.apiKey) {
        void finishWithKey(ctx.apiKey);
      } else {
        emitState({
          instanceId: ctx.instance.instanceId,
          flowId: ctx.flowId,
          phase: "waiting_code",
          authorizationUrl: null,
          userCode: null,
          promptLabel: "OpenAI API 키 입력",
          message: "사용할 OpenAI API 키를 입력해 주세요.",
        });
      }

      return {
        submitInput: async (value: string) => {
          if (!settled) {
            await finishWithKey(value.trim());
          }
          return currentState;
        },
        cancel: async () => {
          if (settled) return;
          settled = true;
          await activeClient.close();
          emitState({
            instanceId: ctx.instance.instanceId,
            flowId: ctx.flowId,
            phase: "cancelled",
            authorizationUrl: null,
            userCode: null,
            promptLabel: null,
            message: "로그인이 취소되었습니다.",
          });
        },
      };
    }

    // ChatGPT OAuth 로그인 플로우 (`account/login/start` + `account/login/completed`)
    const unsub = activeClient.onNotification((method, params) => {
      if (settled || method !== "account/login/completed") return;
      const payload = params as { loginId?: string; success?: boolean; error?: string | null };
      if (activeLoginId && payload.loginId && payload.loginId !== activeLoginId) return;
      settled = true;
      unsub();
      if (payload.success) {
        emitState({
          instanceId: ctx.instance.instanceId,
          flowId: ctx.flowId,
          phase: "verifying",
          authorizationUrl: null,
          userCode: null,
          promptLabel: null,
          message: "로그인 상태를 확인하고 있습니다...",
        });
        void (async () => {
          try {
            await activeClient.request("account/read", { refreshToken: false }, 15_000);
            await ctx.onAuthenticated();
            emitState({
              instanceId: ctx.instance.instanceId,
              flowId: ctx.flowId,
              phase: "completed",
              authorizationUrl: null,
              userCode: null,
              promptLabel: null,
              message: "Codex 로그인이 완료되었습니다.",
            });
          } finally {
            await activeClient.close();
          }
        })();
      } else {
        void activeClient.close();
        emitState({
          instanceId: ctx.instance.instanceId,
          flowId: ctx.flowId,
          phase: "failed",
          authorizationUrl: null,
          userCode: null,
          promptLabel: null,
          message: payload.error || "Codex ChatGPT 로그인에 실패했습니다.",
        });
      }
    });

    try {
      const started = (await activeClient.request(
        "account/login/start",
        { type: "chatgpt" },
        20_000,
      )) as {
        type?: string;
        loginId?: string;
        authUrl?: string;
        verificationUrl?: string;
        userCode?: string;
      };
      activeLoginId = started.loginId ?? null;
      const url = started.authUrl || started.verificationUrl || null;
      emitState({
        instanceId: ctx.instance.instanceId,
        flowId: ctx.flowId,
        phase: "waiting_browser",
        authorizationUrl: url,
        userCode: started.userCode ?? null,
        promptLabel: null,
        message: "브라우저에서 ChatGPT 로그인을 완료해 주세요.",
      });
    } catch (err) {
      settled = true;
      unsub();
      await activeClient.close();
      emitState({
        instanceId: ctx.instance.instanceId,
        flowId: ctx.flowId,
        phase: "failed",
        authorizationUrl: null,
        userCode: null,
        promptLabel: null,
        message: err instanceof Error ? err.message : "Codex 로그인을 시작하지 못했습니다.",
      });
    }

    return {
      submitInput: async () => currentState,
      cancel: async () => {
        if (settled) return;
        settled = true;
        unsub();
        if (activeLoginId) {
          await activeClient.request("account/login/cancel", { loginId: activeLoginId }, 3_000).catch(() => undefined);
        }
        await activeClient.close();
        emitState({
          instanceId: ctx.instance.instanceId,
          flowId: ctx.flowId,
          phase: "cancelled",
          authorizationUrl: null,
          userCode: null,
          promptLabel: null,
          message: "로그인이 취소되었습니다.",
        });
      },
    };
  }

  async runTurn(ctx: RunTurnContext): Promise<void> {
    const { instance, request, signal, approvalGate, emit } = ctx;
    const cwd = request.cwd?.trim() && fs.existsSync(request.cwd) ? request.cwd : os.homedir();
    const promptText = `${formatHistoryPrefix(request.history)}${request.prompt}`;

    emit({
      type: "started",
      runId: request.runId,
      instanceId: instance.instanceId,
      modelId: request.modelId,
      roomId: request.roomId ?? null,
    });

    try {
      await this.pool.withClient(instance, async (client) => {
        const toolCalls = new Map<string, LocalProviderToolCallSummary>();
        let streamedText = "";
        let activeThreadId: string | null = null;
        let activeTurnId: string | null = null;
        let finished = false;

        let resolveDone!: () => void;
        const donePromise = new Promise<void>((resolve) => {
          resolveDone = resolve;
        });

        client.setServerRequestHandler(async (method, params) => {
          if (method.includes("requestApproval") || method.includes("approval")) {
            const p = (params ?? {}) as Record<string, unknown>;
            const decision = await approvalGate.requestApproval({
              runId: request.runId,
              toolName: method,
              title: "Codex 작업 승인 요청",
              summary: typeof p.reason === "string" ? p.reason : "명령 또는 파일 변경을 승인하시겠습니까?",
              inputPreview: truncatePreview(params),
              allowSession: true,
              signal,
            });
            return {
              decision:
                decision === "approve_session"
                  ? "acceptForSession"
                  : decision === "approve"
                    ? "accept"
                    : "decline",
            };
          }
          return { decision: "decline" };
        });

        const unsub = client.onNotification((method, params) => {
          const p = (params ?? {}) as Record<string, unknown>;
          if (method === "item/agentMessage/delta") {
            const delta = typeof p.delta === "string" ? p.delta : "";
            if (delta) {
              streamedText += delta;
              emit({ type: "delta", runId: request.runId, text: delta });
            }
            return;
          }

          if (method === "item/reasoning/summaryTextDelta" || method === "item/reasoning/textDelta") {
            const delta = typeof p.delta === "string" ? p.delta : "";
            if (delta) {
              emit({ type: "reasoning", runId: request.runId, text: delta });
            }
            return;
          }

          if (method === "item/started" || method === "item/completed") {
            const item = (p.item ?? {}) as Record<string, unknown>;
            const itemType = String(item.type ?? "");
            if (itemType === "agentMessage" || itemType === "userMessage" || itemType === "reasoning") {
              return;
            }
            const callId = typeof item.id === "string" ? item.id : `codex-${toolCalls.size + 1}`;
            const status =
              method === "item/started"
                ? "running"
                : item.status === "failed"
                  ? "failed"
                  : "completed";
            const summary: LocalProviderToolCallSummary = {
              callId,
              toolName: itemType || "tool",
              status,
              inputPreview: item.command ? truncatePreview(item.command) : undefined,
              outputPreview: item.aggregatedOutput ? truncatePreview(item.aggregatedOutput) : undefined,
            };
            toolCalls.set(callId, summary);
            emit({ type: "tool_call", runId: request.runId, toolCall: summary });
            return;
          }

          if (method === "turn/completed") {
            if (finished) return;
            finished = true;
            const turn = (p.turn ?? {}) as { status?: string; error?: { message?: string } };
            if (signal.aborted || turn.status === "interrupted") {
              emit({ type: "cancelled", runId: request.runId });
            } else if (turn.status === "failed") {
              emit({
                type: "error",
                runId: request.runId,
                message: turn.error?.message || "Codex 턴 실행이 실패했습니다.",
              });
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
            resolveDone();
          }
        });

        const onAbort = () => {
          if (activeThreadId && activeTurnId) {
            void client
              .request("turn/interrupt", { threadId: activeThreadId, turnId: activeTurnId }, 3_000)
              .catch(() => client.close());
          } else {
            void client.close();
          }
          if (!finished) {
            finished = true;
            emit({ type: "cancelled", runId: request.runId });
            resolveDone();
          }
        };
        signal.addEventListener("abort", onAbort, { once: true });

        try {
          const threadRes = (await client.request(
            "thread/start",
            {
              cwd,
              model: request.modelId,
              ...(request.systemPrompt ? { baseInstructions: request.systemPrompt } : {}),
            },
            20_000,
          )) as { thread?: { id?: string } };
          activeThreadId = threadRes.thread?.id ?? null;
          if (!activeThreadId) {
            throw new Error("Codex 스레드를 시작하지 못했습니다.");
          }

          const effort =
            request.thinkingLevel && request.thinkingLevel !== "off"
              ? request.thinkingLevel
              : undefined;

          const turnRes = (await client.request(
            "turn/start",
            {
              threadId: activeThreadId,
              input: [{ type: "text", text: promptText }],
              model: request.modelId,
              ...(effort ? { effort } : {}),
            },
            20_000,
          )) as { turn?: { id?: string } };
          activeTurnId = turnRes.turn?.id ?? null;

          await donePromise;
        } finally {
          signal.removeEventListener("abort", onAbort);
          unsub();
          client.setServerRequestHandler(null);
        }
      });
    } catch (err) {
      if (signal.aborted) {
        emit({ type: "cancelled", runId: request.runId });
      } else {
        emit({
          type: "error",
          runId: request.runId,
          message: err instanceof Error ? err.message : "Codex 턴 실행 중 오류가 발생했습니다.",
        });
      }
    }
  }

  async prepareForUpdate(): Promise<void> {
    await this.pool.evict();
  }

  async dispose(): Promise<void> {
    await this.pool.dispose();
  }
}
