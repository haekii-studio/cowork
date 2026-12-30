import type { PluginMcpTransport } from "./plugin-mcp-server";

export interface InspectedMcpTool {
  name: string;
  description: string;
  inputJsonSchema: Record<string, unknown>;
}

export interface RemoteMcpInspectionResult {
  tools: InspectedMcpTool[];
}

export interface RemoteMcpInspectorPort {
  listTools(target: {
    mcpUrl: string;
    transport: PluginMcpTransport;
    headers?: Record<string, string>;
  }): Promise<RemoteMcpInspectionResult>;
}

export const REMOTE_MCP_INSPECTOR_TOKEN = Symbol("REMOTE_MCP_INSPECTOR");
