import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { IDENTITY_FACADE_TOKEN, type IdentityFacade } from "../../identity";
import type { RecordAuditLogInput } from "../audit.facade";
import { AuditLog } from "../domain/audit-log";
import {
  AUDIT_LOG_REPOSITORY_TOKEN,
  type AuditLogRepository,
} from "../domain/audit-log.repository";
import type { ListAuditLogsQuery } from "./audit.requests";
import type { AuditLogView } from "./audit.views";

@Injectable()
export class AuditService {
  constructor(
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(AUDIT_LOG_REPOSITORY_TOKEN)
    private readonly repo: AuditLogRepository,
    @Inject(IDENTITY_FACADE_TOKEN)
    private readonly identityFacade: IdentityFacade,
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

  async list(query: ListAuditLogsQuery): Promise<AuditLogView[]> {
    const entries = await this.tx.inReadTx(() =>
      this.repo.list({
        action: query.action || undefined,
        appSlug: query.appSlug || undefined,
        actorUserId: query.actorUserId || undefined,
        limit: query.limit,
      }),
    );

    const actorIds = [
      ...new Set(entries.map((entry) => entry.actorUserId).filter((v): v is string => Boolean(v))),
    ];
    const usersById =
      actorIds.length > 0 ? await this.identityFacade.findUsersByIds(actorIds) : new Map();

    return entries.map((entry) => {
      const user = entry.actorUserId ? usersById.get(entry.actorUserId) : undefined;
      return {
        id: entry.id,
        actorUserId: entry.actorUserId,
        actorEmail: user?.email ?? null,
        actorDisplayName: user?.displayName ?? null,
        appSlug: entry.appSlug,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        metadata: { ...entry.metadataJson },
        ipAddress: entry.ipAddress,
        createdAt: entry.createdAt.toISOString(),
      };
    });
  }
}
