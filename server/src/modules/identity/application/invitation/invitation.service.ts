import crypto from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { withPublicIdRetry } from "../../../../shared/domain/public-id";
import { BusinessException } from "../../../../shared/error/business-exception";
import { MAIL_SENDER_TOKEN, type MailSenderPort } from "../../../../shared/mail/mail-sender.port";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { AUDIT_FACADE_TOKEN, type AuditFacade } from "../../../audit";
import { UserInvitation } from "../../domain/invitation/user-invitation";
import {
  USER_INVITATION_REPOSITORY_TOKEN,
  type UserInvitationRepository,
} from "../../domain/invitation/user-invitation.repository";
import { generateOpaqueToken, sha256Hex } from "../../domain/oauth/pkce.policy";
import { PASSWORD_HASHER_TOKEN, type PasswordHasher } from "../../domain/password-hasher";
import {
  ALL_PERMISSION_KEYS,
  derivePrimarySystemRole,
  SYSTEM_ROLE_IDS,
  type PermissionKey,
} from "../../domain/role/permission-key";
import { ROLE_REPOSITORY_TOKEN, type RoleRepository } from "../../domain/role/role.repository";
import { TEAM_REPOSITORY_TOKEN, type TeamRepository } from "../../domain/team/team.repository";
import {
  parseDeviceAgent,
  type ClientDeviceContext,
} from "../../domain/session/device-agent.policy";
import { UserSession } from "../../domain/session/user-session";
import {
  USER_SESSION_REPOSITORY_TOKEN,
  type UserSessionRepository,
} from "../../domain/session/user-session.repository";
import { User } from "../../domain/user/user";
import { USER_REPOSITORY_TOKEN, type UserRepository } from "../../domain/user/user.repository";
import {
  USER_ONBOARDING_REGISTRY_TOKEN,
  type AuthPrincipal,
} from "../../identity.facade";
import type { UserOnboardingRegistry } from "../../user-onboarding.registry";
import { HmacSessionSigner } from "../../infrastructure/hmac-session-signer";
import { IdentityErrorCode } from "../identity.error-code";
import type {
  CreatedInvitationView,
  InvitationPreviewView,
  InvitationView,
  UserView,
} from "../identity.views";
import type { AcceptInvitationRequest, CreateInvitationRequest } from "./invitation.requests";

@Injectable()
export class InvitationService {
  constructor(
    @Inject(USER_INVITATION_REPOSITORY_TOKEN)
    private readonly invitationRepo: UserInvitationRepository,
    @Inject(USER_REPOSITORY_TOKEN) private readonly userRepo: UserRepository,
    @Inject(ROLE_REPOSITORY_TOKEN) private readonly roleRepo: RoleRepository,
    @Inject(TEAM_REPOSITORY_TOKEN) private readonly teamRepo: TeamRepository,
    @Inject(USER_SESSION_REPOSITORY_TOKEN) private readonly sessionRepo: UserSessionRepository,
    @Inject(PASSWORD_HASHER_TOKEN) private readonly passwordHasher: PasswordHasher,
    @Inject(MAIL_SENDER_TOKEN) private readonly mailSender: MailSenderPort,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(HmacSessionSigner) private readonly sessionSigner: HmacSessionSigner,
    @Optional() @Inject(AUDIT_FACADE_TOKEN) private readonly audit?: AuditFacade,
    @Optional()
    @Inject(USER_ONBOARDING_REGISTRY_TOKEN)
    private readonly onboardingRegistry?: UserOnboardingRegistry,
  ) {}

  async listInvitations(): Promise<InvitationView[]> {
    const now = this.clock.now();
    const list = await this.tx.inReadTx(() => this.invitationRepo.listAll());
    return list.map((item) => this.toView(item, now));
  }

  async createInvitation(
    actor: AuthPrincipal,
    input: CreateInvitationRequest,
    ipAddress: string | null = null,
  ): Promise<CreatedInvitationView> {
    const now = this.clock.now();
    const rawToken = generateOpaqueToken("den_inv_", 24);
    const expiresAt = new Date(now.getTime() + input.expiresInDays * 24 * 60 * 60 * 1000);

    const { invitation, roleName, teamName } = await this.tx.inWriteTx(async () => {
      const existingUser = await this.userRepo.findByEmail(input.email);
      if (existingUser) {
        throw new BusinessException(IdentityErrorCode.USER_ALREADY_EXISTS);
      }

      // 같은 이메일에 대기 중인 이전 초대장이 있으면 폐기 후 새 토큰을 발급합니다.
      const prior = await this.invitationRepo.findPendingByEmail(input.email);
      if (prior) {
        prior.revoke(now);
        await this.invitationRepo.save(prior);
      }

      let resolvedRoleIds: string[] = [];
      let derivedRole: "owner" | "admin" | "member" = input.role;
      let resolvedRoleName: string | null = null;
      const heldPermissions = new Set<string>(actor.permissions ?? []);
      if (input.roleIds && input.roleIds.length > 0) {
        const roles = await this.roleRepo.findByIds(input.roleIds);
        if (actor.role !== "owner" && roles.some((r) => r.isOwnerSystemRole())) {
          throw new BusinessException(IdentityErrorCode.PRIVILEGE_ESCALATION_DENIED);
        }
        // 초대장으로 owner 권한은 발급하지 않으며, 1인 1역할 원칙으로 첫 역할 1개만 저장합니다.
        const filtered = roles.filter((r) => !r.isOwnerSystemRole());
        const single = filtered[0];
        if (single) {
          if (actor.role !== "owner" && single.permissions.some((key) => !heldPermissions.has(key))) {
            throw new BusinessException(IdentityErrorCode.PRIVILEGE_ESCALATION_DENIED);
          }
          resolvedRoleIds = [single.id];
          resolvedRoleName = single.name;
          derivedRole = derivePrimarySystemRole(single.isSystem ? [single.slug] : []);
        }
      }
      if (resolvedRoleIds.length === 0) {
        const fallbackRole =
          (await this.roleRepo.findBySlug(input.role)) ??
          (await this.roleRepo.findById(SYSTEM_ROLE_IDS.member));
        if (fallbackRole) {
          if (
            actor.role !== "owner" &&
            (fallbackRole.isOwnerSystemRole() ||
              fallbackRole.permissions.some((key) => !heldPermissions.has(key)))
          ) {
            throw new BusinessException(IdentityErrorCode.PRIVILEGE_ESCALATION_DENIED);
          }
          resolvedRoleIds = [fallbackRole.id];
          resolvedRoleName = fallbackRole.name;
          derivedRole = derivePrimarySystemRole(fallbackRole.isSystem ? [fallbackRole.slug] : []);
        }
      }

      let validTeamId: string | null = null;
      let resolvedTeamName: string | null = null;
      if (input.teamId) {
        const team = await this.teamRepo.findById(input.teamId);
        if (team) {
          validTeamId = team.id;
          resolvedTeamName = team.name;
        }
      }

      const created = UserInvitation.create({
        id: crypto.randomUUID(),
        email: input.email,
        role: derivedRole,
        roleIds: resolvedRoleIds,
        teamId: validTeamId,
        invitedBy: actor.userId,
        tokenHash: sha256Hex(rawToken),
        expiresAt,
        now,
      });
      await this.invitationRepo.save(created);
      return {
        invitation: created,
        roleName: resolvedRoleName,
        teamName: resolvedTeamName,
      };
    });

    const baseUrl = getEnv().FELLOW_PUBLIC_URL.replace(/\/+$/, "");
    const inviteUrl = `${baseUrl}/invite/${encodeURIComponent(rawToken)}`;

    // SMTP 발송은 DB 트랜잭션 바깥에서 수행합니다.
    const delivery = await this.mailSender.send({
      to: invitation.email,
      subject: "[Fellow] 워크스페이스 초대장이 도착했습니다",
      text: `${actor.displayName}님이 Fellow 워크스페이스에 초대했습니다.\n아래 링크에서 계정을 활성화하세요:\n${inviteUrl}`,
      template: {
        kind: "invitation",
        inviterName: actor.displayName,
        recipientEmail: invitation.email,
        inviteUrl,
        roleName,
        teamName,
        expiresAt: invitation.expiresAt,
      },
    });

    await this.safeAudit({
      actorUserId: actor.userId,
      action: "admin.invitation.created",
      targetType: "user_invitation",
      targetId: invitation.id,
      ipAddress,
      metadata: {
        email: invitation.email,
        role: invitation.role,
        roleIds: [...invitation.roleIds],
        delivered: delivery.delivered,
      },
    });

    return {
      invitation: this.toView(invitation, now),
      inviteUrl,
      delivered: delivery.delivered,
    };
  }

  async revokeInvitation(
    actor: AuthPrincipal,
    id: string,
    ipAddress: string | null = null,
  ): Promise<void> {
    const now = this.clock.now();
    const revoked = await this.tx.inWriteTx(async () => {
      const invitation = await this.invitationRepo.findById(id);
      if (!invitation) {
        throw new BusinessException(IdentityErrorCode.INVITATION_NOT_FOUND);
      }
      invitation.revoke(now);
      await this.invitationRepo.save(invitation);
      return invitation;
    });

    await this.safeAudit({
      actorUserId: actor.userId,
      action: "admin.invitation.revoked",
      targetType: "user_invitation",
      targetId: revoked.id,
      ipAddress,
      metadata: { email: revoked.email },
    });
  }

  async previewInvitation(rawToken: string): Promise<InvitationPreviewView> {
    const now = this.clock.now();
    return this.tx.inReadTx(async () => {
      const invitation = await this.invitationRepo.findByTokenHash(sha256Hex(rawToken));
      if (!invitation || !invitation.isPending(now)) {
        throw new BusinessException(IdentityErrorCode.INVITATION_NOT_FOUND);
      }
      const roles =
        invitation.roleIds.length > 0 ? await this.roleRepo.findByIds(invitation.roleIds) : [];
      return {
        email: invitation.email,
        role: invitation.role,
        roleNames: roles.map((r) => r.name),
        expiresAt: invitation.expiresAt.toISOString(),
        valid: true,
      };
    });
  }

  async acceptInvitation(
    rawToken: string,
    input: AcceptInvitationRequest,
    device: ClientDeviceContext,
  ): Promise<{ sessionToken: string; user: UserView }> {
    const now = this.clock.now();
    const parsed = parseDeviceAgent(device.userAgent);
    const expiresAt = new Date(now.getTime() + getEnv().SESSION_TTL_HOURS * 3600 * 1000);

    const { user, session, assignedRoleIds, assignedRoleNames, assignedPermissions } =
      await withPublicIdRetry((publicId) =>
        this.tx.inWriteTx(async () => {
          const invitation = await this.invitationRepo.findByTokenHash(sha256Hex(rawToken));
          if (!invitation || !invitation.isPending(now)) {
            throw new BusinessException(IdentityErrorCode.INVITATION_NOT_FOUND);
          }
          const existing = await this.userRepo.findByEmail(invitation.email);
          if (existing) {
            throw new BusinessException(IdentityErrorCode.USER_ALREADY_EXISTS);
          }

          let roleIdsToAssign = [...invitation.roleIds];
          if (roleIdsToAssign.length === 0) {
            const fallbackRole =
              (await this.roleRepo.findBySlug(invitation.role)) ??
              (await this.roleRepo.findById(SYSTEM_ROLE_IDS.member));
            if (fallbackRole) {
              roleIdsToAssign = [fallbackRole.id];
            }
          }

          const validRoles = await this.roleRepo.findByIds(roleIdsToAssign);
          const effectiveRoleIds = validRoles.map((r) => r.id);
          const derivedPrimaryRole =
            validRoles.length > 0
              ? derivePrimarySystemRole(validRoles.filter((r) => r.isSystem).map((r) => r.slug))
              : invitation.role;

          const createdUser = User.create({
            id: crypto.randomUUID(),
            publicId,
            email: invitation.email,
            displayName: input.displayName,
            passwordHash: input.password ? this.passwordHasher.hash(input.password) : null,
            role: derivedPrimaryRole,
            now,
          });
          invitation.accept(now);
          await this.userRepo.save(createdUser);
          if (effectiveRoleIds.length > 0) {
            await this.roleRepo.replaceUserRoles(createdUser.id, effectiveRoleIds);
          }
          if (invitation.teamId) {
            const team = await this.teamRepo.findById(invitation.teamId);
            if (team) {
              await this.teamRepo.replaceUserTeams(createdUser.id, [team.id], team.id);
            }
          }
          await this.invitationRepo.save(invitation);

          const createdSession = UserSession.create({
            id: crypto.randomUUID(),
            userId: createdUser.id,
            deviceId: device.deviceId,
            deviceName: parsed.defaultDeviceName,
            deviceType: parsed.deviceType,
            os: parsed.os,
            browser: parsed.browser,
            userAgent: device.userAgent,
            ipAddress: device.ipAddress,
            expiresAt,
            now,
          });
          await this.sessionRepo.save(createdSession);
          const permSet = new Set<PermissionKey>();
          if (derivedPrimaryRole === "owner") {
            for (const key of ALL_PERMISSION_KEYS) permSet.add(key);
          } else {
            for (const role of validRoles) {
              for (const key of role.permissions) permSet.add(key);
            }
          }
          return {
            user: createdUser,
            session: createdSession,
            assignedRoleIds: effectiveRoleIds,
            assignedRoleNames: validRoles.map((r) => r.name),
            assignedPermissions: Array.from(permSet),
          };
        }),
      );

    await this.safeAudit({
      actorUserId: user.id,
      action: "auth.invitation.accepted",
      targetType: "user",
      targetId: user.id,
      ipAddress: device.ipAddress,
      metadata: {
        email: user.email,
        role: user.role,
        roleIds: assignedRoleIds,
        deviceName: session.deviceName,
      },
    });

    if (this.onboardingRegistry) {
      try {
        await this.onboardingRegistry.notify({
          userId: user.id,
          email: user.email,
          displayName: user.displayName,
          role: user.role,
          roleNames: assignedRoleNames,
          permissions: assignedPermissions,
          trigger: "invitation_accepted",
        });
      } catch {
        // 온보딩 DM 알림 실패가 초대 수락 본 흐름을 중단시키지 않도록 격리합니다.
      }
    }

    const sessionToken = this.sessionSigner.sign(user.id, session.id, now);
    return {
      sessionToken,
      user: {
        id: user.id,
        publicId: user.publicId,
        email: user.email,
        displayName: user.displayName,
        title: user.title,
        role: user.role,
        roleIds: assignedRoleIds,
        isActive: user.isActive,
        createdAt: user.createdAt.toISOString(),
      },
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
      // 감사 로그 저장 실패가 초대 처리 흐름을 중단시키지 않도록 보호합니다.
    }
  }

  private toView(invitation: UserInvitation, now: Date): InvitationView {
    let status: InvitationView["status"] = "pending";
    if (invitation.acceptedAt) status = "accepted";
    else if (invitation.revokedAt) status = "revoked";
    else if (invitation.expiresAt.getTime() <= now.getTime()) status = "expired";

    return {
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      roleIds: [...invitation.roleIds],
      teamId: invitation.teamId,
      invitedBy: invitation.invitedBy,
      status,
      expiresAt: invitation.expiresAt.toISOString(),
      acceptedAt: invitation.acceptedAt?.toISOString() ?? null,
      revokedAt: invitation.revokedAt?.toISOString() ?? null,
      createdAt: invitation.createdAt.toISOString(),
    };
  }
}
