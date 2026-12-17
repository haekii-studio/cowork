import type { McpAuditLogView, McpAuditStatus, McpGuardMode } from "./mcp.views";

export interface McpAuditRecord {
  id: string;
  traceId: string;
  userId: string | null;
  patId: string | null;
  projectSlug: string | null;
  guardMode: McpGuardMode;
  method: string;
  targetName: string | null;
  status: McpAuditStatus;
  latencyMs: number;
  createdAt: Date;
}

export interface McpAuditRepository {
  record(entry: McpAuditRecord): Promise<void>;
  listRecent(limit: number, projectSlug?: string): Promise<McpAuditLogView[]>;
}

export const MCP_AUDIT_REPOSITORY_TOKEN = Symbol("MCP_AUDIT_REPOSITORY");
