import { Controller, Get, HttpCode, Inject, Post, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { AuthGuard, RequirePermissions, RequireScope } from "../../../identity";
import { OfficialCatalogService } from "./official-catalog.service";
import type {
  OfficialCatalogStatusView,
  OfficialCatalogSyncResultView,
} from "./official-catalog.views";

@ApiTags("catalog-official")
@Controller("api/v1/catalog/official")
@UseGuards(AuthGuard)
export class OfficialCatalogController {
  constructor(
    @Inject(OfficialCatalogService)
    private readonly officialService: OfficialCatalogService,
  ) {}

  @Get("status")
  @RequireScope("catalog:read")
  @ApiOperation({ summary: "공식 카탈로그 URL(무토큰) 구독 설정 및 최근 동기화 상태 조회" })
  getStatus(): OfficialCatalogStatusView {
    return this.officialService.getStatus();
  }

  @Post("sync")
  @HttpCode(200)
  @RequirePermissions("knowledge.write")
  @RequireScope("catalog:write")
  @ApiOperation({ summary: "공식 카탈로그 URL에서 토큰 없이 즉시 스냅샷 동기화 실행" })
  sync(): Promise<OfficialCatalogSyncResultView> {
    return this.officialService.syncFromOfficialUrl();
  }
}
