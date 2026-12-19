import type { LlmProviderType } from "../assistant.facade";

export interface AgentLlmConfig {
  providerType: LlmProviderType;
  model: string;
  apiKey: string;
  baseUrl?: string | null;
}

export interface AgentConversationMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AgentRuntimeTool {
  name: string;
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
  llm: AgentLlmConfig;
  instructions: string;
  messages: ReadonlyArray<AgentConversationMessage>;
  tools: ReadonlyArray<AgentRuntimeTool>;
  maxSteps?: number;
  maxToolOutputChars?: number;
  abortSignal?: AbortSignal;
}

/**
 * 프로바이더 중립 내부 에이전트 런타임 포트.
 * 기본 구현체는 Vercel AI SDK 어댑터이며, 추후 Pi · Hermes 워커 어댑터로 교체·확장할 수 있습니다.
 */
export interface AgentRuntimePort {
  streamTurn(request: AgentTurnRequest): AsyncIterable<AgentStreamEvent>;
}

export const AGENT_RUNTIME_PORT = Symbol("AGENT_RUNTIME_PORT");
