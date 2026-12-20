import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../shared/domain/entity-data";

export class AuditLog {
  private static readonly MAX_ACTION_LENGTH = 120;

  readonly id!: string;
  readonly actorUserId!: string | null;
  readonly appSlug!: string | null;
  readonly action!: string;
  readonly targetType!: string | null;
  readonly targetId!: string | null;
  readonly metadataJson!: Readonly<Record<string, unknown>>;
  readonly ipAddress!: string | null;
  readonly createdAt!: Date;

  private constructor(data: EntityData<AuditLog>) {
    Object.assign(this, {
      ...data,
      metadataJson: Object.freeze(structuredClone(data.metadataJson)),
    });
  }

  static create(params: {
    id: string;
    actorUserId?: string | null;
    appSlug?: string | null;
    action: string;
    targetType?: string | null;
    targetId?: string | null;
    metadata?: Record<string, unknown>;
    ipAddress?: string | null;
    now: Date;
  }): AuditLog {
    const action = params.action.trim();
    if (!action || action.length > AuditLog.MAX_ACTION_LENGTH) {
      throw new DomainRuleViolation(
        `감사 로그 action은 1자 이상 ${AuditLog.MAX_ACTION_LENGTH}자 이하이어야 합니다.`,
        [{ field: "action", message: "올바른 action 식별자를 입력하세요." }],
      );
    }

    return new AuditLog({
      id: params.id,
      actorUserId: params.actorUserId ?? null,
      appSlug: params.appSlug ? params.appSlug.trim().toLowerCase() : null,
      action,
      targetType: params.targetType ? params.targetType.trim() : null,
      targetId: params.targetId ? params.targetId.trim() : null,
      metadataJson: params.metadata ?? {},
      ipAddress: params.ipAddress ? params.ipAddress.trim() : null,
      createdAt: params.now,
    });
  }

  static reconstitute(data: EntityData<AuditLog>): AuditLog {
    return new AuditLog(data);
  }
}
