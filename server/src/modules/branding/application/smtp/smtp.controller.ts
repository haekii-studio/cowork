import { Controller, Get, HttpCode, Inject, Patch, Post, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  type AuthPrincipal,
} from "../../../identity";
import { SendTestMailRequest, UpdateSmtpSettingsRequest } from "./smtp.requests";
import { SmtpSettingsService } from "./smtp.service";
import type { TestMailResultView, WorkspaceSmtpView } from "./smtp.views";

@ApiTags("admin-smtp")
@Controller("api/v1/admin/smtp")
@UseGuards(AuthGuard)
export class SmtpController {
  constructor(@Inject(SmtpSettingsService) private readonly service: SmtpSettingsService) {}

  @Get()
  @RequirePermissions("settings.read")
  @ApiOperation({ summary: "워크스페이스 SMTP 메일 발송 설정 조회 (settings.read 권한)" })
  getSettings(): Promise<WorkspaceSmtpView> {
    return this.service.getSettings();
  }

  @Patch()
  @HttpCode(200)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "워크스페이스 SMTP 메일 발송 설정 저장 (비밀번호 AES-256-GCM 암호화)" })
  updateSettings(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(UpdateSmtpSettingsRequest) body: UpdateSmtpSettingsRequest,
  ): Promise<WorkspaceSmtpView> {
    return this.service.updateSettings(principal, body);
  }

  @Post("test")
  @HttpCode(200)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "현재 저장된 SMTP 설정으로 테스트 메일 발송 (settings.manage 권한)" })
  sendTestMail(
    @ValidatedBody(SendTestMailRequest) body: SendTestMailRequest,
  ): Promise<TestMailResultView> {
    return this.service.sendTestMail(body);
  }
}
