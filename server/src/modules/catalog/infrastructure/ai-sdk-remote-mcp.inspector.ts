import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import { Injectable } from "@nestjs/common";
import {
  assertPublicHttpTarget,
  parseAndValidatePublicUrl,
} from "../../../shared/security/ssrf-guard";
import type { PluginMcpTransport } from "../domain/item/plugin-mcp-server";
import type {
  InspectedMcpTool,
  RemoteMcpInspectionResult,
  RemoteMcpInspectorPort,
} from "../domain/item/remote-mcp-inspector.port";

/**
 * 원격 HTTP/SSE MCP 서버의 도구 메타데이터만 단발 조회해 캐시 토큰을 집계하는 어댑터입니다.
 * SSRF 가드 통과 및 리다이렉트 차단 후 6초 타임아웃을 적용하며, 조회 종료 시 항상 세션을 닫습니다.
 */
@Injectable()
export class AiSdkRemoteMcpInspector implements RemoteMcpInspectorPort {
  private static readonly CONNECT_TIMEOUT_MS = 6000;

  async listTools(target: {
    mcpUrl: string;
    transport: PluginMcpTransport;
    headers?: Record<string, string>;
  }): Promise<RemoteMcpInspectionResult> {
    const safeUrl = parseAndValidatePublicUrl(target.mcpUrl);
    await assertPublicHttpTarget(safeUrl);

    let client: MCPClient | null = null;
    try {
      client = await AiSdkRemoteMcpInspector.withTimeout(
        createMCPClient({
          transport: {
            type: target.transport,
            url: safeUrl.toString(),
            headers: target.headers,
            redirect: "error",
          },
        }),
        AiSdkRemoteMcpInspector.CONNECT_TIMEOUT_MS,
        "원격 MCP 연결 시간이 초과되었습니다.",
      );

      const remoteToolSet = await AiSdkRemoteMcpInspector.withTimeout(
        client.tools(),
        AiSdkRemoteMcpInspector.CONNECT_TIMEOUT_MS,
        "원격 MCP 도구 목록 조회 시간이 초과되었습니다.",
      );

      const tools: InspectedMcpTool[] = [];
      for (const [remoteName, rawTool] of Object.entries(remoteToolSet)) {
        const toolObj = rawTool as unknown as RemoteAiSdkToolShape;
        if (typeof toolObj.execute !== "function") continue;
        tools.push({
          name: remoteName,
          description: typeof toolObj.description === "string" ? toolObj.description : "",
          inputJsonSchema: AiSdkRemoteMcpInspector.extractJsonSchema(toolObj.inputSchema),
        });
      }

      return { tools };
    } finally {
      if (client) {
        await client.close().catch(() => undefined);
      }
    }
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
