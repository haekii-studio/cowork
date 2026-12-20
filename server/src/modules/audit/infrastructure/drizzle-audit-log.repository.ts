import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq, type SQL } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { auditLogs } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { AuditLog } from "../domain/audit-log";
import type { AuditLogFilter, AuditLogRepository } from "../domain/audit-log.repository";

@Injectable()
export class DrizzleAuditLogRepository implements AuditLogRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async append(log: AuditLog): Promise<void> {
    await this.tx.current().insert(auditLogs).values({
      id: log.id,
      actorUserId: log.actorUserId,
      appSlug: log.appSlug,
      action: log.action,
      targetType: log.targetType,
      targetId: log.targetId,
      metadataJson: { ...log.metadataJson },
      ipAddress: log.ipAddress,
      createdAt: log.createdAt,
    });
  }

  async list(filter: AuditLogFilter): Promise<AuditLog[]> {
    const conditions: SQL[] = [];
    if (filter.action) {
      conditions.push(eq(auditLogs.action, filter.action));
    }
    if (filter.appSlug) {
      conditions.push(eq(auditLogs.appSlug, filter.appSlug));
    }
    if (filter.actorUserId) {
      conditions.push(eq(auditLogs.actorUserId, filter.actorUserId));
    }

    const base = this.tx.current().select().from(auditLogs);
    const filtered = conditions.length > 0 ? base.where(and(...conditions)) : base;
    const rows = await filtered.orderBy(desc(auditLogs.createdAt)).limit(filter.limit);
    return rows.map((row) => DrizzleAuditLogRepository.toDomain(row));
  }

  private static toDomain(row: typeof auditLogs.$inferSelect): AuditLog {
    return AuditLog.reconstitute({
      id: row.id,
      actorUserId: row.actorUserId,
      appSlug: row.appSlug,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      metadataJson: row.metadataJson ?? {},
      ipAddress: row.ipAddress,
      createdAt: row.createdAt,
    });
  }
}
