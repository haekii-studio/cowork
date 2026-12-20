import { Global, Module } from "@nestjs/common";
import { IdentityModule } from "../identity";
import { AuditController } from "./application/audit.controller";
import { AuditFacadeImpl } from "./application/audit.facade.impl";
import { AuditService } from "./application/audit.service";
import { AUDIT_FACADE_TOKEN } from "./audit.facade";
import { AUDIT_LOG_REPOSITORY_TOKEN } from "./domain/audit-log.repository";
import { DrizzleAuditLogRepository } from "./infrastructure/drizzle-audit-log.repository";

@Global()
@Module({
  imports: [IdentityModule],
  controllers: [AuditController],
  providers: [
    DrizzleAuditLogRepository,
    { provide: AUDIT_LOG_REPOSITORY_TOKEN, useExisting: DrizzleAuditLogRepository },
    AuditService,
    { provide: AUDIT_FACADE_TOKEN, useClass: AuditFacadeImpl },
  ],
  exports: [AUDIT_FACADE_TOKEN],
})
export class AuditModule {}
