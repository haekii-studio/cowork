import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody, ValidatedQuery } from "../../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  type AuthPrincipal,
} from "../../../identity";
import {
  InstallPluginRequest,
  ListPluginsQuery,
  PluginItemTypeQuery,
} from "./plugin.requests";
import { PluginService } from "./plugin.service";
import type {
  InstalledPluginResultView,
  PluginDetailView,
  PluginListView,
} from "./plugin.views";

@ApiTags("plugins")
@Controller("api/v1/plugins")
@UseGuards(AuthGuard)
export class PluginController {
  constructor(@Inject(PluginService) private readonly service: PluginService) {}

  @Get()
  @ApiOperation({ summary: "통합 플러그인 카탈로그 목록 조회 (앱·MCP·스킬·가이드·번들)" })
  list(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedQuery(ListPluginsQuery) query: ListPluginsQuery,
  ): Promise<PluginListView> {
    return this.service.listPlugins(principal, query);
  }

  @Get(":slug")
  @ApiOperation({ summary: "통합 플러그인 상세 및 연결 요약 조회" })
  getOne(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedQuery(PluginItemTypeQuery) query: PluginItemTypeQuery,
  ): Promise<PluginDetailView> {
    return this.service.getPluginDetail(principal, slug, query.itemType);
  }

  @Post(":slug/install")
  @HttpCode(200)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "워크스페이스에 플러그인 설치 및 필요 시 앱 승인·OAuth 발급 (apps.approve)" })
  install(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedBody(InstallPluginRequest) body: InstallPluginRequest,
  ): Promise<InstalledPluginResultView> {
    return this.service.installPlugin(principal, slug, body);
  }

  @Delete(":slug/install")
  @HttpCode(204)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "워크스페이스에서 플러그인 설치 해제 (apps.approve)" })
  uninstall(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedQuery(PluginItemTypeQuery) query: PluginItemTypeQuery,
  ): Promise<void> {
    return this.service.uninstallPlugin(principal, slug, query.itemType);
  }
}
