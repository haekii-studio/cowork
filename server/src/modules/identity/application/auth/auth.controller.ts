import {
  Controller,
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
import { getEnv } from "../../../../shared/config/env";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import type { AuthPrincipal } from "../../identity.facade";
import { HmacSessionSigner } from "../../infrastructure/hmac-session-signer";
import { CurrentPrincipal, RequireRoles } from "../auth.decorators";
import type {
  LoginResponseView,
  OtpRequestResultView,
  UserView,
} from "../identity.views";
import { AuthGuard } from "../session.guard";
import {
  CreateUserRequest,
  LoginRequest,
  ResendMfaCodeRequest,
  UpdateUserStatusRequest,
  VerifyMfaLoginRequest,
} from "./auth.requests";
import { AuthService } from "./auth.service";

@ApiTags("auth")
@Controller("api/v1/auth")
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Post("login")
  @HttpCode(200)
  @ApiOperation({
    summary: "이메일·비밀번호 1차 로그인 (이메일 2단계 인증 활성 시 6자리 코드 챌린지 반환)",
  })
  async login(
    @ValidatedBody(LoginRequest) body: LoginRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<LoginResponseView> {
    const result = await this.authService.login(body.email, body.password);
    if (result.mfaRequired) {
      return result.challenge;
    }
    this.attachSessionCookie(reply, result.sessionToken);
    return { ...result.user, mfaRequired: false };
  }

  @Post("login/mfa")
  @HttpCode(200)
  @ApiOperation({ summary: "이메일 2단계 인증(2FA) 6자리 코드 검증 및 세션 쿠키 발급" })
  async verifyMfa(
    @ValidatedBody(VerifyMfaLoginRequest) body: VerifyMfaLoginRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<UserView> {
    const { sessionToken, user } = await this.authService.verifyMfaLogin(body.mfaToken, body.code);
    this.attachSessionCookie(reply, sessionToken);
    return user;
  }

  @Post("login/mfa/resend")
  @HttpCode(200)
  @ApiOperation({ summary: "유효한 2단계 인증 세션에 대해 6자리 이메일 코드 재발송" })
  resendMfa(@ValidatedBody(ResendMfaCodeRequest) body: ResendMfaCodeRequest): Promise<OtpRequestResultView> {
    return this.authService.resendMfaCode(body.mfaToken);
  }

  @Post("logout")
  @HttpCode(204)
  @ApiOperation({ summary: "로그아웃 및 세션 쿠키 제거" })
  logout(@Res({ passthrough: true }) reply: FastifyReply): void {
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

  @Get("users")
  @UseGuards(AuthGuard)
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "조직 사용자 목록 조회 (관리자 전용)" })
  listUsers(): Promise<UserView[]> {
    return this.authService.listUsers();
  }

  @Post("users")
  @HttpCode(201)
  @UseGuards(AuthGuard)
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "조직 사용자 생성 (관리자 전용)" })
  createUser(@ValidatedBody(CreateUserRequest) body: CreateUserRequest): Promise<UserView> {
    return this.authService.createUser(body);
  }

  @Patch("users/:id/status")
  @UseGuards(AuthGuard)
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "사용자 활성·비활성 전환 (비활성 시 OAuth 토큰 일괄 무효화)" })
  updateUserStatus(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(UpdateUserStatusRequest) body: UpdateUserStatusRequest,
  ): Promise<UserView> {
    return this.authService.updateUserStatus(principal, id, body.isActive);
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
}
