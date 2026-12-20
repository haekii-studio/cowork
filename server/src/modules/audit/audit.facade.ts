export interface RecordAuditLogInput {
  actorUserId?: string | null;
  appSlug?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}

export interface AuditFacade {
  record(input: RecordAuditLogInput): Promise<void>;
}

export const AUDIT_FACADE_TOKEN = Symbol("AUDIT_FACADE");
