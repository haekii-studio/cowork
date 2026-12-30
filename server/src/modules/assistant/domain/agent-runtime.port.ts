import type { AgentEngine, AgentThinkingLevel, LlmProviderType } from "../assistant.facade";

export interface AgentLlmConfig {
  providerType: LlmProviderType;
  model: string;
  apiKey: string;
  baseUrl?: string | null;
}

export interface AgentExternalWorkerConfig {
  engine: Exclude<AgentEngine, "builtin">;
  endpoint: string;
  bearerToken?: string | null;
}

export interface AgentConversationMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AgentRuntimeTool {
  name: string;
  rawName?: string;
  isWrite?: boolean;
  targetCanonicalKey?: string;
  description: string;
  source: "core" | "mcp";
  inputJsonSchema: Record<string, unknown>;
  execute(args: Record<string, unknown>): Promise<unknown>;
}

export type AgentStreamEvent =
  | { type: "text-delta"; text: string }
  | {
      type: "tool-call";
      callId: string;
      toolName: string;
      source: "core" | "mcp";
      args: Record<string, unknown>;
    }
  | {
      type: "tool-result";
      callId: string;
      toolName: string;
      source: "core" | "mcp";
      resultPreview: string;
      status: "ok" | "approval_required" | "error";
      approvalId?: string;
    }
  | {
      type: "finish";
      finishReason: string;
      usage?: { inputTokens: number; outputTokens: number };
    };

export interface AgentTurnRequest {
  llm: AgentLlmConfig | null;
  externalWorker?: AgentExternalWorkerConfig | null;
  thinkingLevel?: AgentThinkingLevel;
  instructions: string;
  messages: ReadonlyArray<AgentConversationMessage>;
  tools: ReadonlyArray<AgentRuntimeTool>;
  maxSteps?: number;
  maxToolOutputChars?: number;
  abortSignal?: AbortSignal;
}

/**
 * 프로바이더 중립 내부 에이전트 런타임 포트.
 * 기본 구현체는 Vercel AI SDK 어댑터이며, 외부 ACP 워커(Pi · Hermes · Claude Code · Codex 등) 어댑터로 라우팅할 수 있습니다.
 */
export interface AgentRuntimePort {
  streamTurn(request: AgentTurnRequest): AsyncIterable<AgentStreamEvent>;
}

export const AGENT_RUNTIME_PORT = Symbol("AGENT_RUNTIME_PORT");
