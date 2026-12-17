import { Inject, Injectable } from "@nestjs/common";
import { desc, eq } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { mcpAuditLogs } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { McpAuditRecord, McpAuditRepository } from "../application/mcp-audit.repository";
import type { McpAuditLogView } from "../application/mcp.views";

@Injectable()
export class DrizzleMcpAuditRepository implements McpAuditRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async record(entry: McpAuditRecord): Promise<void> {
    await this.tx.current().insert(mcpAuditLogs).values({
      id: entry.id,
      traceId: entry.traceId,
      userId: entry.userId,
      patId: entry.patId,
      projectSlug: entry.projectSlug,
      guardMode: entry.guardMode,
      method: entry.method,
      targetName: entry.targetName,
      status: entry.status,
      latencyMs: entry.latencyMs,
      createdAt: entry.createdAt,
    });
  }

  async listRecent(limit: number, projectSlug?: string): Promise<McpAuditLogView[]> {
    const bounded = Math.min(Math.max(1, limit), 200);
    const base = this.tx.current().select().from(mcpAuditLogs);
    const rows = projectSlug
      ? await base
          .where(eq(mcpAuditLogs.projectSlug, projectSlug))
          .orderBy(desc(mcpAuditLogs.createdAt))
          .limit(bounded)
      : await base.orderBy(desc(mcpAuditLogs.createdAt)).limit(bounded);

    return rows.map((row) => ({
      id: row.id,
      traceId: row.traceId,
      userId: row.userId,
      patId: row.patId,
      projectSlug: row.projectSlug,
      guardMode: row.guardMode,
      method: row.method,
      targetName: row.targetName,
      status: row.status,
      latencyMs: row.latencyMs,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}
