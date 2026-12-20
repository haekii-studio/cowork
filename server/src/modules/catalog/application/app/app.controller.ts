import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody, ValidatedQuery } from "../../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequireRoles,
  type AuthPrincipal,
} from "../../../identity";
import {
  InstallAppRequest,
  RegisterAppRequest,
  UninstallAppQuery,
  UpdateAppRequest,
} from "./app.requests";
import { AppService } from "./app.service";
import type {
  AdminAppNavItemView,
  AppDetailView,
  AppSummaryView,
  RegisteredAppView,
} from "./app.views";

@ApiTags("apps")
@Controller("api/v1")
@UseGuards(AuthGuard)
export class AppController {
  constructor(@Inject(AppService) private readonly service: AppService) {}

  @Get("apps")
  @ApiOperation({ summary: "현재 사용자가 접근 가능한 인앱 목록 및 설치 상태 조회" })
  list(@CurrentPrincipal() principal: AuthPrincipal): Promise<AppSummaryView[]> {
    return this.service.listAccessibleApps(principal);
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
  @HttpCode(201)
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "인앱 등록 및 OAuth 클라이언트 자동 발급 (관리자 전용)" })
  register(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(RegisterAppRequest) body: RegisterAppRequest,
  ): Promise<RegisteredAppView> {
    return this.service.registerApp(principal, body);
  }

  @Patch("apps/:slug")
  @HttpCode(200)
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "등록된 인앱 매니페스트·메타데이터 수정 (관리자 전용)" })
  update(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedBody(UpdateAppRequest) body: UpdateAppRequest,
  ): Promise<RegisteredAppView> {
    return this.service.updateApp(principal, slug, body);
  }

  @Delete("apps/:slug")
  @HttpCode(204)
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "인앱 소프트 삭제 및 연결 OAuth 클라이언트 비활성화 (관리자 전용)" })
  remove(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
  ): Promise<void> {
    return this.service.deleteApp(principal, slug);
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
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "관리 화면(adminUrl)을 보유한 조직 설치 인앱 목록 (관리자 사이드바용)" })
  listAdminNavApps(): Promise<AdminAppNavItemView[]> {
    return this.service.listAdminNavApps();
  }
}
