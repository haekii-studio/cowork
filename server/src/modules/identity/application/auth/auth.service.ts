import crypto from "node:crypto";
import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { withPublicIdRetry } from "../../../../shared/domain/public-id";
import { BusinessException } from "../../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../../shared/error/error-code";
import { MAIL_SENDER_TOKEN, type MailSenderPort } from "../../../../shared/mail/mail-sender.port";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import { resolveEffectivePresence } from "../../../../shared/security/presence-tracker";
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
import { PAT_REPOSITORY_TOKEN, type PatRepository } from "../../domain/token/pat.repository";
import { PersonalAccessToken } from "../../domain/token/personal-access-token";
import {
  ALL_PERMISSION_KEYS,
  derivePrimarySystemRole,
  SYSTEM_ROLE_IDS,
  type BillingSource,
  type PermissionKey,
} from "../../domain/role/permission-key";
import { ROLE_REPOSITORY_TOKEN, type RoleRepository } from "../../domain/role/role.repository";
import { TEAM_REPOSITORY_TOKEN, type TeamRepository } from "../../domain/team/team.repository";
import {
  USER_PREFERENCES_REPOSITORY_TOKEN,
  type UserPreferencesRepository,
} from "../../domain/preferences/user-preferences.repository";
import { AiQuotaPolicy } from "../../domain/user/ai-quota.policy";
import { User } from "../../domain/user/user";
import { USER_REPOSITORY_TOKEN, type UserRepository } from "../../domain/user/user.repository";
import {
  USER_ONBOARDING_REGISTRY_TOKEN,
  type AiQuotaCheckResult,
  type AuthPrincipal,
} from "../../identity.facade";
import type { UserOnboardingRegistry } from "../../user-onboarding.registry";
import { HmacSessionSigner } from "../../infrastructure/hmac-session-signer";
import { InMemoryWsTicketStore } from "../../infrastructure/in-memory-ws-ticket.store";
import { IdentityErrorCode } from "../identity.error-code";
import { IDENTITY_QUERY_TOKEN, type IdentityQuery } from "../identity.query";
import type {
  AiUsageSummaryView,
  LoginDeviceLimitChallengeView,
  LoginMfaChallengeView,
  MemberDetailView,
  OtpRequestResultView,
  SetupStatusView,
  UserSessionsListView,
  UserSessionView,
  UserView,
  WsTicketView,
} from "../identity.views";
import type {
  CreateUserRequest,
  UpdateMemberRequest,
  UpdateMyProfileRequest,
} from "./auth.requests";

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(USER_REPOSITORY_TOKEN) private readonly userRepo: UserRepository,
    @Inject(ROLE_REPOSITORY_TOKEN) private readonly roleRepo: RoleRepository,
    @Inject(TEAM_REPOSITORY_TOKEN) private readonly teamRepo: TeamRepository,
    @Inject(USER_PREFERENCES_REPOSITORY_TOKEN)
    private readonly prefsRepo: UserPreferencesRepository,
    @Inject(USER_SESSION_REPOSITORY_TOKEN) private readonly sessionRepo: UserSessionRepository,
    @Inject(PAT_REPOSITORY_TOKEN) private readonly patRepo: PatRepository,
    @Inject(AUTH_OTP_REPOSITORY_TOKEN) private readonly otpRepo: AuthOtpRepository,
    @Inject(OAUTH_REPOSITORY_TOKEN) private readonly oauthRepo: OAuthRepository,
    @Inject(IDENTITY_QUERY_TOKEN) private readonly identityQuery: IdentityQuery,
    @Inject(PASSWORD_HASHER_TOKEN) private readonly passwordHasher: PasswordHasher,
    @Inject(MAIL_SENDER_TOKEN) private readonly mailSender: MailSenderPort,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(HmacSessionSigner) private readonly sessionSigner: HmacSessionSigner,
    @Inject(InMemoryWsTicketStore) private readonly wsTicketStore: InMemoryWsTicketStore,
    @Optional() @Inject(AUDIT_FACADE_TOKEN) private readonly audit?: AuditFacade,
    @Optional()
    @Inject(USER_ONBOARDING_REGISTRY_TOKEN)
    private readonly onboardingRegistry?: UserOnboardingRegistry,
  ) {}

  async bootstrapInitialOwnerIfEmpty(params: {
    email?: string;
    password?: string;
    displayName: string;
  }): Promise<boolean> {
    if (!params.email || !params.password) {
      return false;
    }
    return withPublicIdRetry((publicId) =>
      this.tx.inWriteTx(async () => {
        const existingCount = await this.userRepo.countActive();
        if (existingCount > 0) {
          return false;
        }
        const owner = User.create({
          id: crypto.randomUUID(),
          publicId,
          email: params.email!,
          displayName: params.displayName,
          passwordHash: this.passwordHasher.hash(params.password!),
          role: "owner",
          now: this.clock.now(),
        });
        await this.userRepo.save(owner);
        const ownerRole = await this.roleRepo.findBySlug("owner");
        if (ownerRole) {
          await this.roleRepo.replaceUserRoles(owner.id, [ownerRole.id]);
        }
        this.logger.log(`초기 Owner 계정을 생성했습니다: ${owner.email}`);
        return true;
      }),
    );
  }

  async getSetupStatus(): Promise<SetupStatusView> {
    const existingCount = await this.tx.inReadTx(() => this.userRepo.countActive());
    return { needsSetup: existingCount === 0 };
  }

  async completeInitialSetup(
    params: { email: string; password: string; displayName: string },
    device: ClientDeviceContext,
  ): Promise<{
    sessionToken: string;
    bearerToken: string;
    sessionId: string;
    expiresAt: Date;
    user: UserView;
  }> {
    const now = this.clock.now();
    // 최초 소유자 생성은 계정이 0명일 때만 허용해, 설정 완료 후 임의 계정 탈취를 원천 차단합니다.
    const owner = await withPublicIdRetry((publicId) =>
      this.tx.inWriteTx(async () => {
        const existingCount = await this.userRepo.countActive();
        if (existingCount > 0) {
          throw new BusinessException(IdentityErrorCode.SETUP_ALREADY_COMPLETED);
        }
        const created = User.create({
          id: crypto.randomUUID(),
          publicId,
          email: params.email,
          displayName: params.displayName,
          passwordHash: this.passwordHasher.hash(params.password),
          role: "owner",
          now,
        });
        await this.userRepo.save(created);
        const ownerRole = await this.roleRepo.findBySlug("owner");
        if (ownerRole) {
          await this.roleRepo.replaceUserRoles(created.id, [ownerRole.id]);
        }
        return created;
      }),
    );

    const issued = await this.issueSessionOrDeviceLimit(owner, device, now, "initial_setup");
    if (issued.kind !== "authenticated") {
      throw new BusinessException(IdentityErrorCode.DEVICE_LIMIT_EXCEEDED);
    }

    await this.safeAudit({
      actorUserId: owner.id,
      action: "auth.initial_setup.completed",
      targetType: "user",
      targetId: owner.id,
      ipAddress: device.ipAddress,
      metadata: { email: owner.email },
    });

    return {
      sessionToken: issued.sessionToken,
      bearerToken: issued.bearerToken,
      sessionId: issued.sessionId,
      expiresAt: issued.expiresAt,
      user: issued.user,
    };
  }

  async login(
    email: string,
    password: string,
    device: ClientDeviceContext,
  ): Promise<
    | {
        kind: "authenticated";
        sessionToken: string;
        bearerToken: string;
        sessionId: string;
        expiresAt: Date;
        user: UserView;
      }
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
    | {
        kind: "authenticated";
        sessionToken: string;
        bearerToken: string;
        sessionId: string;
        expiresAt: Date;
        user: UserView;
      }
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
    // 실패 횟수 기록이 롤백으로 유실되지 않도록 트랜잭션 커밋 뒤 예외를 발생시킵니다.
    const outcome = await this.tx.inWriteTx(async () => {
      const otp = await this.otpRepo.findLatestActive(normalized, "login");
      if (!otp || !otp.isUsable(now)) {
        return { kind: "invalid" as const };
      }

      const expectedHash = sha256Hex(`${normalized}:${code.trim()}`);
      if (!timingSafeEqualHex(otp.codeHash, expectedHash)) {
        otp.recordFailure();
        await this.otpRepo.save(otp);
        return { kind: "invalid" as const };
      }

      const found = await this.userRepo.findById(challenge.uid);
      if (!found || !found.isActive) {
        return { kind: "invalid" as const };
      }

      otp.markUsed(now);
      await this.otpRepo.save(otp);
      return { kind: "ok" as const, user: found };
    });

    if (outcome.kind !== "ok") {
      throw new BusinessException(IdentityErrorCode.INVALID_OTP);
    }

    return this.issueSessionOrDeviceLimit(outcome.user, device, now);
  }

  /**
   * 5대 기기 한도에 도달한 로그인 시도에 대해 사용자가 선택한 기존 기기 1대를 해제하고 새 세션을 발급합니다.
   */
  async resolveDeviceLimitLogin(
    challengeToken: string,
    revokeSessionId: string,
  ): Promise<{
    sessionToken: string;
    bearerToken: string;
    sessionId: string;
    expiresAt: Date;
    deviceId: string;
    user: UserView;
  }> {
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

    await this.safeNotifyOnboarding(user, "login");

    const sessionToken = this.sessionSigner.sign(user.id, createdSession.id, now);
    const bearer = this.sessionSigner.signBearer(user.id, createdSession.id, now);
    return {
      sessionToken,
      bearerToken: bearer.token,
      sessionId: createdSession.id,
      expiresAt: bearer.expiresAt,
      deviceId: createdSession.deviceId,
      user: this.toView(user),
    };
  }

  issueWsTicket(principal: AuthPrincipal): WsTicketView {
    const authType = principal.authType === "pat" ? "pat" : "session";
    const issued = this.wsTicketStore.issue({
      userId: principal.userId,
      authType,
      sessionId: principal.sessionId ?? null,
      patId: principal.patId ?? null,
    });
    return {
      ticket: issued.ticket,
      expiresAt: issued.expiresAt.toISOString(),
      expiresInSeconds: issued.expiresInSeconds,
    };
  }

  async consumeWsTicket(
    ticket: string,
    ipAddress: string | null = null,
  ): Promise<AuthPrincipal | null> {
    const record = this.wsTicketStore.consume(ticket);
    if (!record) return null;

    const now = this.clock.now();
    const result = await this.tx.inReadTx(async () => {
      const user = await this.userRepo.findById(record.userId);
      if (!user || !user.isActive) return null;

      if (record.authType === "session") {
        if (!record.sessionId) return null;
        const session = await this.sessionRepo.findById(record.sessionId);
        if (!session || session.userId !== user.id || !session.isUsable(now)) {
          return null;
        }
        const roles = await this.roleRepo.listRolesByUserId(user.id);
        return {
          user,
          session,
          roles,
          scopes: [...PersonalAccessToken.ALL_SCOPES],
          allowedProjectIds: null as readonly string[] | null,
        };
      }

      if (!record.patId) return null;
      const pat = await this.patRepo.findById(record.patId);
      if (!pat || pat.userId !== user.id || !pat.isUsableAt(now)) {
        return null;
      }
      const roles = await this.roleRepo.listRolesByUserId(user.id);
      return {
        user,
        session: null,
        roles,
        scopes: [...pat.scopes],
        allowedProjectIds: pat.allowedProjectIds ? [...pat.allowedProjectIds] : null,
      };
    });

    if (!result) return null;

    if (result.session && result.session.shouldTouchLastSeen(now)) {
      void this.tx
        .inWriteTx(() => this.sessionRepo.touchLastSeen(result.session!.id, ipAddress, now))
        .catch(() => undefined);
    }

    const primaryRole =
      result.roles.length > 0
        ? derivePrimarySystemRole(result.roles.filter((r) => r.isSystem).map((r) => r.slug))
        : result.user.role;
    const permSet = new Set<PermissionKey>();
    if (primaryRole === "owner") {
      for (const key of ALL_PERMISSION_KEYS) permSet.add(key);
    } else {
      for (const role of result.roles) {
        for (const key of role.permissions) permSet.add(key);
      }
    }

    return {
      userId: result.user.id,
      email: result.user.email,
      displayName: result.user.displayName,
      title: result.user.title,
      role: primaryRole,
      roleIds: result.roles.map((r) => r.id),
      roleSlugs: result.roles.map((r) => r.slug),
      permissions: Array.from(permSet),
      authType: record.authType,
      sessionId: result.session?.id,
      patId: record.patId ?? undefined,
      scopes: result.scopes,
      allowedProjectIds: result.allowedProjectIds,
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
      const roles = await this.roleRepo.listRolesByUserId(user.id);
      return { user, session, roles };
    });

    if (!result) return null;

    // 5분 주기로만 마지막 활동 시각을 갱신해 읽기 요청의 쓰기 증폭을 방지합니다.
    if (result.session.shouldTouchLastSeen(now)) {
      void this.tx
        .inWriteTx(() => this.sessionRepo.touchLastSeen(result.session.id, ipAddress, now))
        .catch(() => undefined);
    }

    const primaryRole =
      result.roles.length > 0
        ? derivePrimarySystemRole(result.roles.filter((r) => r.isSystem).map((r) => r.slug))
        : result.user.role;
    const permSet = new Set<PermissionKey>();
    if (primaryRole === "owner") {
      for (const key of ALL_PERMISSION_KEYS) permSet.add(key);
    } else {
      for (const role of result.roles) {
        for (const key of role.permissions) permSet.add(key);
      }
    }

    return {
      userId: result.user.id,
      email: result.user.email,
      displayName: result.user.displayName,
      title: result.user.title,
      role: primaryRole,
      roleIds: result.roles.map((r) => r.id),
      roleSlugs: result.roles.map((r) => r.slug),
      permissions: Array.from(permSet),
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
      return this.sessionRepo.listActiveByUserId(target.id, now);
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
    const { revokedIds, targetId } = await this.tx.inWriteTx(async () => {
      const target = await this.userRepo.findById(targetUserId);
      if (!target) {
        throw new BusinessException(IdentityErrorCode.USER_NOT_FOUND);
      }
      const ids = await this.sessionRepo.revokeAllByUserId(target.id, "admin_revoked", now);
      return { revokedIds: ids, targetId: target.id };
    });

    emitSessionRevoked({ userId: targetId, sessionId: null });

    await this.safeAudit({
      actorUserId: actor.userId,
      action: "admin.user.sessions_revoked",
      targetType: "user",
      targetId,
      ipAddress,
      metadata: { revokedCount: revokedIds.length },
    });
    return revokedIds.length;
  }

  async listUsers(): Promise<UserView[]> {
    const now = this.clock.now();
    const monthKey = AiQuotaPolicy.formatMonthKey(now);
    const monthStart = AiQuotaPolicy.getMonthStartUtc(now);
    return this.tx.inReadTx(async () => {
      const users = await this.identityQuery.listUsers();
      const userIds = users.map((u) => u.id);
      const [counts, rolesByUser, membershipsByUser, activeTeams, usageByUser] = await Promise.all([
        this.sessionRepo.countActiveByUserIds(userIds, now),
        this.roleRepo.listRolesByUserIds(userIds),
        this.teamRepo.listMembershipsByUserIds(userIds),
        this.teamRepo.listActive(),
        this.identityQuery.getMonthlyTokenUsageByUserIds(userIds, monthStart),
      ]);

      const teamById = new Map(activeTeams.map((t) => [t.id, t]));
      const teamsEnabled = activeTeams.length > 0;

      return users.map((u) => {
        const assignedRoles = rolesByUser.get(u.id) ?? [];
        const memberships = (membershipsByUser.get(u.id) ?? []).filter((m) =>
          teamById.has(m.teamId),
        );
        const primary = memberships.find((m) => m.isPrimary) ?? null;
        const usage = usageByUser.get(u.id);
        const evalRes = AiQuotaPolicy.evaluate({
          usedOrgTokens: usage?.orgTotalTokens ?? 0,
          monthlyTokenLimit: u.monthlyTokenLimit ?? null,
          enforceHardBlock: Boolean(u.quotaEnforceHardBlock),
          billingSource: "org",
        });

        return {
          ...u,
          roleIds: assignedRoles.map((r) => r.id),
          roles: assignedRoles.map((r) => ({
            id: r.id,
            slug: r.slug,
            name: r.name,
            isSystem: r.isSystem,
          })),
          teams: memberships.map((m) => {
            const t = teamById.get(m.teamId)!;
            return { id: t.id, slug: t.slug, name: t.name, isPrimary: m.isPrimary };
          }),
          primaryTeamId: primary?.teamId ?? null,
          teamsEnabled,
          activeSessionCount: counts.get(u.id) ?? 0,
          aiUsage: {
            monthKey,
            orgInputTokens: usage?.orgInputTokens ?? 0,
            orgOutputTokens: usage?.orgOutputTokens ?? 0,
            orgTotalTokens: usage?.orgTotalTokens ?? 0,
            orgEstimatedCostUsd: usage?.orgEstimatedCostUsd ?? 0,
            personalInputTokens: usage?.personalInputTokens ?? 0,
            personalOutputTokens: usage?.personalOutputTokens ?? 0,
            personalTotalTokens: usage?.personalTotalTokens ?? 0,
            personalEstimatedCostUsd: usage?.personalEstimatedCostUsd ?? 0,
            monthlyTokenLimit: u.monthlyTokenLimit ?? null,
            quotaEnforceHardBlock: Boolean(u.quotaEnforceHardBlock),
            usagePercent: evalRes.usagePercent,
            status: evalRes.status,
          },
        };
      });
    });
  }

  async getMemberDetail(targetUserId: string): Promise<MemberDetailView> {
    const now = this.clock.now();
    const emailMfaEnabledByOrg = await this.mailSender.isEmailMfaRequired();
    const monthKey = AiQuotaPolicy.formatMonthKey(now);
    const monthStart = AiQuotaPolicy.getMonthStartUtc(now);

    return this.tx.inReadTx(async () => {
      const user = await this.userRepo.findById(targetUserId);
      if (!user) {
        throw new BusinessException(IdentityErrorCode.USER_NOT_FOUND);
      }
      const [roles, memberships, activeTeams, sessions, usageMap, presenceMap] = await Promise.all([
        this.roleRepo.listRolesByUserId(user.id),
        this.teamRepo.listMembershipsByUserId(user.id),
        this.teamRepo.listActive(),
        this.sessionRepo.listActiveByUserId(user.id, now),
        this.identityQuery.getMonthlyTokenUsageByUserIds([user.id], monthStart),
        this.prefsRepo.findPresenceByUserIds([user.id]),
      ]);
      const aiUsage = AuthService.buildAiUsageView(user, usageMap.get(user.id), monthKey);
      const rawPresence = presenceMap.get(user.id);
      const baseView = AuthService.buildEnrichedUserView({
        user,
        roles,
        memberships,
        activeTeams,
        activeSessionCount: sessions.length,
        aiUsage,
        presence: {
          presenceStatus: resolveEffectivePresence(user.id, rawPresence?.presenceStatus),
          statusMessage: rawPresence?.statusMessage ?? "",
          statusClearLabel: rawPresence?.statusClearLabel ?? "지우지 않음",
        },
      });

      return {
        ...baseView,
        aiUsage,
        emailMfaEnabledByOrg,
        sessions: {
          maxDevices: UserSession.MAX_ACTIVE_DEVICES,
          items: sessions.map((s) => this.toSessionView(s, undefined)),
        },
      };
    });
  }

  async updateMember(
    actor: AuthPrincipal,
    targetUserId: string,
    input: UpdateMemberRequest,
    ipAddress: string | null = null,
  ): Promise<MemberDetailView> {
    const now = this.clock.now();
    const targetId = await this.tx.inWriteTx(async () => {
      const target = await this.userRepo.findById(targetUserId);
      if (!target) {
        throw new BusinessException(IdentityErrorCode.USER_NOT_FOUND);
      }
      target.updateProfile(input, now);
      await this.userRepo.save(target);
      return target.id;
    });

    await this.safeAudit({
      actorUserId: actor.userId,
      action: "admin.user.updated",
      targetType: "user",
      targetId,
      ipAddress,
      metadata: {
        displayName: input.displayName,
        title: input.title,
        phone: input.phone,
        birthDate: input.birthDate,
        note: input.note,
        monthlyTokenLimit: input.monthlyTokenLimit,
        quotaEnforceHardBlock: input.quotaEnforceHardBlock,
      },
    });

    return this.getMemberDetail(targetId);
  }

  async replaceUserRoles(
    actor: AuthPrincipal,
    targetUserId: string,
    roleIds: ReadonlyArray<string>,
    ipAddress: string | null = null,
  ): Promise<MemberDetailView> {
    const now = this.clock.now();
    const targetId = await this.tx.inWriteTx(async () => {
      const target = await this.userRepo.findById(targetUserId);
      if (!target) {
        throw new BusinessException(IdentityErrorCode.USER_NOT_FOUND);
      }
      const chosenId = roleIds[0] ?? SYSTEM_ROLE_IDS.member;
      const chosenRole = await this.roleRepo.findById(chosenId);
      if (!chosenRole) {
        throw new BusinessException(IdentityErrorCode.ROLE_NOT_FOUND);
      }

      const currentRoles = await this.roleRepo.listRolesByUserId(target.id);
      const currentlyOwner = currentRoles.some((r) => r.isOwnerSystemRole());

      if (actor.role !== "owner") {
        if (currentlyOwner || chosenRole.isOwnerSystemRole()) {
          throw new BusinessException(IdentityErrorCode.PRIVILEGE_ESCALATION_DENIED);
        }
        const held = new Set<string>(actor.permissions ?? []);
        if (chosenRole.permissions.some((key) => !held.has(key))) {
          throw new BusinessException(IdentityErrorCode.PRIVILEGE_ESCALATION_DENIED);
        }
        if (actor.userId === target.id && !chosenRole.hasPermission("roles.manage")) {
          throw new BusinessException(IdentityErrorCode.SELF_ROLE_LOCKOUT_DENIED);
        }
      }

      const staysOwner = chosenRole.isOwnerSystemRole();

      if (currentlyOwner && !staysOwner && target.isActive) {
        const activeOwners = await this.roleRepo.countActiveUsersWithRoleSlug("owner");
        if (activeOwners <= 1) {
          throw new BusinessException(IdentityErrorCode.LAST_OWNER_REQUIRED);
        }
      }

      // 1인 1역할 모델: 단일 역할만 부여합니다.
      await this.roleRepo.replaceUserRoles(target.id, [chosenRole.id]);
      const derived = derivePrimarySystemRole(chosenRole.isSystem ? [chosenRole.slug] : []);
      target.syncPrimaryRole(derived, now);
      await this.userRepo.save(target);
      return target.id;
    });

    await this.safeAudit({
      actorUserId: actor.userId,
      action: "admin.user.roles_updated",
      targetType: "user",
      targetId,
      ipAddress,
      metadata: { roleIds: [...roleIds] },
    });

    return this.getMemberDetail(targetId);
  }

  async replaceUserTeams(
    actor: AuthPrincipal,
    targetUserId: string,
    teamIds: ReadonlyArray<string>,
    primaryTeamId: string | null | undefined,
    ipAddress: string | null = null,
  ): Promise<MemberDetailView> {
    const targetId = await this.tx.inWriteTx(async () => {
      const target = await this.userRepo.findById(targetUserId);
      if (!target) {
        throw new BusinessException(IdentityErrorCode.USER_NOT_FOUND);
      }
      const activeTeams = await this.teamRepo.listActive();
      const validIds = new Set(activeTeams.map((t) => t.id));
      const filtered = teamIds.filter((id) => validIds.has(id));
      await this.teamRepo.replaceUserTeams(target.id, filtered, primaryTeamId ?? null);
      return target.id;
    });

    await this.safeAudit({
      actorUserId: actor.userId,
      action: "admin.user.teams_updated",
      targetType: "user",
      targetId,
      ipAddress,
      metadata: { teamIds: [...teamIds], primaryTeamId: primaryTeamId ?? null },
    });

    return this.getMemberDetail(targetId);
  }

  async revokeSingleUserSessionForAdmin(
    actor: AuthPrincipal,
    targetUserId: string,
    sessionId: string,
    ipAddress: string | null = null,
  ): Promise<void> {
    const now = this.clock.now();
    const { session: revoked, targetId } = await this.tx.inWriteTx(async () => {
      const target = await this.userRepo.findById(targetUserId);
      if (!target) {
        throw new BusinessException(IdentityErrorCode.USER_NOT_FOUND);
      }
      const session = await this.sessionRepo.findById(sessionId);
      if (!session || session.userId !== target.id || session.revokedAt !== null) {
        throw new BusinessException(IdentityErrorCode.SESSION_NOT_FOUND);
      }
      session.revoke("admin_revoked", now);
      await this.sessionRepo.save(session);
      return { session, targetId: target.id };
    });

    emitSessionRevoked({ userId: targetId, sessionId: revoked.id });

    await this.safeAudit({
      actorUserId: actor.userId,
      action: "admin.user.session_revoked",
      targetType: "user_session",
      targetId: revoked.id,
      ipAddress,
      metadata: { targetUserId: targetId, deviceName: revoked.deviceName },
    });
  }

  async checkAiQuota(userId: string, billingSource: BillingSource): Promise<AiQuotaCheckResult> {
    const now = this.clock.now();
    const monthKey = AiQuotaPolicy.formatMonthKey(now);
    const monthStart = AiQuotaPolicy.getMonthStartUtc(now);
    return this.tx.inReadTx(async () => {
      const user = await this.userRepo.findById(userId);
      const usageMap = await this.identityQuery.getMonthlyTokenUsageByUserIds([userId], monthStart);
      const usage = usageMap.get(userId);
      const usedOrgTokens = usage?.orgTotalTokens ?? 0;
      const usedPersonalTokens = usage?.personalTotalTokens ?? 0;
      const limit = user?.monthlyTokenLimit ?? null;
      const enforce = Boolean(user?.quotaEnforceHardBlock);
      const evaluation = AiQuotaPolicy.evaluate({
        usedOrgTokens,
        monthlyTokenLimit: limit,
        enforceHardBlock: enforce,
        billingSource,
        lastWarn80Month: user?.quotaWarn80Month ?? null,
        lastWarn100Month: user?.quotaWarn100Month ?? null,
        monthKey,
      });

      return {
        monthKey,
        billingSource,
        usedOrgTokens,
        usedPersonalTokens,
        monthlyTokenLimit: limit,
        enforceHardBlock: enforce,
        usagePercent: evaluation.usagePercent,
        status: evaluation.status,
        shouldBlock: evaluation.shouldBlock,
        crossedWarningThreshold: evaluation.crossedWarningThreshold,
      };
    });
  }

  async consumeAiQuotaAlert(userId: string): Promise<AiQuotaCheckResult | null> {
    const now = this.clock.now();
    const monthKey = AiQuotaPolicy.formatMonthKey(now);
    const monthStart = AiQuotaPolicy.getMonthStartUtc(now);
    return this.tx.inWriteTx(async () => {
      const user = await this.userRepo.findById(userId);
      if (!user || !user.monthlyTokenLimit) return null;
      const usageMap = await this.identityQuery.getMonthlyTokenUsageByUserIds([userId], monthStart);
      const usage = usageMap.get(userId);
      const usedOrgTokens = usage?.orgTotalTokens ?? 0;
      const usedPersonalTokens = usage?.personalTotalTokens ?? 0;
      const evaluation = AiQuotaPolicy.evaluate({
        usedOrgTokens,
        monthlyTokenLimit: user.monthlyTokenLimit,
        enforceHardBlock: user.quotaEnforceHardBlock,
        billingSource: "org",
        lastWarn80Month: user.quotaWarn80Month,
        lastWarn100Month: user.quotaWarn100Month,
        monthKey,
      });
      if (!evaluation.crossedWarningThreshold) return null;

      user.markQuotaWarned(evaluation.crossedWarningThreshold, monthKey, now);
      await this.userRepo.save(user);

      return {
        monthKey,
        billingSource: "org",
        usedOrgTokens,
        usedPersonalTokens,
        monthlyTokenLimit: user.monthlyTokenLimit,
        enforceHardBlock: user.quotaEnforceHardBlock,
        usagePercent: evaluation.usagePercent,
        status: evaluation.status,
        shouldBlock: evaluation.shouldBlock,
        crossedWarningThreshold: evaluation.crossedWarningThreshold,
      };
    });
  }

  async listAdminUserIds(): Promise<string[]> {
    return this.tx.inReadTx(async () => {
      const all = await this.identityQuery.listUsers();
      const active = all.filter((u) => u.isActive);
      const roleMap = await this.roleRepo.listRolesByUserIds(active.map((u) => u.id));
      return active
        .filter((u) => {
          const roles = roleMap.get(u.id) ?? [];
          return (
            roles.some(
              (r) =>
                r.isOwnerSystemRole() ||
                r.hasPermission("directory.manage") ||
                r.hasPermission("roles.manage"),
            ) ||
            u.role === "owner" ||
            u.role === "admin"
          );
        })
        .map((u) => u.id);
    });
  }

  async createUser(
    actor: AuthPrincipal,
    input: CreateUserRequest,
    ipAddress: string | null = null,
  ): Promise<UserView> {
    const created = await withPublicIdRetry((publicId) =>
      this.tx.inWriteTx(async () => {
        const existing = await this.userRepo.findByEmail(input.email);
        if (existing) {
          throw new BusinessException(IdentityErrorCode.USER_ALREADY_EXISTS);
        }

        let resolvedRoleIds: string[] = [];
        let derivedRole = input.role;
        if (input.roleIds && input.roleIds.length > 0) {
          const roles = await this.roleRepo.findByIds(input.roleIds);
          resolvedRoleIds = roles.map((r) => r.id);
          derivedRole = derivePrimarySystemRole(roles.filter((r) => r.isSystem).map((r) => r.slug));
        } else {
          const fallbackRole =
            (await this.roleRepo.findBySlug(input.role)) ??
            (await this.roleRepo.findById(SYSTEM_ROLE_IDS.member));
          if (fallbackRole) {
            resolvedRoleIds = [fallbackRole.id];
          }
        }

        const user = User.create({
          id: crypto.randomUUID(),
          publicId,
          email: input.email,
          displayName: input.displayName,
          title: input.title,
          passwordHash: input.password ? this.passwordHasher.hash(input.password) : null,
          role: derivedRole,
          monthlyTokenLimit: input.monthlyTokenLimit ?? null,
          quotaEnforceHardBlock: input.quotaEnforceHardBlock ?? false,
          now: this.clock.now(),
        });
        await this.userRepo.save(user);
        if (resolvedRoleIds.length > 0) {
          await this.roleRepo.replaceUserRoles(user.id, resolvedRoleIds);
        }
        return user;
      }),
    );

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
      if (actor.userId === target.id && !isActive) {
        throw new BusinessException(
          CommonErrorCode.FORBIDDEN,
          "본인 계정은 비활성화할 수 없습니다.",
        );
      }
      const now = this.clock.now();
      if (isActive) {
        target.activate(now);
      } else {
        const targetRoles = await this.roleRepo.listRolesByUserId(target.id);
        if (target.isActive && targetRoles.some((r) => r.isOwnerSystemRole())) {
          const activeOwners = await this.roleRepo.countActiveUsersWithRoleSlug("owner");
          if (activeOwners <= 1) {
            throw new BusinessException(IdentityErrorCode.LAST_OWNER_REQUIRED);
          }
        }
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
    const now = this.clock.now();
    const monthKey = AiQuotaPolicy.formatMonthKey(now);
    const monthStart = AiQuotaPolicy.getMonthStartUtc(now);
    return this.tx.inReadTx(async () => {
      const user = await this.userRepo.findById(principal.userId);
      if (!user) {
        throw new BusinessException(CommonErrorCode.UNAUTHORIZED);
      }
      const [roles, memberships, activeTeams, usageMap, presenceMap] = await Promise.all([
        this.roleRepo.listRolesByUserId(user.id),
        this.teamRepo.listMembershipsByUserId(user.id),
        this.teamRepo.listActive(),
        this.identityQuery.getMonthlyTokenUsageByUserIds([user.id], monthStart),
        this.prefsRepo.findPresenceByUserIds([user.id]),
      ]);
      const aiUsage = AuthService.buildAiUsageView(user, usageMap.get(user.id), monthKey);
      return AuthService.buildEnrichedUserView({
        user,
        roles,
        memberships,
        activeTeams,
        aiUsage,
        presence: presenceMap.get(user.id),
      });
    });
  }

  async updateMyProfile(
    principal: AuthPrincipal,
    input: UpdateMyProfileRequest,
  ): Promise<UserView> {
    const now = this.clock.now();
    await this.tx.inWriteTx(async () => {
      const user = await this.userRepo.findById(principal.userId);
      if (!user || !user.isActive) {
        throw new BusinessException(CommonErrorCode.UNAUTHORIZED);
      }
      user.updateProfile(
        {
          displayName: input.displayName,
          title: input.title,
          phone: input.phone,
          birthDate: input.birthDate,
          note: input.note,
          avatarMember: input.avatarMember,
          avatarStyle: input.avatarStyle,
          avatarBgColor: input.avatarBgColor,
          avatarUrl: input.avatarUrl,
          avatarDominantColor: input.avatarDominantColor,
        },
        now,
      );
      await this.userRepo.save(user);
    });
    return this.getMe(principal);
  }

  async getMyAiUsage(principal: AuthPrincipal): Promise<AiUsageSummaryView> {
    const now = this.clock.now();
    const monthKey = AiQuotaPolicy.formatMonthKey(now);
    const monthStart = AiQuotaPolicy.getMonthStartUtc(now);
    return this.tx.inReadTx(async () => {
      const user = await this.userRepo.findById(principal.userId);
      if (!user) {
        throw new BusinessException(CommonErrorCode.UNAUTHORIZED);
      }
      const usageMap = await this.identityQuery.getMonthlyTokenUsageByUserIds([user.id], monthStart);
      return AuthService.buildAiUsageView(user, usageMap.get(user.id), monthKey);
    });
  }

  private async issueSessionOrDeviceLimit(
    user: User,
    device: ClientDeviceContext,
    now: Date,
    onboardingTrigger: "initial_setup" | "login" = "login",
  ): Promise<
    | {
        kind: "authenticated";
        sessionToken: string;
        bearerToken: string;
        sessionId: string;
        expiresAt: Date;
        user: UserView;
      }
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

    await this.safeNotifyOnboarding(user, onboardingTrigger);

    const sessionToken = this.sessionSigner.sign(user.id, outcome.session.id, now);
    const bearer = this.sessionSigner.signBearer(user.id, outcome.session.id, now);
    return {
      kind: "authenticated",
      sessionToken,
      bearerToken: bearer.token,
      sessionId: outcome.session.id,
      expiresAt: bearer.expiresAt,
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
    const expiresInMinutes = Math.max(1, Math.round(ttlSeconds / 60));
    const delivery = await this.mailSender.send({
      to: normalized,
      subject: "[Cowork] 로그인 2단계 인증 코드",
      text: `Cowork 로그인 2단계 인증 코드는 ${rawCode} 입니다.\n${expiresInMinutes}분 안에 입력해 주세요.`,
      template: {
        kind: "login_otp",
        code: rawCode,
        expiresInMinutes,
      },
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

  private async safeNotifyOnboarding(
    user: User,
    trigger: "initial_setup" | "login",
  ): Promise<void> {
    if (!this.onboardingRegistry) return;
    try {
      const roles = await this.tx.inReadTx(() => this.roleRepo.listRolesByUserId(user.id));
      const primaryRole =
        roles.length > 0
          ? derivePrimarySystemRole(roles.filter((r) => r.isSystem).map((r) => r.slug))
          : user.role;
      const permSet = new Set<PermissionKey>();
      if (primaryRole === "owner") {
        for (const key of ALL_PERMISSION_KEYS) permSet.add(key);
      } else {
        for (const role of roles) {
          for (const key of role.permissions) permSet.add(key);
        }
      }
      await this.onboardingRegistry.notify({
        userId: user.id,
        email: user.email,
        displayName: user.displayName,
        role: primaryRole,
        roleNames: roles.map((r) => r.name),
        permissions: Array.from(permSet),
        trigger,
      });
    } catch {
      // 온보딩 DM 알림 실패가 로그인 본 흐름을 중단시키지 않도록 격리합니다.
    }
  }

  private toView(user: User): UserView {
    return {
      id: user.id,
      publicId: user.publicId,
      email: user.email,
      displayName: user.displayName,
      title: user.title,
      phone: user.phone,
      birthDate: user.birthDate,
      note: user.note,
      role: user.role,
      isActive: user.isActive,
      monthlyTokenLimit: user.monthlyTokenLimit,
      quotaEnforceHardBlock: user.quotaEnforceHardBlock,
      createdAt: user.createdAt.toISOString(),
    };
  }

  private static buildAiUsageView(
    user: User,
    usage:
      | {
          orgInputTokens: number;
          orgOutputTokens: number;
          orgTotalTokens: number;
          orgEstimatedCostUsd: number;
          personalInputTokens: number;
          personalOutputTokens: number;
          personalTotalTokens: number;
          personalEstimatedCostUsd: number;
        }
      | undefined,
    monthKey: string,
  ): AiUsageSummaryView {
    const evalRes = AiQuotaPolicy.evaluate({
      usedOrgTokens: usage?.orgTotalTokens ?? 0,
      monthlyTokenLimit: user.monthlyTokenLimit,
      enforceHardBlock: user.quotaEnforceHardBlock,
      billingSource: "org",
    });
    return {
      monthKey,
      orgInputTokens: usage?.orgInputTokens ?? 0,
      orgOutputTokens: usage?.orgOutputTokens ?? 0,
      orgTotalTokens: usage?.orgTotalTokens ?? 0,
      orgEstimatedCostUsd: usage?.orgEstimatedCostUsd ?? 0,
      personalInputTokens: usage?.personalInputTokens ?? 0,
      personalOutputTokens: usage?.personalOutputTokens ?? 0,
      personalTotalTokens: usage?.personalTotalTokens ?? 0,
      personalEstimatedCostUsd: usage?.personalEstimatedCostUsd ?? 0,
      monthlyTokenLimit: user.monthlyTokenLimit,
      quotaEnforceHardBlock: user.quotaEnforceHardBlock,
      usagePercent: evalRes.usagePercent,
      status: evalRes.status,
    };
  }

  private static buildEnrichedUserView(params: {
    user: User;
    roles: ReadonlyArray<{
      id: string;
      slug: string;
      name: string;
      isSystem: boolean;
      permissions: readonly PermissionKey[];
    }>;
    memberships: ReadonlyArray<{ teamId: string; isPrimary: boolean }>;
    activeTeams: ReadonlyArray<{ id: string; slug: string; name: string }>;
    activeSessionCount?: number;
    aiUsage: AiUsageSummaryView;
    presence?: {
      presenceStatus: "online" | "away" | "dnd" | "offline";
      statusMessage: string;
      statusClearLabel: string;
    };
  }): UserView {
    const primaryRole =
      params.roles.length > 0
        ? derivePrimarySystemRole(params.roles.filter((r) => r.isSystem).map((r) => r.slug))
        : params.user.role;
    const permSet = new Set<PermissionKey>();
    if (primaryRole === "owner") {
      for (const key of ALL_PERMISSION_KEYS) permSet.add(key);
    } else {
      for (const role of params.roles) {
        for (const key of role.permissions) permSet.add(key);
      }
    }
    const teamById = new Map(params.activeTeams.map((t) => [t.id, t]));
    const validMemberships = params.memberships.filter((m) => teamById.has(m.teamId));
    const primaryTeam = validMemberships.find((m) => m.isPrimary) ?? null;

    return {
      id: params.user.id,
      publicId: params.user.publicId,
      email: params.user.email,
      displayName: params.user.displayName,
      title: params.user.title,
      phone: params.user.phone,
      birthDate: params.user.birthDate,
      note: params.user.note,
      avatarMember: params.user.avatarMember,
      avatarStyle: params.user.avatarStyle,
      avatarBgColor: params.user.avatarBgColor,
      avatarUrl: params.user.avatarUrl,
      avatarDominantColor: params.user.avatarDominantColor,
      presenceStatus: params.presence?.presenceStatus ?? "online",
      statusMessage: params.presence?.statusMessage ?? "",
      statusClearLabel: params.presence?.statusClearLabel ?? "지우지 않음",
      role: primaryRole,
      roleIds: params.roles.map((r) => r.id),
      roles: params.roles.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        isSystem: r.isSystem,
      })),
      permissions: Array.from(permSet),
      teams: validMemberships.map((m) => {
        const team = teamById.get(m.teamId)!;
        return {
          id: team.id,
          slug: team.slug,
          name: team.name,
          isPrimary: m.isPrimary,
        };
      }),
      primaryTeamId: primaryTeam?.teamId ?? null,
      teamsEnabled: params.activeTeams.length > 0,
      isActive: params.user.isActive,
      activeSessionCount: params.activeSessionCount,
      monthlyTokenLimit: params.user.monthlyTokenLimit,
      quotaEnforceHardBlock: params.user.quotaEnforceHardBlock,
      aiUsage: params.aiUsage,
      createdAt: params.user.createdAt.toISOString(),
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
