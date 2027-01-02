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
  Put,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { FastifyReply, FastifyRequest } from "fastify";
import { getEnv } from "../../../../shared/config/env";
import { RateLimitGuard } from "../../../../shared/web";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import type { ClientDeviceContext } from "../../domain/session/device-agent.policy";
import type { AuthPrincipal } from "../../identity.facade";
import { HmacSessionSigner } from "../../infrastructure/hmac-session-signer";
import { CurrentPrincipal, RequirePermissions } from "../auth.decorators";
import type {
  AiUsageSummaryView,
  AuthUserWithOptionalTokenView,
  LoginResponseView,
  MemberDetailView,
  OtpRequestResultView,
  SetupStatusView,
  UserSessionsListView,
  UserSessionView,
  UserView,
  WsTicketView,
} from "../identity.views";
import { AuthGuard } from "../session.guard";
import {
  ChangePasswordRequest,
  CreateUserRequest,
  InitialSetupRequest,
  LoginRequest,
  RenameSessionRequest,
  ReplaceUserRolesRequest,
  ReplaceUserTeamsRequest,
  ResendMfaCodeRequest,
  ResolveDeviceLimitRequest,
  UpdateMemberRequest,
  UpdateMyProfileRequest,
  UpdateUserStatusRequest,
  VerifyMfaLoginRequest,
} from "./auth.requests";
import { AuthService } from "./auth.service";

@ApiTags("auth")
@Controller("api/v1/auth")
export class AuthController {
  private static readonly DEVICE_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 3600;

  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Get("setup-status")
  @ApiOperation({ summary: "초기 워크스페이스 설정 필요 여부 조회 (계정 0명일 때 true)" })
  getSetupStatus(): Promise<SetupStatusView> {
    return this.authService.getSetupStatus();
  }

  @Post("setup")
  @HttpCode(201)
  @UseGuards(RateLimitGuard)
  @RateLimitGuard.limit({ bucket: "auth:setup", max: 10, windowMs: 60_000 })
  @ApiOperation({ summary: "최초 소유자(Owner) 계정 생성 및 즉시 로그인 (계정 0명일 때만 허용)" })
  async completeInitialSetup(
    @ValidatedBody(InitialSetupRequest) body: InitialSetupRequest,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<AuthUserWithOptionalTokenView> {
    const authMode = AuthController.resolveAuthMode(req, body.tokenMode);
    const device = AuthController.resolveDeviceContext(req, reply, authMode);
    const issued = await this.authService.completeInitialSetup(
      {
        displayName: body.displayName,
        email: body.email,
        password: body.password,
      },
      device,
    );
    if (authMode === "bearer") {
      return {
        ...issued.user,
        accessToken: issued.bearerToken,
        expiresAt: issued.expiresAt.toISOString(),
        sessionId: issued.sessionId,
      };
    }
    this.attachSessionCookie(reply, issued.sessionToken);
    return issued.user;
  }

  @Post("login")
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  @RateLimitGuard.limit({ bucket: "auth:login", max: 15, windowMs: 60_000 })
  @ApiOperation({
    summary: "이메일·비밀번호 1차 로그인 (2FA 또는 5대 기기 한도 도달 시 후속 챌린지 반환)",
  })
  async login(
    @ValidatedBody(LoginRequest) body: LoginRequest,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<LoginResponseView> {
    const authMode = AuthController.resolveAuthMode(req, body.tokenMode);
    const device = AuthController.resolveDeviceContext(req, reply, authMode);
    const result = await this.authService.login(body.email, body.password, device);
    if (result.kind === "mfa") {
      return result.challenge;
    }
    if (result.kind === "device_limit") {
      return result.challenge;
    }
    if (authMode === "bearer") {
      return {
        ...result.user,
        mfaRequired: false,
        deviceLimitExceeded: false,
        accessToken: result.bearerToken,
        expiresAt: result.expiresAt.toISOString(),
        sessionId: result.sessionId,
      };
    }
    this.attachSessionCookie(reply, result.sessionToken);
    return { ...result.user, mfaRequired: false, deviceLimitExceeded: false };
  }

  @Post("login/mfa")
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  @RateLimitGuard.limit({ bucket: "auth:mfa", max: 10, windowMs: 60_000 })
  @ApiOperation({ summary: "이메일 2단계 인증(2FA) 6자리 코드 검증 및 세션 쿠키/토큰 발급" })
  async verifyMfa(
    @ValidatedBody(VerifyMfaLoginRequest) body: VerifyMfaLoginRequest,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<LoginResponseView> {
    const authMode = AuthController.resolveAuthMode(req, body.tokenMode);
    const device = AuthController.resolveDeviceContext(req, reply, authMode);
    const result = await this.authService.verifyMfaLogin(body.mfaToken, body.code, device);
    if (result.kind === "device_limit") {
      return result.challenge;
    }
    if (authMode === "bearer") {
      return {
        ...result.user,
        mfaRequired: false,
        deviceLimitExceeded: false,
        accessToken: result.bearerToken,
        expiresAt: result.expiresAt.toISOString(),
        sessionId: result.sessionId,
      };
    }
    this.attachSessionCookie(reply, result.sessionToken);
    return { ...result.user, mfaRequired: false, deviceLimitExceeded: false };
  }

  @Post("login/mfa/resend")
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  @RateLimitGuard.limit({ bucket: "auth:mfa-resend", max: 5, windowMs: 60_000 })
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
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<AuthUserWithOptionalTokenView> {
    const authMode = AuthController.resolveAuthMode(req, body.tokenMode);
    const issued = await this.authService.resolveDeviceLimitLogin(
      body.challengeToken,
      body.revokeSessionId,
    );
    if (authMode === "bearer") {
      return {
        ...issued.user,
        accessToken: issued.bearerToken,
        expiresAt: issued.expiresAt.toISOString(),
        sessionId: issued.sessionId,
      };
    }
    this.attachDeviceCookie(reply, issued.deviceId);
    this.attachSessionCookie(reply, issued.sessionToken);
    return issued.user;
  }

  @Post("ws-ticket")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "단기 일회용 WebSocket 연결 티켓 발급 (TTL 30초 · 1회 소비)" })
  issueWsTicket(@CurrentPrincipal() principal: AuthPrincipal): WsTicketView {
    return this.authService.issueWsTicket(principal);
  }

  @Post("logout")
  @HttpCode(204)
  @ApiOperation({ summary: "현재 기기 세션 폐기 및 세션 쿠키/Bearer 토큰 정리" })
  async logout(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    const rawAuth = req.headers.authorization;
    const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
    const bearerToken =
      authHeader && authHeader.toLowerCase().startsWith("bearer ")
        ? authHeader.slice(7).trim()
        : undefined;
    const cookieToken = HmacSessionSigner.readSessionCookie(req.cookies);
    const tokenToRevoke =
      bearerToken && HmacSessionSigner.isBearerSessionToken(bearerToken)
        ? bearerToken
        : cookieToken;
    await this.authService.logoutSession(tokenToRevoke, req.ip ?? null);
    if (cookieToken) {
      const env = getEnv();
      reply.clearCookie(HmacSessionSigner.COOKIE_NAME, {
        httpOnly: true,
        sameSite: "lax",
        secure: env.SESSION_COOKIE_SECURE,
        path: "/",
      });
      for (const legacyCookie of HmacSessionSigner.LEGACY_COOKIE_NAMES) {
        reply.clearCookie(legacyCookie, {
          httpOnly: true,
          sameSite: "lax",
          secure: env.SESSION_COOKIE_SECURE,
          path: "/",
        });
      }
    }
  }

  @Get("me")
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "현재 인증된 사용자 정보 조회 (역할·권한·팀·당월 AI 사용량 포함)" })
  me(@CurrentPrincipal() principal: AuthPrincipal): Promise<UserView> {
    return this.authService.getMe(principal);
  }

  @Patch("me")
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "내 프로필(표시 이름·타이틀) 수정" })
  updateMe(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(UpdateMyProfileRequest) body: UpdateMyProfileRequest,
  ): Promise<UserView> {
    return this.authService.updateMyProfile(principal, body);
  }

  @Get("me/ai-usage")
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "내 당월 AI 토큰 사용량 및 한도 상태 조회 (org / personal 분리)" })
  getMyAiUsage(@CurrentPrincipal() principal: AuthPrincipal): Promise<AiUsageSummaryView> {
    return this.authService.getMyAiUsage(principal);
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
  @RequirePermissions("directory.read")
  @ApiOperation({ summary: "조직 멤버 목록 조회 (역할·팀·활성 기기 수·당월 AI 사용량 포함)" })
  listUsers(): Promise<UserView[]> {
    return this.authService.listUsers();
  }

  @Post("users")
  @HttpCode(201)
  @UseGuards(AuthGuard)
  @RequirePermissions("directory.manage")
  @ApiOperation({ summary: "조직 멤버 생성 (org.members 권한)" })
  createUser(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateUserRequest) body: CreateUserRequest,
    @Req() req: FastifyRequest,
  ): Promise<UserView> {
    return this.authService.createUser(principal, body, req.ip ?? null);
  }

  @Get("users/:id")
  @UseGuards(AuthGuard)
  @RequirePermissions("directory.read")
  @ApiOperation({ summary: "멤버 상세 조회 (프로필·역할·팀·기기 세션·당월 AI 사용량)" })
  getMemberDetail(@Param("id") id: string): Promise<MemberDetailView> {
    return this.authService.getMemberDetail(id);
  }

  @Patch("users/:id")
  @UseGuards(AuthGuard)
  @RequirePermissions("directory.manage")
  @ApiOperation({ summary: "멤버 프로필(타이틀)·월 AI 토큰 한도·하드 차단 설정 수정" })
  updateMember(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(UpdateMemberRequest) body: UpdateMemberRequest,
    @Req() req: FastifyRequest,
  ): Promise<MemberDetailView> {
    return this.authService.updateMember(principal, id, body, req.ip ?? null);
  }

  @Put("users/:id/roles")
  @UseGuards(AuthGuard)
  @RequirePermissions("roles.manage")
  @ApiOperation({ summary: "멤버 단일 역할 교체 (1인 1역할 · 마지막 활성 owner 해제 차단)" })
  replaceUserRoles(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(ReplaceUserRolesRequest) body: ReplaceUserRolesRequest,
    @Req() req: FastifyRequest,
  ): Promise<MemberDetailView> {
    return this.authService.replaceUserRoles(principal, id, body.roleIds, req.ip ?? null);
  }

  @Put("users/:id/teams")
  @UseGuards(AuthGuard)
  @RequirePermissions("directory.manage")
  @ApiOperation({ summary: "멤버 소속 팀 및 주 소속(primaryTeamId) 교체" })
  replaceUserTeams(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(ReplaceUserTeamsRequest) body: ReplaceUserTeamsRequest,
    @Req() req: FastifyRequest,
  ): Promise<MemberDetailView> {
    return this.authService.replaceUserTeams(
      principal,
      id,
      body.teamIds,
      body.primaryTeamId,
      req.ip ?? null,
    );
  }

  @Patch("users/:id/status")
  @UseGuards(AuthGuard)
  @RequirePermissions("directory.manage")
  @ApiOperation({ summary: "멤버 활성·비활성 전환 (비활성 시 모든 기기 세션·OAuth 토큰 일괄 무효화)" })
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
  @RequirePermissions("directory.read")
  @ApiOperation({ summary: "특정 멤버의 로그인 기기 세션 목록 조회" })
  listUserSessions(@Param("id") id: string): Promise<UserSessionsListView> {
    return this.authService.listUserSessionsForAdmin(id);
  }

  @Delete("users/:id/sessions/:sessionId")
  @HttpCode(204)
  @UseGuards(AuthGuard)
  @RequirePermissions("directory.manage")
  @ApiOperation({ summary: "특정 멤버의 개별 기기 세션 강제 로그아웃" })
  revokeSingleUserSession(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @Param("sessionId") sessionId: string,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    return this.authService.revokeSingleUserSessionForAdmin(
      principal,
      id,
      sessionId,
      req.ip ?? null,
    );
  }

  @Delete("users/:id/sessions")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @RequirePermissions("directory.manage")
  @ApiOperation({ summary: "특정 멤버의 모든 기기 세션 강제 로그아웃" })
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

  private static resolveAuthMode(
    req: FastifyRequest,
    bodyTokenMode?: "cookie" | "bearer",
  ): "cookie" | "bearer" {
    if (bodyTokenMode === "bearer") return "bearer";
    const rawHeader =
      req.headers["x-fellow-auth-mode"] ??
      req.headers["x-cowork-auth-mode"] ??
      req.headers["x-coop-auth-mode"] ??
      req.headers["x-den-auth-mode"];
    const headerVal = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (headerVal?.trim().toLowerCase() === "bearer") return "bearer";
    return "cookie";
  }

  private static resolveDeviceContext(
    req: FastifyRequest,
    reply: FastifyReply,
    authMode: "cookie" | "bearer",
  ): ClientDeviceContext {
    const rawDeviceHeader =
      req.headers["x-fellow-device-id"] ??
      req.headers["x-cowork-device-id"] ??
      req.headers["x-coop-device-id"] ??
      req.headers["x-den-device-id"];
    const headerDeviceId = (Array.isArray(rawDeviceHeader) ? rawDeviceHeader[0] : rawDeviceHeader)?.trim();
    const existingCookie = HmacSessionSigner.readDeviceCookie(req.cookies);

    let deviceId: string;
    if (headerDeviceId && headerDeviceId.length <= 128) {
      deviceId = headerDeviceId;
    } else if (existingCookie && existingCookie.length <= 128) {
      deviceId = existingCookie;
    } else {
      deviceId = crypto.randomUUID();
      if (authMode === "cookie") {
        const env = getEnv();
        reply.setCookie(HmacSessionSigner.DEVICE_COOKIE_NAME, deviceId, {
          httpOnly: true,
          sameSite: "lax",
          secure: env.SESSION_COOKIE_SECURE,
          path: "/",
          maxAge: AuthController.DEVICE_COOKIE_MAX_AGE_SECONDS,
        });
      }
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
