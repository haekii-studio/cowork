import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import { Injectable } from "@nestjs/common";
import {
  assertPublicHttpTarget,
  parseAndValidatePublicUrl,
  SsrfGuardError,
} from "../../../shared/security/ssrf-guard";
import type { AgentRuntimeTool } from "../domain/agent-runtime.port";
import type {
  ExternalMcpClientPort,
  RemoteMcpConnectionWarning,
  RemoteMcpSession,
  RemoteMcpTarget,
} from "../domain/external-mcp-client.port";

/**
 * 마켓스토어에 verified로 등록된 원격 HTTP/SSE MCP 서버만 @ai-sdk/mcp로 연결합니다.
 * 연결 전 SsrfGuard로 사설 IP·루프백·메타데이터 호스트를 차단하고 리다이렉트를 거부합니다.
 */
@Injectable()
export class AiSdkMcpClient implements ExternalMcpClientPort {
  private static readonly CONNECT_TIMEOUT_MS = 6000;
  private static readonly WRITE_TOOL_NAME_RE =
    /(?:^|[_-])(create|update|delete|remove|write|post|put|patch|send|publish|approve|reject|execute|run|set|add|drop|insert|upsert|destroy|revoke|invite|close|archive|move|assign|upload)(?:$|[_-])/i;

  static isWriteTool(toolName: string, description?: string): boolean {
    const normalized = toolName.replace(/([a-z0-9])([A-Z])/g, "$1_$2");
    if (AiSdkMcpClient.WRITE_TOOL_NAME_RE.test(normalized)) {
      return true;
    }
    if (!description) return false;
    return /(생성|수정|삭제|등록|발송|게시|승인|거절|변경|업로드|초대)/.test(description);
  }

  async connect(targets: ReadonlyArray<RemoteMcpTarget>): Promise<RemoteMcpSession> {
    const clients: MCPClient[] = [];
    const tools: AgentRuntimeTool[] = [];
    const warnings: RemoteMcpConnectionWarning[] = [];

    for (const target of targets) {
      try {
        const safeUrl = parseAndValidatePublicUrl(target.url);
        await assertPublicHttpTarget(safeUrl);

        const client = await AiSdkMcpClient.withTimeout(
          createMCPClient({
            transport: {
              type: target.transport,
              url: safeUrl.toString(),
              headers: target.headers,
              redirect: "error",
            },
          }),
          AiSdkMcpClient.CONNECT_TIMEOUT_MS,
          `MCP 연결 시간 초과 (${target.canonicalKey})`,
        );
        clients.push(client);

        const remoteToolSet = await AiSdkMcpClient.withTimeout(
          client.tools(),
          AiSdkMcpClient.CONNECT_TIMEOUT_MS,
          `MCP 도구 목록 조회 시간 초과 (${target.canonicalKey})`,
        );

        const prefix = target.canonicalKey
          .replace(/^(mcp|app)\./, "")
          .replace(/[^a-zA-Z0-9_-]/g, "_");
        const permissionMode = target.permissionMode ?? "ask_write";
        for (const [remoteName, rawTool] of Object.entries(remoteToolSet)) {
          const toolObj = rawTool as unknown as RemoteAiSdkToolShape;
          if (typeof toolObj.execute !== "function") continue;
          const isWrite = AiSdkMcpClient.isWriteTool(remoteName, toolObj.description);
          // 읽기 전용 연결에서는 쓰기성 MCP 도구 자체를 노출하지 않아 에이전트 오작동을 원천 차단합니다.
          if (permissionMode === "read_only" && isWrite) continue;
          const safeName = `${prefix}_${remoteName}`.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
          const modePrefix =
            permissionMode === "ask_write" && isWrite
              ? "[쓰기 작업 - 실행 전 사용자 확인 필요] "
              : "";
          tools.push({
            name: safeName,
            description: `[MCP:${target.title}] ${modePrefix}${toolObj.description ?? remoteName}`,
            source: "mcp",
            inputJsonSchema: AiSdkMcpClient.extractJsonSchema(toolObj.inputSchema),
            execute: async (args) =>
              toolObj.execute!(args, {
                toolCallId: `${safeName}-${Date.now()}`,
                messages: [],
                context: undefined,
              }),
          });
        }
      } catch (err) {
        const reason =
          err instanceof SsrfGuardError
            ? `SSRF 보안 차단: ${err.message}`
            : err instanceof Error
              ? err.message
              : "원격 MCP 연결 실패";
        warnings.push({ canonicalKey: target.canonicalKey, reason });
      }
    }

    return {
      tools,
      warnings,
      close: async () => {
        await Promise.allSettled(clients.map((c) => c.close()));
      },
    };
  }

  private static extractJsonSchema(rawSchema: unknown): Record<string, unknown> {
    if (typeof rawSchema === "object" && rawSchema !== null) {
      if ("jsonSchema" in rawSchema) {
        const inner = (rawSchema as { jsonSchema?: unknown }).jsonSchema;
        if (typeof inner === "object" && inner !== null) {
          return inner as Record<string, unknown>;
        }
      }
      if ("type" in rawSchema) {
        return rawSchema as Record<string, unknown>;
      }
    }
    return { type: "object", properties: {} };
  }

  private static withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(message)), ms);
      promise.then(
        (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        (err: unknown) => {
          clearTimeout(timer);
          reject(err);
        },
      );
    });
  }
}

interface RemoteAiSdkToolShape {
  description?: string;
  inputSchema?: unknown;
  execute?: (args: Record<string, unknown>, options: Record<string, unknown>) => Promise<unknown>;
}
