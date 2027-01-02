import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import type {
  LocalProviderLoginState,
  LocalProviderModelOption,
  LocalProviderThinkingLevel,
  LocalProviderToolCallSummary,
} from "@fellow/desktop-contract";
import { resolveClaudeExecutablePath } from "../../process/command-resolver.js";
import { buildSanitizedChildEnv, tokenizeCliArgs } from "../../process/env-sanitizer.js";
import { spawnAndCollect } from "../../process/safe-spawn.js";
import { withSerializedSpawn } from "../../process/spawn-serializer.js";
import type { ProcessTreeTracker } from "../../process/windows-job.js";
import type { StoredProviderInstance } from "../provider-store.js";
import { resolveHomeDir } from "./codex-shadow-home.js";
import {
  formatHistoryPrefix,
  truncatePreview,
  type ActiveLoginHandle,
  type LocalProviderDriver,
  type LoginFlowContext,
  type ProviderProbeResult,
  type RunTurnContext,
} from "./driver-types.js";

const CLAUDE_STRIPPED_ENV_KEYS = [
  "CLAUDECODE",
  "CLAUDE_CODE_SESSION_ID",
  "CLAUDE_CODE_HOST_SESSION_ID",
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_SESSION_ATTENDED",
  "CLAUDE_CODE_MESSAGING_SOCKET",
  "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_CODE_EXECPATH",
  "CLAUDE_CODE_DESKTOP_APP_VERSION",
  "CLAUDE_EFFORT",
  "CLAUDE_PID",
  "CLAUDE_AGENT_SDK_VERSION",
  "FORCE_CODE_TERMINAL",
] as const;

const CLAUDE_SIGN_IN_HOSTS = /(?:^|\.)(?:claude\.ai|claude\.com|anthropic\.com)$/i;
const URL_IN_TEXT_PATTERN = /https:\/\/[^\s"'<>]+/g;
const VERSION_PATTERN = /(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/;

function parseExtraArgsMap(tokens: ReadonlyArray<string>): Record<string, string | null> {
  const map: Record<string, string | null> = {};
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (!token.startsWith("--")) continue;
    const eqIdx = token.indexOf("=");
    if (eqIdx > 2) {
      map[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
      continue;
    }
    const next = tokens[i + 1];
    if (next && !next.startsWith("-")) {
      map[token.slice(2)] = next;
      i += 1;
    } else {
      map[token.slice(2)] = null;
    }
  }
  return map;
}

const DEFAULT_THINKING_LEVELS: LocalProviderThinkingLevel[] = ["low", "medium", "high", "xhigh"];

export const CLAUDE_DEFAULT_MODELS: ReadonlyArray<LocalProviderModelOption> = [
  {
    id: "claude-sonnet-4-5",
    name: "Claude Sonnet 4.5",
    isDefault: true,
    isCustom: false,
    hidden: false,
    favorite: false,
    thinkingLevels: DEFAULT_THINKING_LEVELS,
    defaultThinking: "medium",
  },
  {
    id: "claude-opus-4-5",
    name: "Claude Opus 4.5",
    isDefault: false,
    isCustom: false,
    hidden: false,
    favorite: false,
    thinkingLevels: DEFAULT_THINKING_LEVELS,
    defaultThinking: "high",
  },
  {
    id: "claude-haiku-4-5",
    name: "Claude Haiku 4.5",
    isDefault: false,
    isCustom: false,
    hidden: false,
    favorite: false,
    thinkingLevels: ["low", "medium", "high"],
    defaultThinking: "low",
  },
];

// CJS Main 번들에서 ESM 전용 @anthropic-ai/claude-agent-sdk를 안전하게 지연 로드합니다.
const runtimeImport = new Function("specifier", "return import(specifier)") as (
  specifier: string,
) => Promise<typeof import("@anthropic-ai/claude-agent-sdk")>;

function extractClaudeAuthUrl(text: string): string | null {
  const matches = text.match(URL_IN_TEXT_PATTERN);
  if (!matches) return null;
  for (const candidate of matches) {
    const cleaned = candidate.replace(/[).,;]+$/, "");
    try {
      const url = new URL(cleaned);
      if (
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        CLAUDE_SIGN_IN_HOSTS.test(url.hostname)
      ) {
        return cleaned;
      }
    } catch {
      // 잘못된 URL 조각은 건너뜁니다.
    }
  }
  return null;
}

function buildClaudeEnv(instance: StoredProviderInstance): Record<string, string> {
  const overrides: Record<string, string | undefined> = {
    ...instance.env,
    CLAUDE_CODE_ENTRYPOINT: "fellow-desktop",
  };
  // HOME을 변경하면 macOS 키체인 자격증명이 가려지므로 CLAUDE_CONFIG_DIR만 분리합니다.
  if (instance.homePath.trim().length > 0) {
    overrides.CLAUDE_CONFIG_DIR = resolveHomeDir(instance.homePath, ".claude");
  }
  return buildSanitizedChildEnv(process.env, {
    extraStripKeys: CLAUDE_STRIPPED_ENV_KEYS,
    overrides,
  });
}

function mapClaudeEffort(
  level: LocalProviderThinkingLevel | undefined,
): "low" | "medium" | "high" | "xhigh" | undefined {
  if (!level || level === "off") return undefined;
  return level;
}

export class ClaudeProviderDriver implements LocalProviderDriver {
  readonly kind = "claude" as const;
  readonly minVersion = null;
  readonly defaultModels = CLAUDE_DEFAULT_MODELS;
  private readonly tracker: ProcessTreeTracker;

  constructor(tracker: ProcessTreeTracker) {
    this.tracker = tracker;
  }

  async probe(instance: StoredProviderInstance): Promise<ProviderProbeResult> {
    const env = buildClaudeEnv(instance);
    const binaryInput = instance.binaryPath.trim() || "claude";
    const resolved = resolveClaudeExecutablePath(binaryInput, env);

    if (!resolved) {
      return {
        status: "not_installed",
        version: null,
        minVersion: this.minVersion,
        authLabel: null,
        statusMessage: "Claude Code CLI를 찾을 수 없습니다. 설치 후 다시 확인해 주세요.",
        cliLoginHint: "npm install -g @anthropic-ai/claude-code",
        models: [...this.defaultModels],
      };
    }

    const command = resolved.toLowerCase().endsWith(".js") ? process.execPath : resolved;
    const prefixArgs = resolved.toLowerCase().endsWith(".js") ? [resolved] : [];

    try {
      const versionRes = await spawnAndCollect({
        command,
        args: [...prefixArgs, "--version"],
        env,
        timeoutMs: 10_000,
        tracker: this.tracker,
      });
      const versionText = `${versionRes.stdout}\n${versionRes.stderr}`;
      const versionMatch = VERSION_PATTERN.exec(versionText);
      const version = versionMatch?.[1] ?? null;

      if (versionRes.exitCode !== 0 && !version) {
        return {
          status: "error",
          version: null,
          minVersion: this.minVersion,
          authLabel: null,
          statusMessage: versionRes.stderr.trim() || "Claude Code 버전 확인에 실패했습니다.",
          cliLoginHint: "claude auth login",
          models: [...this.defaultModels],
        };
      }

      const authRes = await spawnAndCollect({
        command,
        args: [...prefixArgs, "auth", "status", "--json"],
        env,
        timeoutMs: 15_000,
        tracker: this.tracker,
      });

      let loggedIn = false;
      let authLabel: string | null = null;
      let statusMessage: string | null = null;

      try {
        const parsed = JSON.parse(authRes.stdout.trim()) as {
          loggedIn?: boolean;
          authMethod?: string;
          subscriptionType?: string;
          email?: string;
        };
        loggedIn = Boolean(parsed.loggedIn);
        if (loggedIn) {
          authLabel = parsed.subscriptionType
            ? `Claude ${parsed.subscriptionType}`
            : parsed.authMethod === "api_key" || parsed.authMethod === "apiKey"
              ? "API 키 인증"
              : "인증됨";
        }
      } catch {
        // 환경변수 API 키가 있으면 status JSON 파싱 실패 시에도 사용 가능할 수 있습니다.
        if (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN) {
          loggedIn = true;
          authLabel = "API 키 인증";
        } else {
          statusMessage = "Claude 인증 상태를 확인하지 못했습니다.";
        }
      }

      const configDir = instance.homePath.trim()
        ? resolveHomeDir(instance.homePath, ".claude")
        : null;
      const loginHint = configDir
        ? `CLAUDE_CONFIG_DIR="${configDir}" claude auth login`
        : "claude auth login";

      if (!loggedIn) {
        return {
          status: "unauthenticated",
          version,
          minVersion: this.minVersion,
          authLabel: null,
          statusMessage: statusMessage ?? "Claude Code에 로그인되어 있지 않습니다.",
          cliLoginHint: loginHint,
          models: [...this.defaultModels],
        };
      }

      return {
        status: "ready",
        version,
        minVersion: this.minVersion,
        authLabel,
        statusMessage: null,
        cliLoginHint: loginHint,
        models: [...this.defaultModels],
      };
    } catch (err) {
      return {
        status: "error",
        version: null,
        minVersion: this.minVersion,
        authLabel: null,
        statusMessage:
          err instanceof Error ? err.message : "Claude Code 상태 점검 중 오류가 발생했습니다.",
        cliLoginHint: "claude auth login",
        models: [...this.defaultModels],
      };
    }
  }

  async startLogin(ctx: LoginFlowContext): Promise<ActiveLoginHandle> {
    const env = buildClaudeEnv(ctx.instance);
    const binaryInput = ctx.instance.binaryPath.trim() || "claude";
    const resolved = resolveClaudeExecutablePath(binaryInput, env);
    if (!resolved) {
      ctx.onState({
        instanceId: ctx.instance.instanceId,
        flowId: ctx.flowId,
        phase: "failed",
        authorizationUrl: null,
        userCode: null,
        promptLabel: null,
        message: "Claude Code CLI가 설치되어 있지 않습니다.",
      });
      return {
        submitInput: async () => ({
          instanceId: ctx.instance.instanceId,
          flowId: ctx.flowId,
          phase: "failed",
          authorizationUrl: null,
          userCode: null,
          promptLabel: null,
          message: "Claude Code CLI가 설치되어 있지 않습니다.",
        }),
        cancel: async () => undefined,
      };
    }

    const command = resolved.toLowerCase().endsWith(".js") ? process.execPath : resolved;
    const prefixArgs = resolved.toLowerCase().endsWith(".js") ? [resolved] : [];
    const args = [...prefixArgs, "auth", "login"];

    if (ctx.instance.homePath.trim()) {
      fs.mkdirSync(resolveHomeDir(ctx.instance.homePath, ".claude"), { recursive: true });
    }

    let capturedUrl: string | null = null;
    let settled = false;
    let cancelled = false;
    let currentState: LocalProviderLoginState = {
      instanceId: ctx.instance.instanceId,
      flowId: ctx.flowId,
      phase: "starting",
      authorizationUrl: null,
      userCode: null,
      promptLabel: null,
      message: "Claude 로그인 절차를 시작하고 있습니다...",
    };

    const emitState = (next: LocalProviderLoginState) => {
      currentState = next;
      ctx.onState(next);
    };
    emitState(currentState);

    const child = await withSerializedSpawn(() =>
      spawn(command, args, {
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
      const url = extractClaudeAuthUrl(text);
      if (url && url !== capturedUrl) {
        capturedUrl = url;
        emitState({
          instanceId: ctx.instance.instanceId,
          flowId: ctx.flowId,
          phase: process.platform === "win32" ? "waiting_code" : "waiting_browser",
          authorizationUrl: url,
          userCode: null,
          promptLabel:
            process.platform === "win32" ? "브라우저 인증 후 표시된 일회용 코드 붙여넣기" : null,
          message:
            process.platform === "win32"
              ? "브라우저에서 로그인한 뒤 표시된 인증 코드를 입력해 주세요."
              : "브라우저에서 Claude 로그인을 완료해 주세요.",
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
        emitState({
          instanceId: ctx.instance.instanceId,
          flowId: ctx.flowId,
          phase: "verifying",
          authorizationUrl: capturedUrl,
          userCode: null,
          promptLabel: null,
          message: "로그인 상태를 확인하고 있습니다...",
        });
        void ctx.onAuthenticated().then(() => {
          emitState({
            instanceId: ctx.instance.instanceId,
            flowId: ctx.flowId,
            phase: "completed",
            authorizationUrl: null,
            userCode: null,
            promptLabel: null,
            message: "Claude 로그인이 완료되었습니다.",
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
          message: `로그인 명령이 실패했습니다(exit=${code ?? "unknown"}). 터미널에서 claude auth login을 실행해 주세요.`,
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
            message: "인증 코드를 검증하고 있습니다...",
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
    const env = buildClaudeEnv(instance);
    const binaryInput = instance.binaryPath.trim() || "claude";
    const resolved = resolveClaudeExecutablePath(binaryInput, env);

    if (!resolved) {
      emit({
        type: "error",
        runId: request.runId,
        message: "Claude Code CLI를 찾을 수 없습니다. 설정에서 경로를 확인해 주세요.",
      });
      return;
    }

    const sdk = await runtimeImport("@anthropic-ai/claude-agent-sdk");
    const abortController = new AbortController();
    const onParentAbort = () => abortController.abort();
    signal.addEventListener("abort", onParentAbort, { once: true });

    const trackedPids: number[] = [];
    const toolCalls = new Map<string, LocalProviderToolCallSummary>();
    let streamedText = "";
    let sawPartialDelta = false;
    let approvedForSession = new Set<string>();

    const extraArgsMap = parseExtraArgsMap(tokenizeCliArgs(instance.launchArgs));
    const promptText = `${formatHistoryPrefix(request.history)}${request.prompt}`;
    const cwd = request.cwd?.trim() && fs.existsSync(request.cwd) ? request.cwd : os.homedir();

    emit({
      type: "started",
      runId: request.runId,
      instanceId: instance.instanceId,
      modelId: request.modelId,
      roomId: request.roomId ?? null,
    });

    try {
      const stream = sdk.query({
        prompt: promptText,
        options: {
          cwd,
          env,
          model: request.modelId,
          effort: mapClaudeEffort(request.thinkingLevel),
          systemPrompt: request.systemPrompt,
          pathToClaudeCodeExecutable: resolved,
          abortController,
          includePartialMessages: true,
          permissionMode: "default",
          ...(Object.keys(extraArgsMap).length > 0 ? { extraArgs: extraArgsMap } : {}),
          canUseTool: async (toolName, input, options) => {
            if (approvedForSession.has(toolName)) {
              return { behavior: "allow", updatedInput: input };
            }
            const decision = await approvalGate.requestApproval({
              runId: request.runId,
              toolName,
              title: `도구 실행 요청: ${toolName}`,
              summary: `${instance.label}이(가) ${toolName} 도구를 실행하려 합니다.`,
              inputPreview: truncatePreview(input),
              allowSession: true,
              signal: options.signal,
            });
            if (decision === "approve_session") {
              approvedForSession.add(toolName);
              return { behavior: "allow", updatedInput: input };
            }
            if (decision === "approve") {
              return { behavior: "allow", updatedInput: input };
            }
            return { behavior: "deny", message: "사용자가 도구 실행을 거절했습니다." };
          },
          onElicitation: async () => ({ action: "decline" }),
          spawnClaudeCodeProcess: (spawnOpts) => {
            const child = spawn(spawnOpts.command, spawnOpts.args, {
              cwd: spawnOpts.cwd ?? cwd,
              env: buildSanitizedChildEnv(spawnOpts.env, {
                extraStripKeys: CLAUDE_STRIPPED_ENV_KEYS,
              }),
              stdio: ["pipe", "pipe", "pipe"],
              windowsHide: true,
              detached: process.platform !== "win32",
            });
            if (child.pid) {
              trackedPids.push(child.pid);
              this.tracker.track(child.pid);
            }
            spawnOpts.signal?.addEventListener(
              "abort",
              () => {
                void this.tracker.terminate(child.pid);
              },
              { once: true },
            );
            return child;
          },
        },
      });

      for await (const message of stream) {
        if (signal.aborted) break;

        if (message.type === "stream_event") {
          const ev = message.event as {
            type?: string;
            delta?: { type?: string; text?: string; thinking?: string };
          };
          if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta" && ev.delta.text) {
            sawPartialDelta = true;
            streamedText += ev.delta.text;
            emit({ type: "delta", runId: request.runId, text: ev.delta.text });
          } else if (
            ev.type === "content_block_delta" &&
            ev.delta?.type === "thinking_delta" &&
            ev.delta.thinking
          ) {
            emit({ type: "reasoning", runId: request.runId, text: ev.delta.thinking });
          }
          continue;
        }

        if (message.type === "assistant") {
          const content = message.message?.content;
          if (Array.isArray(content)) {
            for (const rawBlock of content as unknown[]) {
              const block = rawBlock as Record<string, unknown>;
              if (block.type === "text" && typeof block.text === "string" && !sawPartialDelta) {
                streamedText += block.text;
                emit({ type: "delta", runId: request.runId, text: block.text });
              } else if (block.type === "tool_use" && typeof block.id === "string") {
                const call: LocalProviderToolCallSummary = {
                  callId: block.id,
                  toolName: typeof block.name === "string" ? block.name : "tool",
                  status: "running",
                  inputPreview: truncatePreview(block.input),
                };
                toolCalls.set(call.callId, call);
                emit({ type: "tool_call", runId: request.runId, toolCall: call });
              }
            }
          }
          continue;
        }

        if (message.type === "user") {
          const content = message.message?.content;
          if (Array.isArray(content)) {
            for (const rawBlock of content as unknown[]) {
              const block = rawBlock as Record<string, unknown>;
              if (block.type === "tool_result" && typeof block.tool_use_id === "string") {
                const existing = toolCalls.get(block.tool_use_id);
                if (existing) {
                  const updated: LocalProviderToolCallSummary = {
                    ...existing,
                    status: block.is_error ? "failed" : "completed",
                    outputPreview: truncatePreview(block.content),
                  };
                  toolCalls.set(updated.callId, updated);
                  emit({ type: "tool_call", runId: request.runId, toolCall: updated });
                }
              }
            }
          }
          continue;
        }

        if (message.type === "result") {
          if (message.subtype === "success") {
            const finalText = streamedText || message.result || "";
            if (!streamedText && message.result) {
              emit({ type: "delta", runId: request.runId, text: message.result });
            }
            emit({
              type: "completed",
              runId: request.runId,
              instanceId: instance.instanceId,
              modelId: request.modelId,
              text: finalText,
              toolCalls: [...toolCalls.values()],
            });
          } else {
            const errMsg =
              "errors" in message && Array.isArray(message.errors) && message.errors.length > 0
                ? message.errors.join("\n")
                : "Claude 실행이 오류로 종료되었습니다.";
            emit({ type: "error", runId: request.runId, message: errMsg });
          }
          return;
        }
      }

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
    } catch (err) {
      if (signal.aborted) {
        emit({ type: "cancelled", runId: request.runId });
      } else {
        emit({
          type: "error",
          runId: request.runId,
          message: err instanceof Error ? err.message : "Claude 턴 실행 중 오류가 발생했습니다.",
        });
      }
    } finally {
      signal.removeEventListener("abort", onParentAbort);
      approvedForSession = new Set();
      await Promise.all(trackedPids.map((pid) => this.tracker.terminate(pid)));
    }
  }

  async dispose(): Promise<void> {
    // 턴 단위 종료 시 프로세스 트리를 정리합니다.
  }
}
