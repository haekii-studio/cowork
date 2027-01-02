import { Injectable } from "@nestjs/common";
import {
  assertPublicHttpTarget,
  parseAndValidatePublicUrl,
} from "../../../shared/security/ssrf-guard";
import type {
  AgentRuntimePort,
  AgentStreamEvent,
  AgentTurnRequest,
} from "../domain/agent-runtime.port";
import { ContextBudgetPolicy } from "../domain/context-budget.policy";

/**
 * 외부 샌드박스 워커(Pi · Hermes Agent · Claude Code · Codex · 커스텀 ACP 엔드포인트)와
 * HTTP SSE(text/event-stream) 또는 단일 JSON 계약(fellow-acp-v1)으로 통신하는 어댑터입니다.
 */
@Injectable()
export class ExternalAcpAgentRuntime implements AgentRuntimePort {
  private static readonly PROTOCOL_VERSION = "fellow-acp-v1";
  private static readonly REQUEST_TIMEOUT_MS = 120_000;

  async *streamTurn(request: AgentTurnRequest): AsyncIterable<AgentStreamEvent> {
    const worker = request.externalWorker;
    if (!worker || !worker.endpoint.trim()) {
      throw new Error("외부 ACP 워커 엔드포인트가 설정되지 않았습니다.");
    }

    const endpointUrl = await ExternalAcpAgentRuntime.validateEndpoint(worker.endpoint);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "text/event-stream, application/json",
    };
    if (worker.bearerToken?.trim()) {
      headers.Authorization = `Bearer ${worker.bearerToken.trim()}`;
    }

    const maxToolOutputChars =
      request.maxToolOutputChars ?? ContextBudgetPolicy.MAX_TOOL_OUTPUT_CHARS;

    const timeoutSignal = AbortSignal.timeout(ExternalAcpAgentRuntime.REQUEST_TIMEOUT_MS);
    const signal = request.abortSignal
      ? AbortSignal.any([request.abortSignal, timeoutSignal])
      : timeoutSignal;

    // SSRF 방어를 위해 리다이렉트를 차단하고 호출자 취소 신호와 타임아웃을 결합합니다.
    const response = await fetch(endpointUrl, {
      method: "POST",
      headers,
      redirect: "error",
      signal,
      body: JSON.stringify({
        protocol: ExternalAcpAgentRuntime.PROTOCOL_VERSION,
        engine: worker.engine,
        instructions: request.instructions,
        messages: request.messages,
        tools: request.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          source: tool.source,
          inputJsonSchema: tool.inputJsonSchema,
        })),
        maxSteps: request.maxSteps ?? 6,
        maxToolOutputChars,
        thinkingLevel: request.thinkingLevel ?? "보통",
      }),
    });

    if (!response.ok) {
      const errorBody = await response.text().catch(() => "");
      throw new Error(
        `외부 ACP 워커(${worker.engine}) 응답 오류 (HTTP ${response.status})${errorBody ? `: ${errorBody.slice(0, 300)}` : ""}`,
      );
    }

    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    if (contentType.includes("text/event-stream")) {
      yield* ExternalAcpAgentRuntime.readSseEvents(response, maxToolOutputChars);
      return;
    }

    const payload = (await response.json()) as AcpJsonResponse;
    yield* ExternalAcpAgentRuntime.convertJsonResponse(payload, maxToolOutputChars);
  }

  private static async validateEndpoint(raw: string): Promise<string> {
    const parsed = parseAndValidatePublicUrl(raw);
    await assertPublicHttpTarget(parsed);
    return parsed.toString();
  }

  private static async *readSseEvents(
    response: Response,
    maxToolOutputChars: number,
  ): AsyncIterable<AgentStreamEvent> {
    if (!response.body) {
      yield { type: "finish", finishReason: "stop" };
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    let emittedFinish = false;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const blocks = buffer.split(/\r?\n\r?\n/);
        buffer = blocks.pop() ?? "";

        for (const block of blocks) {
          const parsed = ExternalAcpAgentRuntime.parseSseBlock(block, maxToolOutputChars);
          if (!parsed) continue;
          if (parsed.type === "finish") {
            emittedFinish = true;
          }
          yield parsed;
        }
      }

      if (buffer.trim()) {
        const tail = ExternalAcpAgentRuntime.parseSseBlock(buffer, maxToolOutputChars);
        if (tail) {
          if (tail.type === "finish") {
            emittedFinish = true;
          }
          yield tail;
        }
      }
    } finally {
      reader.releaseLock();
    }

    if (!emittedFinish) {
      yield { type: "finish", finishReason: "stop" };
    }
  }

  private static parseSseBlock(block: string, maxToolOutputChars: number): AgentStreamEvent | null {
    const lines = block.split(/\r?\n/);
    let eventName = "";
    const dataLines: string[] = [];

    for (const line of lines) {
      if (!line || line.startsWith(":")) continue;
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return null;
    const rawData = dataLines.join("\n");
    if (rawData === "[DONE]") {
      return { type: "finish", finishReason: "stop" };
    }

    const parsed = JSON.parse(rawData) as Record<string, unknown>;
    const type = String(parsed.type ?? eventName).trim();

    if (type === "text-delta") {
      return { type: "text-delta", text: String(parsed.text ?? "") };
    }
    if (type === "tool-call") {
      return {
        type: "tool-call",
        callId: String(parsed.callId ?? "acp-call"),
        toolName: String(parsed.toolName ?? "unknown"),
        source: parsed.source === "mcp" ? "mcp" : "core",
        args: ExternalAcpAgentRuntime.toRecord(parsed.args),
      };
    }
    if (type === "tool-result") {
      const status =
        parsed.status === "error" || parsed.status === "approval_required" ? parsed.status : "ok";
      return {
        type: "tool-result",
        callId: String(parsed.callId ?? "acp-call"),
        toolName: String(parsed.toolName ?? "unknown"),
        source: parsed.source === "mcp" ? "mcp" : "core",
        resultPreview: ContextBudgetPolicy.compactToolOutput(
          parsed.resultPreview ?? "",
          Math.min(420, maxToolOutputChars),
        ),
        status,
        ...(typeof parsed.approvalId === "string" ? { approvalId: parsed.approvalId } : {}),
      };
    }
    if (type === "finish") {
      return {
        type: "finish",
        finishReason: String(parsed.finishReason ?? "stop"),
        usage: ExternalAcpAgentRuntime.toUsage(parsed.usage),
      };
    }
    if (type === "error") {
      throw new Error(String(parsed.message ?? parsed.error ?? "외부 ACP 워커 스트림 오류"));
    }
    return null;
  }

  private static *convertJsonResponse(
    payload: AcpJsonResponse,
    maxToolOutputChars: number,
  ): Iterable<AgentStreamEvent> {
    if (Array.isArray(payload.toolCalls)) {
      for (const tc of payload.toolCalls) {
        const callId = String(tc.callId ?? "acp-call");
        const toolName = String(tc.toolName ?? "unknown");
        const source = tc.source === "mcp" ? "mcp" : "core";
        yield {
          type: "tool-call",
          callId,
          toolName,
          source,
          args: ExternalAcpAgentRuntime.toRecord(tc.args),
        };
        yield {
          type: "tool-result",
          callId,
          toolName,
          source,
          resultPreview: ContextBudgetPolicy.compactToolOutput(
            tc.resultPreview ?? "",
            Math.min(420, maxToolOutputChars),
          ),
          status:
            tc.status === "error" || tc.status === "approval_required" ? tc.status : "ok",
        };
      }
    }

    if (typeof payload.text === "string" && payload.text.length > 0) {
      yield { type: "text-delta", text: payload.text };
    }

    yield {
      type: "finish",
      finishReason: String(payload.finishReason ?? "stop"),
      usage: ExternalAcpAgentRuntime.toUsage(payload.usage),
    };
  }

  private static toRecord(value: unknown): Record<string, unknown> {
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
    return {};
  }

  private static toUsage(
    value: unknown,
  ): { inputTokens: number; outputTokens: number } | undefined {
    if (typeof value !== "object" || value === null) return undefined;
    const raw = value as Record<string, unknown>;
    const inputTokens =
      typeof raw.inputTokens === "number" && Number.isFinite(raw.inputTokens)
        ? raw.inputTokens
        : 0;
    const outputTokens =
      typeof raw.outputTokens === "number" && Number.isFinite(raw.outputTokens)
        ? raw.outputTokens
        : 0;
    return inputTokens > 0 || outputTokens > 0 ? { inputTokens, outputTokens } : undefined;
  }
}

interface AcpJsonResponse {
  text?: string;
  finishReason?: string;
  usage?: { inputTokens?: number; outputTokens?: number };
  toolCalls?: Array<{
    callId?: string;
    toolName?: string;
    source?: "core" | "mcp";
    args?: Record<string, unknown>;
    resultPreview?: string;
    status?: "ok" | "approval_required" | "error";
  }>;
}
