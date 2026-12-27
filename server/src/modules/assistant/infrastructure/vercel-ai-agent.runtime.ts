import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { Injectable } from "@nestjs/common";
import {
  jsonSchema,
  stepCountIs,
  streamText,
  tool,
  type JSONSchema7,
  type LanguageModel,
  type ModelMessage,
  type ToolSet,
} from "ai";
import type {
  AgentLlmConfig,
  AgentRuntimePort,
  AgentRuntimeTool,
  AgentStreamEvent,
  AgentTurnRequest,
} from "../domain/agent-runtime.port";
import { ContextBudgetPolicy } from "../domain/context-budget.policy";

/**
 * AgentRuntimePort의 기본 구현체(Vercel AI SDK v7).
 * 4종 프로바이더(OpenAI · Anthropic · Google · OpenAI 호환)와 prepareStep 루프 중간 축약을 지원합니다.
 */
@Injectable()
export class VercelAiAgentRuntime implements AgentRuntimePort {
  async *streamTurn(request: AgentTurnRequest): AsyncIterable<AgentStreamEvent> {
    if (!request.llm) {
      throw new Error("내장 에이전트 런타임 실행에는 LLM 설정이 필요합니다.");
    }
    const model = VercelAiAgentRuntime.createLanguageModel(request.llm);
    const maxOutputChars = request.maxToolOutputChars ?? ContextBudgetPolicy.MAX_TOOL_OUTPUT_CHARS;

    const toolSourceByName = new Map<string, "core" | "mcp">();
    const aiTools: ToolSet = {};
    for (const def of request.tools) {
      toolSourceByName.set(def.name, def.source);
      aiTools[def.name] = VercelAiAgentRuntime.toAiTool(def);
    }

    const result = streamText({
      model,
      instructions: request.instructions,
      messages: request.messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
      tools: aiTools,
      stopWhen: stepCountIs(request.maxSteps ?? 6),
      abortSignal: request.abortSignal,
      prepareStep: ({ messages }) => ({
        messages: VercelAiAgentRuntime.compactToolMessages(messages, maxOutputChars),
      }),
    });

    for await (const part of result.fullStream) {
      if (part.type === "text-delta") {
        yield { type: "text-delta", text: part.text };
      } else if (part.type === "tool-call") {
        const source = toolSourceByName.get(part.toolName) ?? "core";
        const args = VercelAiAgentRuntime.toRecord(part.input);
        yield {
          type: "tool-call",
          callId: part.toolCallId,
          toolName: part.toolName,
          source,
          args,
        };
      } else if (part.type === "tool-result") {
        const source = toolSourceByName.get(part.toolName) ?? "core";
        const output = part.output;
        if (VercelAiAgentRuntime.isApprovalRequiredOutput(output)) {
          yield {
            type: "tool-result",
            callId: part.toolCallId,
            toolName: part.toolName,
            source,
            resultPreview: String(output.message ?? "승인 대기 카드가 생성되었습니다."),
            status: "approval_required",
            approvalId: String(output.approvalId),
          };
        } else {
          yield {
            type: "tool-result",
            callId: part.toolCallId,
            toolName: part.toolName,
            source,
            resultPreview: ContextBudgetPolicy.compactToolOutput(output, 420),
            status: "ok",
          };
        }
      } else if (part.type === "tool-error") {
        const source = toolSourceByName.get(part.toolName) ?? "core";
        const errText =
          part.error instanceof Error ? part.error.message : String(part.error ?? "도구 실행 오류");
        yield {
          type: "tool-result",
          callId: part.toolCallId,
          toolName: part.toolName,
          source,
          resultPreview: errText.slice(0, 420),
          status: "error",
        };
      } else if (part.type === "error") {
        const err = part.error;
        throw err instanceof Error ? err : new Error(String(err ?? "LLM 스트림 오류"));
      } else if (part.type === "finish") {
        const usageRaw = part.totalUsage;
        const inputTokens =
          typeof usageRaw?.inputTokens === "number" && Number.isFinite(usageRaw.inputTokens)
            ? usageRaw.inputTokens
            : 0;
        const outputTokens =
          typeof usageRaw?.outputTokens === "number" && Number.isFinite(usageRaw.outputTokens)
            ? usageRaw.outputTokens
            : 0;
        yield {
          type: "finish",
          finishReason: String(part.finishReason ?? "stop"),
          usage: inputTokens > 0 || outputTokens > 0 ? { inputTokens, outputTokens } : undefined,
        };
      }
    }
  }

  private static createLanguageModel(llm: AgentLlmConfig): LanguageModel {
    if (llm.providerType === "openai") {
      const provider = createOpenAI({
        apiKey: llm.apiKey,
        baseURL: llm.baseUrl || undefined,
      });
      return provider(llm.model);
    }

    if (llm.providerType === "anthropic") {
      const provider = createAnthropic({
        apiKey: llm.apiKey,
        baseURL: llm.baseUrl || undefined,
      });
      return provider(llm.model);
    }

    if (llm.providerType === "google") {
      const provider = createGoogle({
        apiKey: llm.apiKey,
        baseURL: llm.baseUrl || undefined,
      });
      return provider(llm.model);
    }

    const compat = createOpenAICompatible({
      name: "cowork-openai-compatible",
      apiKey: llm.apiKey,
      baseURL: llm.baseUrl || "https://api.openai.com/v1",
    });
    return compat.chatModel(llm.model);
  }

  private static toAiTool(def: AgentRuntimeTool) {
    return tool({
      description: def.description,
      inputSchema: jsonSchema<Record<string, unknown>>(def.inputJsonSchema as JSONSchema7),
      execute: async (input) => def.execute(VercelAiAgentRuntime.toRecord(input)),
    });
  }

  private static compactToolMessages(
    messages: Array<ModelMessage>,
    maxChars: number,
  ): Array<ModelMessage> {
    return messages.map((msg) => {
      if (msg.role !== "tool" || !Array.isArray(msg.content)) {
        return msg;
      }
      const nextContent = msg.content.map((part) => {
        if (part.type !== "tool-result") return part;
        const output = part.output;
        if (output && typeof output === "object" && "value" in output) {
          const serialized =
            typeof output.value === "string" ? output.value : JSON.stringify(output.value);
          if (serialized && serialized.length > maxChars) {
            return {
              ...part,
              output: {
                type: "text" as const,
                value: ContextBudgetPolicy.compactToolOutput(serialized, maxChars),
              },
            };
          }
        }
        return part;
      });
      return { ...msg, content: nextContent };
    });
  }

  private static toRecord(value: unknown): Record<string, unknown> {
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
    return {};
  }

  private static isApprovalRequiredOutput(
    value: unknown,
  ): value is { __coworkApprovalRequired: true; approvalId: string; message?: string } {
    return (
      typeof value === "object" &&
      value !== null &&
      "__coworkApprovalRequired" in value &&
      (value as Record<string, unknown>).__coworkApprovalRequired === true &&
      typeof (value as Record<string, unknown>).approvalId === "string"
    );
  }
}
