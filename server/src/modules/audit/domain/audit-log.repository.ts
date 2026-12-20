import type { AuditLog } from "./audit-log";

export interface AuditLogFilter {
  action?: string;
  appSlug?: string;
  actorUserId?: string;
  limit: number;
}

export interface AuditLogRepository {
  append(log: AuditLog): Promise<void>;
  list(filter: AuditLogFilter): Promise<AuditLog[]>;
}

export const AUDIT_LOG_REPOSITORY_TOKEN = Symbol("AUDIT_LOG_REPOSITORY");
