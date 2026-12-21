import crypto from "node:crypto";
import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../../shared/error/error-code";
import { MAIL_SENDER_TOKEN, type MailSenderPort } from "../../../../shared/mail/mail-sender.port";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { emitSessionRevoked } from "../../../../shared/security/session-revocation.bus";
import { AUDIT_FACADE_TOKEN, type AuditFacade } from "../../../audit";
import { OAUTH_REPOSITORY_TOKEN, type OAuthRepository } from "../../domain/oauth/oauth.repository";
import {
  generateNumericOtp,
  sha256Hex,
  timingSafeEqualHex,
} from "../../domain/oauth/pkce.policy";
import { AuthOtp } from "../../domain/otp/auth-otp";
import {
  AUTH_OTP_REPOSITORY_TOKEN,
  type AuthOtpRepository,
} from "../../domain/otp/auth-otp.repository";
import { PASSWORD_HASHER_TOKEN, type PasswordHasher } from "../../domain/password-hasher";
import {
  parseDeviceAgent,
  type ClientDeviceContext,
} from "../../domain/session/device-agent.policy";
import { UserSession } from "../../domain/session/user-session";
import {
  USER_SESSION_REPOSITORY_TOKEN,
  type UserSessionRepository,
} from "../../domain/session/user-session.repository";
import { PersonalAccessToken } from "../../domain/token/personal-access-token";
import { User } from "../../domain/user/user";
import { USER_REPOSITORY_TOKEN, type UserRepository } from "../../domain/user/user.repository";
import type { AuthPrincipal } from "../../identity.facade";
import { HmacSessionSigner } from "../../infrastructure/hmac-session-signer";
import { IdentityErrorCode } from "../identity.error-code";
import { IDENTITY_QUERY_TOKEN, type IdentityQuery } from "../identity.query";
import type {
  LoginDeviceLimitChallengeView,
  LoginMfaChallengeView,
  OtpRequestResultView,
  UserSessionsListView,
  UserSessionView,
  UserView,
} from "../identity.views";
import type { CreateUserRequest } from "./auth.requests";

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(USER_REPOSITORY_TOKEN) private readonly userRepo: UserRepository,
    @Inject(USER_SESSION_REPOSITORY_TOKEN) private readonly sessionRepo: UserSessionRepository,
    @Inject(AUTH_OTP_REPOSITORY_TOKEN) private readonly otpRepo: AuthOtpRepository,
    @Inject(OAUTH_REPOSITORY_TOKEN) private readonly oauthRepo: OAuthRepository,
    @Inject(IDENTITY_QUERY_TOKEN) private readonly identityQuery: IdentityQuery,
    @Inject(PASSWORD_HASHER_TOKEN) private readonly passwordHasher: PasswordHasher,
    @Inject(MAIL_SENDER_TOKEN) private readonly mailSender: MailSenderPort,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(HmacSessionSigner) private readonly sessionSigner: HmacSessionSigner,
    @Optional() @Inject(AUDIT_FACADE_TOKEN) private readonly audit?: AuditFacade,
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
    device: ClientDeviceContext,
  ): Promise<
    | { kind: "authenticated"; sessionToken: string; user: UserView }
    | { kind: "mfa"; challenge: LoginMfaChallengeView }
    | { kind: "device_limit"; challenge: LoginDeviceLimitChallengeView }
  > {
    const user = await this.tx.inReadTx(() => this.userRepo.findByEmail(email));
    if (
      !user ||
      !user.isActive ||
      !user.passwordHash ||
      !this.passwordHasher.verify(password, user.passwordHash)
    ) {
      await this.safeAudit({
        actorUserId: user?.id ?? null,
        action: "auth.login.failed",
        targetType: "user",
        targetId: user?.id ?? email.trim().toLowerCase(),
        ipAddress: device.ipAddress,
        metadata: { email: email.trim().toLowerCase() },
      });
      throw new BusinessException(IdentityErrorCode.INVALID_CREDENTIALS);
    }

    const now = this.clock.now();
    const mfaRequired = await this.mailSender.isEmailMfaRequired();
    if (!mfaRequired) {
      return this.issueSessionOrDeviceLimit(user, device, now);
    }

    const delivery = await this.issueAndSendMfaOtp(user.email, now);
    const mfaToken = this.sessionSigner.signMfaChallenge(user.id, user.email, now);
    return {
      kind: "mfa",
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
    device: ClientDeviceContext,
  ): Promise<
    | { kind: "authenticated"; sessionToken: string; user: UserView }
    | { kind: "device_limit"; challenge: LoginDeviceLimitChallengeView }
  > {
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

    return this.issueSessionOrDeviceLimit(user, device, now);
  }

  /**
   * 5대 기기 한도에 도달한 로그인 시도에 대해 사용자가 선택한 기존 기기 1대를 해제하고 새 세션을 발급합니다.
   */
  async resolveDeviceLimitLogin(
    challengeToken: string,
    revokeSessionId: string,
  ): Promise<{ sessionToken: string; deviceId: string; user: UserView }> {
    const now = this.clock.now();
    const challenge = this.sessionSigner.verifyDeviceLimitChallenge(challengeToken, now);
    if (!challenge) {
      throw new BusinessException(IdentityErrorCode.INVALID_DEVICE_CHALLENGE);
    }

    const ttlMs = getEnv().SESSION_TTL_HOURS * 3600 * 1000;
    const expiresAt = new Date(now.getTime() + ttlMs);

    const { user, createdSession, revokedDeviceName } = await this.tx.inWriteTx(async () => {
      const foundUser = await this.userRepo.findById(challenge.uid);
      if (!foundUser || !foundUser.isActive) {
        throw new BusinessException(IdentityErrorCode.INVALID_DEVICE_CHALLENGE);
      }

      const target = await this.sessionRepo.findById(revokeSessionId);
      if (!target || target.userId !== foundUser.id || !target.isUsable(now)) {
        throw new BusinessException(IdentityErrorCode.SESSION_NOT_FOUND);
      }

      target.revoke("device_limit", now);
      await this.sessionRepo.save(target);

      const remaining = await this.sessionRepo.listActiveByUserId(foundUser.id, now);
      const sameDevice = remaining.find((s) => s.deviceId === challenge.deviceId);
      if (sameDevice) {
        sameDevice.revoke("replaced", now);
        await this.sessionRepo.save(sameDevice);
      } else if (remaining.length >= UserSession.MAX_ACTIVE_DEVICES) {
        throw new BusinessException(IdentityErrorCode.DEVICE_LIMIT_EXCEEDED);
      }

      const session = UserSession.create({
        id: crypto.randomUUID(),
        userId: foundUser.id,
        deviceId: challenge.deviceId,
        deviceName: challenge.deviceName,
        deviceType: challenge.deviceType,
        os: challenge.os,
        browser: challenge.browser,
        userAgent: challenge.userAgent,
        ipAddress: challenge.ipAddress,
        expiresAt,
        now,
      });
      await this.sessionRepo.save(session);

      return {
        user: foundUser,
        createdSession: session,
        revokedDeviceName: target.deviceName,
      };
    });

    emitSessionRevoked({ userId: user.id, sessionId: revokeSessionId });

    await this.safeAudit({
      actorUserId: user.id,
      action: "auth.session.revoked_for_limit",
      targetType: "user_session",
      targetId: revokeSessionId,
      ipAddress: challenge.ipAddress,
      metadata: {
        revokedDeviceName,
        newDeviceName: createdSession.deviceName,
      },
    });
    await this.safeAudit({
      actorUserId: user.id,
      action: "auth.login.succeeded",
      targetType: "user_session",
      targetId: createdSession.id,
      ipAddress: challenge.ipAddress,
      metadata: { deviceName: createdSession.deviceName, deviceType: createdSession.deviceType },
    });

    const sessionToken = this.sessionSigner.sign(user.id, createdSession.id, now);
    return {
      sessionToken,
      deviceId: createdSession.deviceId,
      user: this.toView(user),
    };
  }

  async logoutSession(sessionToken: string | undefined, ipAddress: string | null): Promise<void> {
    if (!sessionToken) return;
    const now = this.clock.now();
    const payload = this.sessionSigner.verify(sessionToken, now);
    if (!payload) return;

    const revoked = await this.tx.inWriteTx(async () => {
      const session = await this.sessionRepo.findById(payload.sid);
      if (!session || session.userId !== payload.uid || session.revokedAt !== null) {
        return null;
      }
      session.revoke("logout", now);
      await this.sessionRepo.save(session);
      return session;
    });

    emitSessionRevoked({ userId: payload.uid, sessionId: payload.sid });

    if (revoked) {
      await this.safeAudit({
        actorUserId: payload.uid,
        action: "auth.logout",
        targetType: "user_session",
        targetId: revoked.id,
        ipAddress,
        metadata: { deviceName: revoked.deviceName },
      });
    }
  }

  async authenticateSession(
    sessionToken: string,
    ipAddress: string | null = null,
  ): Promise<AuthPrincipal | null> {
    const now = this.clock.now();
    const payload = this.sessionSigner.verify(sessionToken, now);
    if (!payload) return null;

    const result = await this.tx.inReadTx(async () => {
      const [user, session] = await Promise.all([
        this.userRepo.findById(payload.uid),
        this.sessionRepo.findById(payload.sid),
      ]);
      if (!user || !user.isActive || !session || session.userId !== user.id) {
        return null;
      }
      if (!session.isUsable(now)) {
        return null;
      }
      return { user, session };
    });

    if (!result) return null;

    // 5분 주기로만 마지막 활동 시각을 갱신해 읽기 요청의 쓰기 증폭을 방지합니다.
    if (result.session.shouldTouchLastSeen(now)) {
      void this.tx
        .inWriteTx(() => this.sessionRepo.touchLastSeen(result.session.id, ipAddress, now))
        .catch(() => undefined);
    }

    return {
      userId: result.user.id,
      email: result.user.email,
      displayName: result.user.displayName,
      role: result.user.role,
      authType: "session",
      sessionId: result.session.id,
      scopes: [...PersonalAccessToken.ALL_SCOPES],
      allowedProjectIds: null,
    };
  }

  async listMySessions(principal: AuthPrincipal): Promise<UserSessionsListView> {
    const now = this.clock.now();
    const list = await this.tx.inReadTx(() =>
      this.sessionRepo.listActiveByUserId(principal.userId, now),
    );
    return {
      maxDevices: UserSession.MAX_ACTIVE_DEVICES,
      items: list.map((s) => this.toSessionView(s, principal.sessionId)),
    };
  }

  async renameMySession(
    principal: AuthPrincipal,
    sessionId: string,
    deviceName: string,
  ): Promise<UserSessionView> {
    const updated = await this.tx.inWriteTx(async () => {
      const session = await this.sessionRepo.findById(sessionId);
      if (!session || session.userId !== principal.userId || !session.isUsable(this.clock.now())) {
        throw new BusinessException(IdentityErrorCode.SESSION_NOT_FOUND);
      }
      session.rename(deviceName);
      await this.sessionRepo.save(session);
      return session;
    });
    return this.toSessionView(updated, principal.sessionId);
  }

  async revokeMySession(
    principal: AuthPrincipal,
    sessionId: string,
    ipAddress: string | null,
  ): Promise<void> {
    const now = this.clock.now();
    const revoked = await this.tx.inWriteTx(async () => {
      const session = await this.sessionRepo.findById(sessionId);
      if (!session || session.userId !== principal.userId || session.revokedAt !== null) {
        throw new BusinessException(IdentityErrorCode.SESSION_NOT_FOUND);
      }
      session.revoke("user_revoked", now);
      await this.sessionRepo.save(session);
      return session;
    });

    emitSessionRevoked({ userId: principal.userId, sessionId: revoked.id });

    await this.safeAudit({
      actorUserId: principal.userId,
      action: "auth.session.revoked",
      targetType: "user_session",
      targetId: revoked.id,
      ipAddress,
      metadata: { deviceName: revoked.deviceName },
    });
  }

  async revokeOtherSessions(principal: AuthPrincipal, ipAddress: string | null): Promise<number> {
    const now = this.clock.now();
    const revokedIds = await this.tx.inWriteTx(() =>
      this.sessionRepo.revokeAllByUserId(
        principal.userId,
        "user_revoked",
        now,
        principal.sessionId,
      ),
    );

    for (const sid of revokedIds) {
      emitSessionRevoked({ userId: principal.userId, sessionId: sid });
    }

    if (revokedIds.length > 0) {
      await this.safeAudit({
        actorUserId: principal.userId,
        action: "auth.sessions.revoked_others",
        targetType: "user",
        targetId: principal.userId,
        ipAddress,
        metadata: { revokedCount: revokedIds.length },
      });
    }
    return revokedIds.length;
  }

  async listUserSessionsForAdmin(targetUserId: string): Promise<UserSessionsListView> {
    const now = this.clock.now();
    const list = await this.tx.inReadTx(async () => {
      const target = await this.userRepo.findById(targetUserId);
      if (!target) {
        throw new BusinessException(IdentityErrorCode.USER_NOT_FOUND);
      }
      return this.sessionRepo.listActiveByUserId(targetUserId, now);
    });
    return {
      maxDevices: UserSession.MAX_ACTIVE_DEVICES,
      items: list.map((s) => this.toSessionView(s, undefined)),
    };
  }

  async revokeAllUserSessionsForAdmin(
    actor: AuthPrincipal,
    targetUserId: string,
    ipAddress: string | null,
  ): Promise<number> {
    const now = this.clock.now();
    const revokedIds = await this.tx.inWriteTx(async () => {
      const target = await this.userRepo.findById(targetUserId);
      if (!target) {
        throw new BusinessException(IdentityErrorCode.USER_NOT_FOUND);
      }
      return this.sessionRepo.revokeAllByUserId(targetUserId, "admin_revoked", now);
    });

    emitSessionRevoked({ userId: targetUserId, sessionId: null });

    await this.safeAudit({
      actorUserId: actor.userId,
      action: "admin.user.sessions_revoked",
      targetType: "user",
      targetId: targetUserId,
      ipAddress,
      metadata: { revokedCount: revokedIds.length },
    });
    return revokedIds.length;
  }

  async listUsers(): Promise<UserView[]> {
    const now = this.clock.now();
    return this.tx.inReadTx(async () => {
      const users = await this.identityQuery.listUsers();
      const counts = await this.sessionRepo.countActiveByUserIds(
        users.map((u) => u.id),
        now,
      );
      return users.map((u) => ({
        ...u,
        activeSessionCount: counts.get(u.id) ?? 0,
      }));
    });
  }

  async createUser(
    actor: AuthPrincipal,
    input: CreateUserRequest,
    ipAddress: string | null = null,
  ): Promise<UserView> {
    const created = await this.tx.inWriteTx(async () => {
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
      return user;
    });

    await this.safeAudit({
      actorUserId: actor.userId,
      action: "admin.user.created",
      targetType: "user",
      targetId: created.id,
      ipAddress,
      metadata: { email: created.email, role: created.role },
    });

    return this.toView(created);
  }

  async updateUserStatus(
    actor: AuthPrincipal,
    targetUserId: string,
    isActive: boolean,
    ipAddress: string | null = null,
  ): Promise<UserView> {
    if (actor.userId === targetUserId && !isActive) {
      throw new BusinessException(
        CommonErrorCode.FORBIDDEN,
        "본인 계정은 비활성화할 수 없습니다.",
      );
    }

    const updated = await this.tx.inWriteTx(async () => {
      const target = await this.userRepo.findById(targetUserId);
      if (!target) {
        throw new BusinessException(IdentityErrorCode.USER_NOT_FOUND);
      }
      const now = this.clock.now();
      if (isActive) {
        target.activate(now);
      } else {
        target.deactivate(now);
        // 퇴사·잠금 시 외부 인앱 OAuth 토큰과 모든 기기 로그인 세션을 즉시 무효화합니다.
        await this.oauthRepo.revokeAllByUserId(target.id, now);
        await this.sessionRepo.revokeAllByUserId(target.id, "user_deactivated", now);
      }
      await this.userRepo.save(target);
      return target;
    });

    if (!isActive) {
      emitSessionRevoked({ userId: updated.id, sessionId: null });
    }

    await this.safeAudit({
      actorUserId: actor.userId,
      action: isActive ? "admin.user.activated" : "admin.user.deactivated",
      targetType: "user",
      targetId: updated.id,
      ipAddress,
      metadata: { email: updated.email, isActive },
    });

    return this.toView(updated);
  }

  async getMe(principal: AuthPrincipal): Promise<UserView> {
    const user = await this.tx.inReadTx(() => this.userRepo.findById(principal.userId));
    if (!user) {
      throw new BusinessException(CommonErrorCode.UNAUTHORIZED);
    }
    return this.toView(user);
  }

  private async issueSessionOrDeviceLimit(
    user: User,
    device: ClientDeviceContext,
    now: Date,
  ): Promise<
    | { kind: "authenticated"; sessionToken: string; user: UserView }
    | { kind: "device_limit"; challenge: LoginDeviceLimitChallengeView }
  > {
    const parsed = parseDeviceAgent(device.userAgent);
    const ttlMs = getEnv().SESSION_TTL_HOURS * 3600 * 1000;
    const expiresAt = new Date(now.getTime() + ttlMs);

    const outcome = await this.tx.inWriteTx(async () => {
      const activeSessions = await this.sessionRepo.listActiveByUserId(user.id, now);
      const existingSameDevice = activeSessions.find((s) => s.deviceId === device.deviceId);

      // 같은 브라우저 재로그인은 기존 기기 슬롯을 교체하므로 한도를 소모하지 않습니다.
      if (existingSameDevice) {
        existingSameDevice.revoke("replaced", now);
        await this.sessionRepo.save(existingSameDevice);
      } else if (activeSessions.length >= UserSession.MAX_ACTIVE_DEVICES) {
        return { blocked: true as const, activeSessions };
      }

      const session = UserSession.create({
        id: crypto.randomUUID(),
        userId: user.id,
        deviceId: device.deviceId,
        deviceName: existingSameDevice?.deviceName ?? parsed.defaultDeviceName,
        deviceType: parsed.deviceType,
        os: parsed.os,
        browser: parsed.browser,
        userAgent: device.userAgent,
        ipAddress: device.ipAddress,
        expiresAt,
        now,
      });
      await this.sessionRepo.save(session);
      return { blocked: false as const, session, replacedId: existingSameDevice?.id ?? null };
    });

    if (outcome.blocked) {
      await this.safeAudit({
        actorUserId: user.id,
        action: "auth.login.device_limit_exceeded",
        targetType: "user",
        targetId: user.id,
        ipAddress: device.ipAddress,
        metadata: {
          activeCount: outcome.activeSessions.length,
          attemptedDevice: parsed.defaultDeviceName,
        },
      });
      const challengeToken = this.sessionSigner.signDeviceLimitChallenge(
        {
          userId: user.id,
          deviceId: device.deviceId,
          deviceName: parsed.defaultDeviceName,
          deviceType: parsed.deviceType,
          os: parsed.os,
          browser: parsed.browser,
          userAgent: device.userAgent,
          ipAddress: device.ipAddress,
        },
        now,
      );
      return {
        kind: "device_limit",
        challenge: {
          mfaRequired: false,
          deviceLimitExceeded: true,
          challengeToken,
          maxDevices: UserSession.MAX_ACTIVE_DEVICES,
          currentDevice: {
            deviceName: parsed.defaultDeviceName,
            deviceType: parsed.deviceType,
            os: parsed.os,
            browser: parsed.browser,
            ipAddress: device.ipAddress,
          },
          activeSessions: outcome.activeSessions.map((s) => this.toSessionView(s, undefined)),
        },
      };
    }

    if (outcome.replacedId) {
      emitSessionRevoked({ userId: user.id, sessionId: outcome.replacedId });
    }

    await this.safeAudit({
      actorUserId: user.id,
      action: "auth.login.succeeded",
      targetType: "user_session",
      targetId: outcome.session.id,
      ipAddress: device.ipAddress,
      metadata: {
        deviceName: outcome.session.deviceName,
        deviceType: outcome.session.deviceType,
      },
    });

    const sessionToken = this.sessionSigner.sign(user.id, outcome.session.id, now);
    return {
      kind: "authenticated",
      sessionToken,
      user: this.toView(user),
    };
  }

  async changePassword(
    principal: AuthPrincipal,
    currentPassword: string,
    newPassword: string,
    ipAddress: string | null,
  ): Promise<void> {
    const now = this.clock.now();
    await this.tx.inWriteTx(async () => {
      const user = await this.userRepo.findById(principal.userId);
      if (
        !user ||
        !user.isActive ||
        !user.passwordHash ||
        !this.passwordHasher.verify(currentPassword, user.passwordHash)
      ) {
        throw new BusinessException(
          IdentityErrorCode.INVALID_CREDENTIALS,
          "현재 비밀번호가 올바르지 않습니다.",
        );
      }
      user.setPasswordHash(this.passwordHasher.hash(newPassword), now);
      await this.userRepo.save(user);
    });

    await this.safeAudit({
      actorUserId: principal.userId,
      action: "auth.password.changed",
      targetType: "user",
      targetId: principal.userId,
      ipAddress,
    });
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
      subject: "[Co-op] 로그인 2단계 인증 코드",
      text: `Co-op 로그인 2단계 인증 코드는 ${rawCode} 입니다.\n5분 안에 입력해 주세요.`,
    });

    const isProd = getEnv().NODE_ENV === "production";
    return {
      delivered: delivery.delivered,
      expiresInSeconds: ttlSeconds,
      devCode: !isProd && !delivery.delivered ? rawCode : undefined,
    };
  }

  private async safeAudit(input: {
    actorUserId?: string | null;
    action: string;
    targetType?: string | null;
    targetId?: string | null;
    metadata?: Record<string, unknown>;
    ipAddress?: string | null;
  }): Promise<void> {
    if (!this.audit) return;
    try {
      await this.audit.record(input);
    } catch {
      // 감사 로그 저장 실패가 본 인증 흐름을 중단시키지 않도록 보호합니다.
    }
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

  private toSessionView(session: UserSession, currentSessionId?: string): UserSessionView {
    return {
      id: session.id,
      deviceId: session.deviceId,
      deviceName: session.deviceName,
      deviceType: session.deviceType,
      os: session.os,
      browser: session.browser,
      ipAddress: session.ipAddress,
      isCurrent: Boolean(currentSessionId && session.id === currentSessionId),
      createdAt: session.createdAt.toISOString(),
      lastSeenAt: session.lastSeenAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
    };
  }
}
