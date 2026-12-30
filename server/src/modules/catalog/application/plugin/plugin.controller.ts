import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { FastifyReply } from "fastify";
import { BusinessException } from "../../../../shared/error/business-exception";
import { ValidatedBody, ValidatedQuery } from "../../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  type AuthPrincipal,
} from "../../../identity";
import type { CatalogSkillFileDetail, PluginSkillDetail } from "../../catalog.facade";
import { CatalogErrorCode } from "../catalog.error-code";
import type { SyncPluginResultView } from "../git-connection/git-connection.views";
import { PluginSyncService } from "../git-connection/plugin-sync.service";
import {
  InstallPluginRequest,
  ListPluginsQuery,
  PluginItemTypeQuery,
  PluginSkillFileQuery,
  RefreshPluginMcpToolsQuery,
  ReorderPluginSidebarDefaultRequest,
  UpdatePluginRequest,
  UpdatePluginSidebarDefaultRequest,
  UpdatePluginSidebarPrefsRequest,
  UpsertPluginSkillFileRequest,
} from "./plugin.requests";
import { PluginService } from "./plugin.service";
import type {
  InstalledPluginResultView,
  PluginDetailView,
  PluginListView,
  PluginSidebarDefaultView,
  PluginSidebarMutationResultView,
  PluginSkillFilesView,
  RefreshPluginMcpToolsView,
} from "./plugin.views";

@ApiTags("plugins")
@Controller("api/v1/plugins")
@UseGuards(AuthGuard)
export class PluginController {
  constructor(
    @Inject(PluginService) private readonly service: PluginService,
    @Inject(PluginSyncService) private readonly syncService: PluginSyncService,
  ) {}

  @Get()
  @ApiOperation({ summary: "통합 플러그인 단일 목록 조회" })
  list(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedQuery(ListPluginsQuery) query: ListPluginsQuery,
  ): Promise<PluginListView> {
    return this.service.listPlugins(principal, query);
  }

  @Put("sidebar-default/order")
  @HttpCode(200)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "팀 기본 사이드바 플러그인 노출·순서 일괄 저장 (apps.approve)" })
  reorderSidebarDefault(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(ReorderPluginSidebarDefaultRequest) body: ReorderPluginSidebarDefaultRequest,
  ): Promise<PluginSidebarMutationResultView> {
    return this.service.reorderSidebarDefaults(principal, body.items);
  }

  @Put("sidebar-prefs")
  @HttpCode(200)
  @ApiOperation({ summary: "개인별 사이드바 플러그인 숨김·순서 덮어쓰기 저장" })
  updateSidebarPrefs(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(UpdatePluginSidebarPrefsRequest) body: UpdatePluginSidebarPrefsRequest,
  ): Promise<PluginSidebarMutationResultView> {
    return this.service.updateSidebarPrefs(principal, body.items);
  }

  @Delete("sidebar-prefs")
  @HttpCode(204)
  @ApiOperation({ summary: "개인별 사이드바 플러그인 설정 전체 초기화 (팀 기본값 복귀)" })
  resetAllSidebarPrefs(@CurrentPrincipal() principal: AuthPrincipal): Promise<void> {
    return this.service.resetSidebarPrefs(principal);
  }

  @Delete("sidebar-prefs/:slug")
  @HttpCode(204)
  @ApiOperation({ summary: "특정 플러그인의 개인 사이드바 덮어쓰기 삭제 (팀 기본값 복귀)" })
  resetSidebarPref(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
  ): Promise<void> {
    return this.service.resetSidebarPref(principal, slug);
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

  @Patch(":slug")
  @HttpCode(410)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "폐지됨(410 Gone): Git 저장소 동기화로만 수정 가능합니다." })
  update(
    @CurrentPrincipal() _principal: AuthPrincipal,
    @Param("slug") _slug: string,
    @ValidatedBody(UpdatePluginRequest) _body: UpdatePluginRequest,
  ): Promise<InstalledPluginResultView> {
    throw new BusinessException(CatalogErrorCode.PLUGIN_SOURCE_GIT_ONLY);
  }

  @Post(":slug/sync")
  @HttpCode(200)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "개별 플러그인의 원본 Git 저장소 또는 공개 소스 즉시 재동기화" })
  syncPlugin(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedQuery(PluginItemTypeQuery) query: PluginItemTypeQuery,
  ): Promise<SyncPluginResultView> {
    return this.syncService.syncPluginBySlug(principal, slug, query.itemType);
  }

  @Patch(":slug/sidebar-default")
  @HttpCode(200)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "팀 기본 사이드바 플러그인 노출·순서 수정 (apps.approve)" })
  updateSidebarDefault(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedBody(UpdatePluginSidebarDefaultRequest) body: UpdatePluginSidebarDefaultRequest,
  ): Promise<PluginSidebarDefaultView> {
    return this.service.updateSidebarDefault(principal, slug, body);
  }

  @Get(":slug/skill/files")
  @ApiOperation({ summary: "플러그인 스킬 본문(SKILL.md) 및 참조 파일 목록 조회" })
  listSkillFiles(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedQuery(PluginItemTypeQuery) query: PluginItemTypeQuery,
  ): Promise<PluginSkillFilesView> {
    return this.service.getPluginSkillFiles(principal, slug, query.itemType);
  }

  @Get(":slug/skill/file")
  @ApiOperation({ summary: "플러그인 스킬 본문(SKILL.md) 또는 참조 파일 단건 조회" })
  getSkillFile(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedQuery(PluginSkillFileQuery) query: PluginSkillFileQuery,
  ): Promise<CatalogSkillFileDetail> {
    return this.service.getPluginSkillFile(principal, slug, query.path, query.itemType);
  }

  @Get(":slug/skill/file/raw")
  @ApiOperation({ summary: "플러그인 스킬 첨부 파일 원본 스트림 다운로드" })
  async getSkillFileRaw(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedQuery(PluginSkillFileQuery) query: PluginSkillFileQuery,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const file = await this.service.getPluginSkillFileRaw(
      principal,
      slug,
      query.path,
      query.itemType,
    );
    const filename = file.relPath.split("/").pop() ?? "file";
    const safeFilename = filename.replace(/["\\\r\n]/g, "_");
    const isPreviewableImage =
      file.mimeType.startsWith("image/") && file.mimeType !== "image/svg+xml";
    const disposition = isPreviewableImage ? "inline" : "attachment";

    void reply
      .header("Content-Type", file.mimeType)
      .header("Content-Disposition", `${disposition}; filename="${safeFilename}"`)
      .header("Content-Security-Policy", "sandbox; default-src 'none'")
      .header("ETag", `"${file.contentHash}"`)
      .header("Cache-Control", "private, max-age=300")
      .header("X-Content-Type-Options", "nosniff")
      .send(file.buffer);
  }

  @Put(":slug/skill/file")
  @HttpCode(410)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "폐지됨(410 Gone): SKILL.md 및 참조 파일 수정은 Git 동기화로만 가능합니다." })
  upsertSkillFile(
    @CurrentPrincipal() _principal: AuthPrincipal,
    @Param("slug") _slug: string,
    @ValidatedBody(UpsertPluginSkillFileRequest) _body: UpsertPluginSkillFileRequest,
  ): Promise<CatalogSkillFileDetail> {
    throw new BusinessException(CatalogErrorCode.PLUGIN_SOURCE_GIT_ONLY);
  }

  @Delete(":slug/skill/file")
  @HttpCode(410)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "폐지됨(410 Gone): SKILL.md 및 참조 파일 삭제는 Git 동기화로만 가능합니다." })
  deleteSkillFile(
    @CurrentPrincipal() _principal: AuthPrincipal,
    @Param("slug") _slug: string,
    @ValidatedQuery(PluginSkillFileQuery) _query: PluginSkillFileQuery,
  ): Promise<void> {
    throw new BusinessException(CatalogErrorCode.PLUGIN_SOURCE_GIT_ONLY);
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

  @Post(":slug/refresh-mcp-tools")
  @HttpCode(200)
  @ApiOperation({ summary: "플러그인 소속 원격 MCP 도구 목록 및 토큰 캐시 즉시 갱신" })
  refreshMcpTools(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedQuery(RefreshPluginMcpToolsQuery) query: RefreshPluginMcpToolsQuery,
  ): Promise<RefreshPluginMcpToolsView> {
    return this.service.refreshMcpTools(principal, slug, query);
  }

  @Get(":slug/skills/:skillSlug")
  @ApiOperation({ summary: "플러그인 소속 개별 스킬 상세 및 하위 파일 목록 조회" })
  getPluginSkillDetail(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @Param("skillSlug") skillSlug: string,
    @ValidatedQuery(PluginItemTypeQuery) query: PluginItemTypeQuery,
  ): Promise<PluginSkillDetail> {
    return this.service.getPluginSkillDetail(principal, slug, skillSlug, query.itemType);
  }

  @Get(":slug/skills/:skillSlug/file")
  @ApiOperation({ summary: "플러그인 소속 개별 스킬의 SKILL.md 또는 하위 파일 조회" })
  getPluginSkillFile(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @Param("skillSlug") skillSlug: string,
    @ValidatedQuery(PluginSkillFileQuery) query: PluginSkillFileQuery,
  ): Promise<CatalogSkillFileDetail> {
    return this.service.getPluginSkillFileBySkill(
      principal,
      slug,
      skillSlug,
      query.path,
      query.itemType,
    );
  }

  @Get(":slug/skills/:skillSlug/file/raw")
  @ApiOperation({ summary: "플러그인 소속 개별 스킬 하위 파일 원본 스트림 다운로드" })
  async getPluginSkillFileRaw(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @Param("skillSlug") skillSlug: string,
    @ValidatedQuery(PluginSkillFileQuery) query: PluginSkillFileQuery,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const file = await this.service.getPluginSkillFileRawBySkill(
      principal,
      slug,
      skillSlug,
      query.path,
      query.itemType,
    );
    const filename = file.relPath.split("/").pop() ?? "file";
    const safeFilename = filename.replace(/["\\\r\n]/g, "_");
    const isPreviewableImage =
      file.mimeType.startsWith("image/") && file.mimeType !== "image/svg+xml";
    const disposition = isPreviewableImage ? "inline" : "attachment";

    void reply
      .header("Content-Type", file.mimeType)
      .header("Content-Disposition", `${disposition}; filename="${safeFilename}"`)
      .header("Content-Security-Policy", "sandbox; default-src 'none'")
      .header("ETag", `"${file.contentHash}"`)
      .header("Cache-Control", "private, max-age=300")
      .header("X-Content-Type-Options", "nosniff")
      .send(file.buffer);
  }
}
