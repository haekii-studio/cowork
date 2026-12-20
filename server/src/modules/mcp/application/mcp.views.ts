export type McpGuardMode =
  | "project_query"
  | "marker_verified"
  | "initialize_open"
  | "pat_org_open"
  | "rejected";
export type McpAuditStatus = "ok" | "denied" | "error";

export interface McpAuditLogView {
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
  createdAt: string;
}
