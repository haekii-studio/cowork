import { Controller, Get, Inject, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedQuery } from "../../../shared/web/zod-validation";
import { AuthGuard, RequirePermissions } from "../../identity";
import { ListAuditLogsQuery } from "./audit.requests";
import { AuditService } from "./audit.service";
import type { AuditLogView } from "./audit.views";

@ApiTags("admin-audit")
@Controller("api/v1/admin/audit-logs")
@UseGuards(AuthGuard)
@RequirePermissions("audit.read")
export class AuditController {
  constructor(@Inject(AuditService) private readonly service: AuditService) {}

  @Get()
  @ApiOperation({ summary: "보안·운영 감사 로그 조회 (관리자 전용)" })
  list(@ValidatedQuery(ListAuditLogsQuery) query: ListAuditLogsQuery): Promise<AuditLogView[]> {
    return this.service.list(query);
  }
}
