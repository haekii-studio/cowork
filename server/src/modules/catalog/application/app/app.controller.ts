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
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { BusinessException } from "../../../../shared/error/business-exception";
import { ValidatedBody, ValidatedQuery } from "../../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  type AuthPrincipal,
} from "../../../identity";
import { CatalogErrorCode } from "../catalog.error-code";
import {
  ApproveAppRequest,
  InstallAppRequest,
  RegisterAppRequest,
  ReorderFavoritesRequest,
  UninstallAppQuery,
  UpdateAppRequest,
} from "./app.requests";
import { AppService } from "./app.service";
import type {
  AdminAppNavItemView,
  AppDetailView,
  AppSummaryView,
  FavoriteAppItemView,
  RegisteredAppView,
} from "./app.views";

@ApiTags("apps")
@Controller("api/v1")
@UseGuards(AuthGuard)
export class AppController {
  constructor(@Inject(AppService) private readonly service: AppService) {}

  @Get("apps")
  @ApiOperation({ summary: "현재 사용자가 접근 가능한 인앱 목록 및 설치·즐겨찾기 상태 조회" })
  list(@CurrentPrincipal() principal: AuthPrincipal): Promise<AppSummaryView[]> {
    return this.service.listAccessibleApps(principal);
  }

  @Get("apps/favorites")
  @ApiOperation({ summary: "현재 사용자의 DB 저장 즐겨찾기 인앱 목록 (사이드바·모바일 우선 노출)" })
  listFavorites(@CurrentPrincipal() principal: AuthPrincipal): Promise<FavoriteAppItemView[]> {
    return this.service.listFavoriteApps(principal);
  }

  @Put("apps/favorites/order")
  @HttpCode(200)
  @ApiOperation({ summary: "즐겨찾기 인앱 정렬 순서 저장" })
  reorderFavorites(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(ReorderFavoritesRequest) body: ReorderFavoritesRequest,
  ): Promise<FavoriteAppItemView[]> {
    return this.service.reorderFavoriteApps(principal, body.slugs);
  }

  @Get("apps/:slug")
  @ApiOperation({ summary: "인앱 실행 컨텍스트(launchUrl·adminUrl·OAuth 설정) 조회" })
  getOne(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
  ): Promise<AppDetailView> {
    return this.service.getAppLaunchContext(principal, slug);
  }

  @Post("apps")
  @HttpCode(410)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "폐지됨(410 Gone): Git 저장소 동기화로만 등록 가능합니다." })
  register(
    @CurrentPrincipal() _principal: AuthPrincipal,
    @ValidatedBody(RegisterAppRequest) _body: RegisterAppRequest,
  ): Promise<RegisteredAppView> {
    throw new BusinessException(CatalogErrorCode.PLUGIN_SOURCE_GIT_ONLY);
  }

  @Patch("apps/:slug")
  @HttpCode(410)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "폐지됨(410 Gone): Git 저장소 동기화로만 수정 가능합니다." })
  update(
    @CurrentPrincipal() _principal: AuthPrincipal,
    @Param("slug") _slug: string,
    @ValidatedBody(UpdateAppRequest) _body: UpdateAppRequest,
  ): Promise<RegisteredAppView> {
    throw new BusinessException(CatalogErrorCode.PLUGIN_SOURCE_GIT_ONLY);
  }

  @Post("apps/:slug/approve")
  @HttpCode(200)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "Git 감지 인앱 설치·SSO 활성화 또는 스코프/Origin 변경 재승인 (apps.approve 권한)" })
  approve(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedBody(ApproveAppRequest) body: ApproveAppRequest,
  ): Promise<RegisteredAppView> {
    return this.service.approveApp(principal, slug, body);
  }

  @Post("apps/:slug/reject-update")
  @HttpCode(200)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "재승인 대기 중인 인앱 변경을 거절하고 기존 승인 설정 유지 (apps.approve 권한)" })
  rejectUpdate(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
  ): Promise<AppDetailView> {
    return this.service.rejectPendingAppUpdate(principal, slug);
  }

  @Delete("apps/:slug")
  @HttpCode(204)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "인앱 소프트 삭제 및 연결 OAuth 클라이언트 비활성화 (apps.approve 권한)" })
  remove(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
  ): Promise<void> {
    return this.service.deleteApp(principal, slug);
  }

  @Post("apps/:slug/favorite")
  @HttpCode(200)
  @ApiOperation({ summary: "인앱을 개인 DB 즐겨찾기에 추가" })
  addFavorite(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
  ): Promise<FavoriteAppItemView[]> {
    return this.service.addFavoriteApp(principal, slug);
  }

  @Delete("apps/:slug/favorite")
  @HttpCode(204)
  @ApiOperation({ summary: "인앱을 개인 DB 즐겨찾기에서 제거" })
  removeFavorite(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
  ): Promise<void> {
    return this.service.removeFavoriteApp(principal, slug);
  }

  @Post("apps/:slug/install")
  @HttpCode(200)
  @ApiOperation({ summary: "인앱 조직 전체(관리자) 또는 개인 설치·고정" })
  install(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedBody(InstallAppRequest) body: InstallAppRequest,
  ): Promise<AppDetailView> {
    return this.service.installApp(principal, slug, body);
  }

  @Delete("apps/:slug/install")
  @HttpCode(204)
  @ApiOperation({ summary: "인앱 설치 해제" })
  uninstall(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedQuery(UninstallAppQuery) query: UninstallAppQuery,
  ): Promise<void> {
    return this.service.uninstallApp(principal, slug, query.scope);
  }

  @Get("admin/apps")
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "관리 화면(adminUrl)을 보유한 조직 설치 인앱 목록 (관리자 사이드바용)" })
  listAdminNavApps(): Promise<AdminAppNavItemView[]> {
    return this.service.listAdminNavApps();
  }
}
