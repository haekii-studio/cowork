import { Inject, Injectable } from "@nestjs/common";
import type { AuditFacade, RecordAuditLogInput } from "../audit.facade";
import { AuditService } from "./audit.service";

@Injectable()
export class AuditFacadeImpl implements AuditFacade {
  constructor(@Inject(AuditService) private readonly service: AuditService) {}

  record(input: RecordAuditLogInput): Promise<void> {
    return this.service.record(input);
  }
}
