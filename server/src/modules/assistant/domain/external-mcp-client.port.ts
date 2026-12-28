import type { AssistantPermissionMode } from "../assistant.facade";
import type { AgentRuntimeTool } from "./agent-runtime.port";

export interface RemoteMcpTarget {
  canonicalKey: string;
  title: string;
  transport: "http" | "sse";
  url: string;
  headers?: Record<string, string>;
  permissionMode?: AssistantPermissionMode;
}

export interface RemoteMcpConnectionWarning {
  canonicalKey: string;
  reason: string;
}

export interface RemoteMcpSession {
  tools: AgentRuntimeTool[];
  warnings: RemoteMcpConnectionWarning[];
  close(): Promise<void>;
}

export interface ExternalMcpClientPort {
  connect(targets: ReadonlyArray<RemoteMcpTarget>): Promise<RemoteMcpSession>;
}

export const EXTERNAL_MCP_CLIENT_PORT = Symbol("EXTERNAL_MCP_CLIENT_PORT");
