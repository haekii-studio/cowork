import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { AuditFacade, RecordAuditLogInput } from "../audit.facade";
import { AuditLog } from "../domain/audit-log";
import {
  AUDIT_LOG_REPOSITORY_TOKEN,
  type AuditLogRepository,
} from "../domain/audit-log.repository";

/**
 * 쓰기 전용 감사 로그 공개 파사드 구현체입니다.
 * 읽기 조회용 AuditService(IdentityFacade 의존)와 분리해 identity -> audit 기록 시 순환 의존을 원천 차단합니다.
 */
@Injectable()
export class AuditFacadeImpl implements AuditFacade {
  constructor(
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(AUDIT_LOG_REPOSITORY_TOKEN) private readonly repo: AuditLogRepository,
  ) {}

  async record(input: RecordAuditLogInput): Promise<void> {
    const entry = AuditLog.create({
      id: crypto.randomUUID(),
      actorUserId: input.actorUserId ?? null,
      appSlug: input.appSlug ?? null,
      action: input.action,
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      metadata: input.metadata ?? {},
      ipAddress: input.ipAddress ?? null,
      now: this.clock.now(),
    });
    await this.tx.inWriteTx(async () => {
      await this.repo.append(entry);
    });
  }
}
