import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { FastifyReply } from "fastify";
import { getEnv } from "../../../../shared/config/env";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import type { AuthPrincipal } from "../../identity.facade";
import { HmacSessionSigner } from "../../infrastructure/hmac-session-signer";
import { CurrentPrincipal, RequireRoles } from "../auth.decorators";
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
  constructor(@Inject(InvitationService) private readonly invitationService: InvitationService) {}

  @Get("admin/invitations")
  @UseGuards(AuthGuard)
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "조직원 초대장 목록 조회 (관리자 전용)" })
  listInvitations(): Promise<InvitationView[]> {
    return this.invitationService.listInvitations();
  }

  @Post("admin/invitations")
  @HttpCode(201)
  @UseGuards(AuthGuard)
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "조직원 초대장 발급 및 이메일 발송 (관리자 전용)" })
  createInvitation(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateInvitationRequest) body: CreateInvitationRequest,
  ): Promise<CreatedInvitationView> {
    return this.invitationService.createInvitation(principal, body);
  }

  @Delete("admin/invitations/:id")
  @HttpCode(204)
  @UseGuards(AuthGuard)
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "대기 중인 초대장 취소 (관리자 전용)" })
  revokeInvitation(@Param("id") id: string): Promise<void> {
    return this.invitationService.revokeInvitation(id);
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
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<UserView> {
    const { sessionToken, user } = await this.invitationService.acceptInvitation(token, body);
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
}
