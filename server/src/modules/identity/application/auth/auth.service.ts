import crypto from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../../shared/error/error-code";
import { MAIL_SENDER_TOKEN, type MailSenderPort } from "../../../../shared/mail/mail-sender.port";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { OAUTH_REPOSITORY_TOKEN, type OAuthRepository } from "../../domain/oauth/oauth.repository";
import {
  generateNumericOtp,
  sha256Hex,
  timingSafeEqualHex,
} from "../../domain/oauth/pkce.policy";
import { AuthOtp } from "../../domain/otp/auth-otp";
import { AUTH_OTP_REPOSITORY_TOKEN, type AuthOtpRepository } from "../../domain/otp/auth-otp.repository";
import { PASSWORD_HASHER_TOKEN, type PasswordHasher } from "../../domain/password-hasher";
import { PersonalAccessToken } from "../../domain/token/personal-access-token";
import { User } from "../../domain/user/user";
import { USER_REPOSITORY_TOKEN, type UserRepository } from "../../domain/user/user.repository";
import type { AuthPrincipal } from "../../identity.facade";
import { HmacSessionSigner } from "../../infrastructure/hmac-session-signer";
import { IdentityErrorCode } from "../identity.error-code";
import { IDENTITY_QUERY_TOKEN, type IdentityQuery } from "../identity.query";
import type { LoginMfaChallengeView, OtpRequestResultView, UserView } from "../identity.views";
import type { CreateUserRequest } from "./auth.requests";

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(USER_REPOSITORY_TOKEN) private readonly userRepo: UserRepository,
    @Inject(AUTH_OTP_REPOSITORY_TOKEN) private readonly otpRepo: AuthOtpRepository,
    @Inject(OAUTH_REPOSITORY_TOKEN) private readonly oauthRepo: OAuthRepository,
    @Inject(IDENTITY_QUERY_TOKEN) private readonly identityQuery: IdentityQuery,
    @Inject(PASSWORD_HASHER_TOKEN) private readonly passwordHasher: PasswordHasher,
    @Inject(MAIL_SENDER_TOKEN) private readonly mailSender: MailSenderPort,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(HmacSessionSigner) private readonly sessionSigner: HmacSessionSigner,
  ) {}

  async bootstrapInitialOwnerIfEmpty(params: {
    email?: string;
    password?: string;
    displayName: string;
  }): Promise<boolean> {
    if (!params.email || !params.password) {
      return false;
    }
    return this.tx.inWriteTx(async () => {
      const existingCount = await this.userRepo.countActive();
      if (existingCount > 0) {
        return false;
      }
      const owner = User.create({
        id: crypto.randomUUID(),
        email: params.email!,
        displayName: params.displayName,
        passwordHash: this.passwordHasher.hash(params.password!),
        role: "owner",
        now: this.clock.now(),
      });
      await this.userRepo.save(owner);
      this.logger.log(`초기 Owner 계정을 생성했습니다: ${owner.email}`);
      return true;
    });
  }

  async login(
    email: string,
    password: string,
  ): Promise<
    | { mfaRequired: false; sessionToken: string; user: UserView }
    | { mfaRequired: true; challenge: LoginMfaChallengeView }
  > {
    const user = await this.tx.inReadTx(() => this.userRepo.findByEmail(email));
    if (
      !user ||
      !user.isActive ||
      !user.passwordHash ||
      !this.passwordHasher.verify(password, user.passwordHash)
    ) {
      throw new BusinessException(IdentityErrorCode.INVALID_CREDENTIALS);
    }

    const now = this.clock.now();
    const mfaRequired = await this.mailSender.isEmailMfaRequired();
    if (!mfaRequired) {
      const sessionToken = this.sessionSigner.sign(user.id, now);
      return { mfaRequired: false, sessionToken, user: this.toView(user) };
    }

    const delivery = await this.issueAndSendMfaOtp(user.email, now);
    const mfaToken = this.sessionSigner.signMfaChallenge(user.id, user.email, now);
    return {
      mfaRequired: true,
      challenge: {
        mfaRequired: true,
        mfaToken,
        email: user.email,
        delivered: delivery.delivered,
        expiresInSeconds: delivery.expiresInSeconds,
        devCode: delivery.devCode,
      },
    };
  }

  async resendMfaCode(mfaToken: string): Promise<OtpRequestResultView> {
    const now = this.clock.now();
    const challenge = this.sessionSigner.verifyMfaChallenge(mfaToken, now);
    if (!challenge) {
      throw new BusinessException(
        IdentityErrorCode.INVALID_OTP,
        "2단계 인증 세션이 만료되었습니다. 다시 로그인해 주세요.",
      );
    }
    const user = await this.tx.inReadTx(() => this.userRepo.findById(challenge.uid));
    if (!user || !user.isActive) {
      throw new BusinessException(IdentityErrorCode.INVALID_OTP);
    }
    return this.issueAndSendMfaOtp(user.email, now);
  }

  async verifyMfaLogin(
    mfaToken: string,
    code: string,
  ): Promise<{ sessionToken: string; user: UserView }> {
    const now = this.clock.now();
    const challenge = this.sessionSigner.verifyMfaChallenge(mfaToken, now);
    if (!challenge) {
      throw new BusinessException(
        IdentityErrorCode.INVALID_OTP,
        "2단계 인증 세션이 만료되었습니다. 다시 로그인해 주세요.",
      );
    }

    const normalized = challenge.email.trim().toLowerCase();
    const user = await this.tx.inWriteTx(async () => {
      const otp = await this.otpRepo.findLatestActive(normalized, "login");
      if (!otp || !otp.isUsable(now)) {
        throw new BusinessException(IdentityErrorCode.INVALID_OTP);
      }

      const expectedHash = sha256Hex(`${normalized}:${code.trim()}`);
      if (!timingSafeEqualHex(otp.codeHash, expectedHash)) {
        otp.recordFailure();
        await this.otpRepo.save(otp);
        throw new BusinessException(IdentityErrorCode.INVALID_OTP);
      }

      const found = await this.userRepo.findById(challenge.uid);
      if (!found || !found.isActive) {
        throw new BusinessException(IdentityErrorCode.INVALID_OTP);
      }

      otp.markUsed(now);
      await this.otpRepo.save(otp);
      return found;
    });

    const sessionToken = this.sessionSigner.sign(user.id, now);
    return { sessionToken, user: this.toView(user) };
  }

  private async issueAndSendMfaOtp(email: string, now: Date): Promise<OtpRequestResultView> {
    const normalized = email.trim().toLowerCase();
    const ttlSeconds = Math.floor(AuthOtp.TTL_MS / 1000);
    const rawCode = generateNumericOtp(6);
    const otp = AuthOtp.create({
      id: crypto.randomUUID(),
      email: normalized,
      codeHash: sha256Hex(`${normalized}:${rawCode}`),
      purpose: "login",
      now,
    });
    await this.tx.inWriteTx(() => this.otpRepo.save(otp));

    // SMTP 네트워크 I/O는 DB 트랜잭션 바깥에서 수행합니다.
    const delivery = await this.mailSender.send({
      to: normalized,
      subject: "[Den] 로그인 2단계 인증 코드",
      text: `Den 로그인 2단계 인증 코드는 ${rawCode} 입니다.\n5분 안에 입력해 주세요.`,
    });

    const isProd = getEnv().NODE_ENV === "production";
    return {
      delivered: delivery.delivered,
      expiresInSeconds: ttlSeconds,
      devCode: !isProd && !delivery.delivered ? rawCode : undefined,
    };
  }

  async authenticateSession(sessionToken: string): Promise<AuthPrincipal | null> {
    const payload = this.sessionSigner.verify(sessionToken, this.clock.now());
    if (!payload) return null;

    const user = await this.tx.inReadTx(() => this.userRepo.findById(payload.uid));
    if (!user || !user.isActive) return null;

    return {
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      authType: "session",
      scopes: [...PersonalAccessToken.ALL_SCOPES],
      allowedProjectIds: null,
    };
  }

  listUsers(): Promise<UserView[]> {
    return this.tx.inReadTx(() => this.identityQuery.listUsers());
  }

  async createUser(input: CreateUserRequest): Promise<UserView> {
    return this.tx.inWriteTx(async () => {
      const existing = await this.userRepo.findByEmail(input.email);
      if (existing) {
        throw new BusinessException(IdentityErrorCode.USER_ALREADY_EXISTS);
      }
      const user = User.create({
        id: crypto.randomUUID(),
        email: input.email,
        displayName: input.displayName,
        passwordHash: input.password ? this.passwordHasher.hash(input.password) : null,
        role: input.role,
        now: this.clock.now(),
      });
      await this.userRepo.save(user);
      return this.toView(user);
    });
  }

  async updateUserStatus(
    actor: AuthPrincipal,
    targetUserId: string,
    isActive: boolean,
  ): Promise<UserView> {
    if (actor.userId === targetUserId && !isActive) {
      throw new BusinessException(
        CommonErrorCode.FORBIDDEN,
        "본인 계정은 비활성화할 수 없습니다.",
      );
    }

    return this.tx.inWriteTx(async () => {
      const target = await this.userRepo.findById(targetUserId);
      if (!target) {
        throw new BusinessException(IdentityErrorCode.USER_NOT_FOUND);
      }
      const now = this.clock.now();
      if (isActive) {
        target.activate(now);
      } else {
        target.deactivate(now);
        // 퇴사·잠금 시 외부 인앱에 발급된 모든 OAuth 동의와 토큰을 즉시 무효화합니다.
        await this.oauthRepo.revokeAllByUserId(target.id, now);
      }
      await this.userRepo.save(target);
      return this.toView(target);
    });
  }

  async getMe(principal: AuthPrincipal): Promise<UserView> {
    const user = await this.tx.inReadTx(() => this.userRepo.findById(principal.userId));
    if (!user) {
      throw new BusinessException(CommonErrorCode.UNAUTHORIZED);
    }
    return this.toView(user);
  }

  private toView(user: User): UserView {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      isActive: user.isActive,
      createdAt: user.createdAt.toISOString(),
    };
  }
}
