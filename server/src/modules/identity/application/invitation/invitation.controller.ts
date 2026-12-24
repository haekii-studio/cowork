import crypto from "node:crypto";
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { FastifyReply, FastifyRequest } from "fastify";
import { getEnv } from "../../../../shared/config/env";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import type { ClientDeviceContext } from "../../domain/session/device-agent.policy";
import type { AuthPrincipal } from "../../identity.facade";
import { HmacSessionSigner } from "../../infrastructure/hmac-session-signer";
import { CurrentPrincipal, RequirePermissions } from "../auth.decorators";
import type {
  CreatedInvitationView,
  InvitationPreviewView,
  InvitationView,
  UserView,
} from "../identity.views";
import { AuthGuard } from "../session.guard";
import { AcceptInvitationRequest, CreateInvitationRequest } from "./invitation.requests";
import { InvitationService } from "./invitation.service";

@ApiTags("invitations")
@Controller("api/v1")
export class InvitationController {
  private static readonly DEVICE_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 3600;

  constructor(@Inject(InvitationService) private readonly invitationService: InvitationService) {}

  @Get("admin/invitations")
  @UseGuards(AuthGuard)
  @RequirePermissions("directory.read")
  @ApiOperation({ summary: "조직원 초대장 목록 조회 (org.members 권한)" })
  listInvitations(): Promise<InvitationView[]> {
    return this.invitationService.listInvitations();
  }

  @Post("admin/invitations")
  @HttpCode(201)
  @UseGuards(AuthGuard)
  @RequirePermissions("directory.manage")
  @ApiOperation({ summary: "조직원 초대장 발급 및 이메일 발송 (org.members 권한)" })
  createInvitation(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateInvitationRequest) body: CreateInvitationRequest,
    @Req() req: FastifyRequest,
  ): Promise<CreatedInvitationView> {
    return this.invitationService.createInvitation(principal, body, req.ip ?? null);
  }

  @Delete("admin/invitations/:id")
  @HttpCode(204)
  @UseGuards(AuthGuard)
  @RequirePermissions("directory.manage")
  @ApiOperation({ summary: "대기 중인 초대장 취소 (org.members 권한)" })
  revokeInvitation(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    return this.invitationService.revokeInvitation(principal, id, req.ip ?? null);
  }

  @Get("auth/invitations/:token")
  @ApiOperation({ summary: "초대 링크 유효성 확인 (공개)" })
  previewInvitation(@Param("token") token: string): Promise<InvitationPreviewView> {
    return this.invitationService.previewInvitation(token);
  }

  @Post("auth/invitations/:token/accept")
  @HttpCode(201)
  @ApiOperation({ summary: "초대 수락 · 계정 생성 및 자동 로그인 (공개)" })
  async acceptInvitation(
    @Param("token") token: string,
    @ValidatedBody(AcceptInvitationRequest) body: AcceptInvitationRequest,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<UserView> {
    const device = InvitationController.resolveDeviceContext(req, reply);
    const { sessionToken, user } = await this.invitationService.acceptInvitation(
      token,
      body,
      device,
    );
    const env = getEnv();
    reply.setCookie(HmacSessionSigner.COOKIE_NAME, sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: env.SESSION_COOKIE_SECURE,
      path: "/",
      maxAge: env.SESSION_TTL_HOURS * 3600,
    });
    return user;
  }

  private static resolveDeviceContext(
    req: FastifyRequest,
    reply: FastifyReply,
  ): ClientDeviceContext {
    const existing = req.cookies?.[HmacSessionSigner.DEVICE_COOKIE_NAME]?.trim();
    const deviceId = existing && existing.length <= 128 ? existing : crypto.randomUUID();
    if (!existing) {
      const env = getEnv();
      reply.setCookie(HmacSessionSigner.DEVICE_COOKIE_NAME, deviceId, {
        httpOnly: true,
        sameSite: "lax",
        secure: env.SESSION_COOKIE_SECURE,
        path: "/",
        maxAge: InvitationController.DEVICE_COOKIE_MAX_AGE_SECONDS,
      });
    }
    const rawUa = req.headers["user-agent"];
    const userAgent = Array.isArray(rawUa) ? rawUa[0] ?? "" : rawUa ?? "";
    return {
      deviceId,
      userAgent,
      ipAddress: req.ip ?? null,
    };
  }
}
