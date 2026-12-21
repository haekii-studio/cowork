import crypto from "node:crypto";
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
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
import { CurrentPrincipal, RequireRoles } from "../auth.decorators";
import type {
  LoginResponseView,
  OtpRequestResultView,
  UserSessionsListView,
  UserSessionView,
  UserView,
} from "../identity.views";
import { AuthGuard } from "../session.guard";
import {
  ChangePasswordRequest,
  CreateUserRequest,
  LoginRequest,
  RenameSessionRequest,
  ResendMfaCodeRequest,
  ResolveDeviceLimitRequest,
  UpdateUserStatusRequest,
  VerifyMfaLoginRequest,
} from "./auth.requests";
import { AuthService } from "./auth.service";

@ApiTags("auth")
@Controller("api/v1/auth")
export class AuthController {
  private static readonly DEVICE_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 3600;

  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Post("login")
  @HttpCode(200)
  @ApiOperation({
    summary: "이메일·비밀번호 1차 로그인 (2FA 또는 5대 기기 한도 도달 시 후속 챌린지 반환)",
  })
  async login(
    @ValidatedBody(LoginRequest) body: LoginRequest,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<LoginResponseView> {
    const device = AuthController.resolveDeviceContext(req, reply);
    const result = await this.authService.login(body.email, body.password, device);
    if (result.kind === "mfa") {
      return result.challenge;
    }
    if (result.kind === "device_limit") {
      return result.challenge;
    }
    this.attachSessionCookie(reply, result.sessionToken);
    return { ...result.user, mfaRequired: false, deviceLimitExceeded: false };
  }

  @Post("login/mfa")
  @HttpCode(200)
  @ApiOperation({ summary: "이메일 2단계 인증(2FA) 6자리 코드 검증 및 세션 쿠키 발급" })
  async verifyMfa(
    @ValidatedBody(VerifyMfaLoginRequest) body: VerifyMfaLoginRequest,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<LoginResponseView> {
    const device = AuthController.resolveDeviceContext(req, reply);
    const result = await this.authService.verifyMfaLogin(body.mfaToken, body.code, device);
    if (result.kind === "device_limit") {
      return result.challenge;
    }
    this.attachSessionCookie(reply, result.sessionToken);
    return { ...result.user, mfaRequired: false, deviceLimitExceeded: false };
  }

  @Post("login/mfa/resend")
  @HttpCode(200)
  @ApiOperation({ summary: "유효한 2단계 인증 세션에 대해 6자리 이메일 코드 재발송" })
  resendMfa(
    @ValidatedBody(ResendMfaCodeRequest) body: ResendMfaCodeRequest,
  ): Promise<OtpRequestResultView> {
    return this.authService.resendMfaCode(body.mfaToken);
  }

  @Post("login/resolve-device-limit")
  @HttpCode(200)
  @ApiOperation({
    summary: "5대 기기 한도 초과 시 기존 기기 1대를 선택 해제하고 현재 기기 로그인 완료",
  })
  async resolveDeviceLimit(
    @ValidatedBody(ResolveDeviceLimitRequest) body: ResolveDeviceLimitRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<UserView> {
    const { sessionToken, deviceId, user } = await this.authService.resolveDeviceLimitLogin(
      body.challengeToken,
      body.revokeSessionId,
    );
    this.attachDeviceCookie(reply, deviceId);
    this.attachSessionCookie(reply, sessionToken);
    return user;
  }

  @Post("logout")
  @HttpCode(204)
  @ApiOperation({ summary: "현재 기기 세션 폐기 및 세션 쿠키 제거" })
  async logout(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    const sessionToken = req.cookies?.[HmacSessionSigner.COOKIE_NAME];
    await this.authService.logoutSession(sessionToken, req.ip ?? null);
    const env = getEnv();
    reply.clearCookie(HmacSessionSigner.COOKIE_NAME, {
      httpOnly: true,
      sameSite: "lax",
      secure: env.SESSION_COOKIE_SECURE,
      path: "/",
    });
  }

  @Get("me")
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "현재 인증된 사용자 정보 조회" })
  me(@CurrentPrincipal() principal: AuthPrincipal): Promise<UserView> {
    return this.authService.getMe(principal);
  }

  @Post("change-password")
  @HttpCode(204)
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "현재 로그인한 사용자의 비밀번호 변경" })
  changePassword(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(ChangePasswordRequest) body: ChangePasswordRequest,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    return this.authService.changePassword(
      principal,
      body.currentPassword,
      body.newPassword,
      req.ip ?? null,
    );
  }

  @Get("sessions")
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "내 로그인 기기 세션 목록 조회 (최대 5대)" })
  listMySessions(@CurrentPrincipal() principal: AuthPrincipal): Promise<UserSessionsListView> {
    return this.authService.listMySessions(principal);
  }

  @Patch("sessions/:id")
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "내 로그인 기기 별칭 수정" })
  renameMySession(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(RenameSessionRequest) body: RenameSessionRequest,
  ): Promise<UserSessionView> {
    return this.authService.renameMySession(principal, id, body.deviceName);
  }

  @Delete("sessions/:id")
  @HttpCode(204)
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "특정 기기 세션 원격 로그아웃" })
  revokeMySession(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    return this.authService.revokeMySession(principal, id, req.ip ?? null);
  }

  @Delete("sessions")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "현재 기기를 제외한 다른 모든 기기 일괄 로그아웃" })
  async revokeOtherSessions(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Req() req: FastifyRequest,
  ): Promise<{ revokedCount: number }> {
    const revokedCount = await this.authService.revokeOtherSessions(principal, req.ip ?? null);
    return { revokedCount };
  }

  @Get("users")
  @UseGuards(AuthGuard)
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "조직 사용자 목록 조회 (활성 기기 수 포함 · 관리자 전용)" })
  listUsers(): Promise<UserView[]> {
    return this.authService.listUsers();
  }

  @Post("users")
  @HttpCode(201)
  @UseGuards(AuthGuard)
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "조직 사용자 생성 (관리자 전용)" })
  createUser(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateUserRequest) body: CreateUserRequest,
    @Req() req: FastifyRequest,
  ): Promise<UserView> {
    return this.authService.createUser(principal, body, req.ip ?? null);
  }

  @Patch("users/:id/status")
  @UseGuards(AuthGuard)
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "사용자 활성·비활성 전환 (비활성 시 모든 기기 세션·OAuth 토큰 일괄 무효화)" })
  updateUserStatus(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(UpdateUserStatusRequest) body: UpdateUserStatusRequest,
    @Req() req: FastifyRequest,
  ): Promise<UserView> {
    return this.authService.updateUserStatus(principal, id, body.isActive, req.ip ?? null);
  }

  @Get("users/:id/sessions")
  @UseGuards(AuthGuard)
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "특정 팀원의 로그인 기기 세션 목록 조회 (관리자 전용)" })
  listUserSessions(@Param("id") id: string): Promise<UserSessionsListView> {
    return this.authService.listUserSessionsForAdmin(id);
  }

  @Delete("users/:id/sessions")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "특정 팀원의 모든 기기 세션 강제 로그아웃 (관리자 전용)" })
  async revokeUserSessions(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @Req() req: FastifyRequest,
  ): Promise<{ revokedCount: number }> {
    const revokedCount = await this.authService.revokeAllUserSessionsForAdmin(
      principal,
      id,
      req.ip ?? null,
    );
    return { revokedCount };
  }

  private attachSessionCookie(reply: FastifyReply, sessionToken: string): void {
    const env = getEnv();
    reply.setCookie(HmacSessionSigner.COOKIE_NAME, sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: env.SESSION_COOKIE_SECURE,
      path: "/",
      maxAge: env.SESSION_TTL_HOURS * 3600,
    });
  }

  private attachDeviceCookie(reply: FastifyReply, deviceId: string): void {
    const env = getEnv();
    reply.setCookie(HmacSessionSigner.DEVICE_COOKIE_NAME, deviceId, {
      httpOnly: true,
      sameSite: "lax",
      secure: env.SESSION_COOKIE_SECURE,
      path: "/",
      maxAge: AuthController.DEVICE_COOKIE_MAX_AGE_SECONDS,
    });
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
        maxAge: AuthController.DEVICE_COOKIE_MAX_AGE_SECONDS,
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
