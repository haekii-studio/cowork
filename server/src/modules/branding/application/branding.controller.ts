import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { FastifyReply } from "fastify";
import { ValidatedBody } from "../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  type AuthPrincipal,
} from "../../identity";
import { UpdateBrandingRequest, UploadBrandingLogoRequest } from "./branding.requests";
import { BrandingService } from "./branding.service";
import type { PublicBrandingView } from "./branding.views";

@ApiTags("branding")
@Controller("api/v1")
export class BrandingController {
  constructor(@Inject(BrandingService) private readonly service: BrandingService) {}

  @Get("branding")
  @ApiOperation({ summary: "워크스페이스 공개 브랜딩 정보 조회 (비로그인 허용)" })
  getPublic(): Promise<PublicBrandingView> {
    return this.service.getPublicBranding();
  }

  @Get("branding/assets/:slot")
  @ApiOperation({ summary: "커스텀 브랜드 로고 · 파비콘 · PWA 아이콘 조회 (비로그인 허용)" })
  async readAsset(@Param("slot") slot: string, @Res() reply: FastifyReply): Promise<void> {
    const loaded = await this.service.readAsset(slot);
    reply
      .header("Content-Type", loaded.mimeType)
      .header("X-Content-Type-Options", "nosniff")
      .header("Cache-Control", "public, max-age=31536000, immutable");
    if (loaded.isSvg) {
      reply.header("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'");
    }
    await reply.send(loaded.buffer);
  }

  @Patch("admin/branding")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "워크스페이스 이름 · 부제 · 테마 색상 수정 (관리자 전용)" })
  update(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(UpdateBrandingRequest) body: UpdateBrandingRequest,
  ): Promise<PublicBrandingView> {
    return this.service.updateBranding(principal, body);
  }

  @Post("admin/branding/logo")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "커스텀 로고 및 파비콘/PWA 아이콘 세트 업로드 (관리자 전용)" })
  uploadLogo(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(UploadBrandingLogoRequest) body: UploadBrandingLogoRequest,
  ): Promise<PublicBrandingView> {
    return this.service.uploadLogoSet(principal, body);
  }

  @Delete("admin/branding/logo")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "커스텀 로고 제거 및 기본 로고 복원 (관리자 전용)" })
  resetLogo(@CurrentPrincipal() principal: AuthPrincipal): Promise<PublicBrandingView> {
    return this.service.resetLogo(principal);
  }
}
