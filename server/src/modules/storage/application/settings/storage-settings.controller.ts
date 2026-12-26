import { Controller, Get, HttpCode, Inject, Patch, Post, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  type AuthPrincipal,
} from "../../../identity";
import {
  TestStorageConnectionRequest,
  UpdateStorageSettingsRequest,
} from "./storage-settings.requests";
import { StorageSettingsService } from "./storage-settings.service";
import type { TestStorageResultView, WorkspaceStorageView } from "./storage-settings.views";

@ApiTags("admin-storage")
@Controller("api/v1/admin/storage")
@UseGuards(AuthGuard)
export class StorageSettingsController {
  constructor(
    @Inject(StorageSettingsService) private readonly service: StorageSettingsService,
  ) {}

  @Get()
  @RequirePermissions("settings.read")
  @ApiOperation({ summary: "워크스페이스 스토리지 설정 조회 (settings.read 권한)" })
  getSettings(): Promise<WorkspaceStorageView> {
    return this.service.getSettings();
  }

  @Patch()
  @HttpCode(200)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "워크스페이스 스토리지 설정 저장 (시크릿 AES-256-GCM 암호화)" })
  updateSettings(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(UpdateStorageSettingsRequest) body: UpdateStorageSettingsRequest,
  ): Promise<WorkspaceStorageView> {
    return this.service.updateSettings(principal, body);
  }

  @Post("test")
  @HttpCode(200)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "스토리지 연결 테스트 (로컬 쓰기 권한 · 원격 엔드포인트 HEAD 확인)" })
  testConnection(
    @ValidatedBody(TestStorageConnectionRequest) body: TestStorageConnectionRequest,
  ): Promise<TestStorageResultView> {
    return this.service.testConnection(body);
  }
}
