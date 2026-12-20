import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { MAIL_SENDER_TOKEN, type MailSenderPort } from "../../../../shared/mail/mail-sender.port";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { UserInvitation } from "../../domain/invitation/user-invitation";
import {
  USER_INVITATION_REPOSITORY_TOKEN,
  type UserInvitationRepository,
} from "../../domain/invitation/user-invitation.repository";
import { generateOpaqueToken, sha256Hex } from "../../domain/oauth/pkce.policy";
import { PASSWORD_HASHER_TOKEN, type PasswordHasher } from "../../domain/password-hasher";
import { User } from "../../domain/user/user";
import { USER_REPOSITORY_TOKEN, type UserRepository } from "../../domain/user/user.repository";
import type { AuthPrincipal } from "../../identity.facade";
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
    @Inject(PASSWORD_HASHER_TOKEN) private readonly passwordHasher: PasswordHasher,
    @Inject(MAIL_SENDER_TOKEN) private readonly mailSender: MailSenderPort,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(HmacSessionSigner) private readonly sessionSigner: HmacSessionSigner,
  ) {}

  async listInvitations(): Promise<InvitationView[]> {
    const now = this.clock.now();
    const list = await this.tx.inReadTx(() => this.invitationRepo.listAll());
    return list.map((item) => this.toView(item, now));
  }

  async createInvitation(
    actor: AuthPrincipal,
    input: CreateInvitationRequest,
  ): Promise<CreatedInvitationView> {
    const now = this.clock.now();
    const rawToken = generateOpaqueToken("den_inv_", 24);
    const expiresAt = new Date(now.getTime() + input.expiresInDays * 24 * 60 * 60 * 1000);

    const invitation = await this.tx.inWriteTx(async () => {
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

      const created = UserInvitation.create({
        id: crypto.randomUUID(),
        email: input.email,
        role: input.role,
        invitedBy: actor.userId,
        tokenHash: sha256Hex(rawToken),
        expiresAt,
        now,
      });
      await this.invitationRepo.save(created);
      return created;
    });

    const baseUrl = getEnv().DEN_PUBLIC_URL.replace(/\/+$/, "");
    const inviteUrl = `${baseUrl}/invite/${encodeURIComponent(rawToken)}`;

    // SMTP 발송은 DB 트랜잭션 바깥에서 수행합니다.
    const delivery = await this.mailSender.send({
      to: invitation.email,
      subject: "[Den] 워크스페이스 초대장이 도착했습니다",
      text: `${actor.displayName}님이 Den 워크스페이스에 초대했습니다.\n아래 링크에서 계정을 활성화하세요:\n${inviteUrl}`,
    });

    return {
      invitation: this.toView(invitation, now),
      inviteUrl,
      delivered: delivery.delivered,
    };
  }

  async revokeInvitation(id: string): Promise<void> {
    const now = this.clock.now();
    await this.tx.inWriteTx(async () => {
      const invitation = await this.invitationRepo.findById(id);
      if (!invitation) {
        throw new BusinessException(IdentityErrorCode.INVITATION_NOT_FOUND);
      }
      invitation.revoke(now);
      await this.invitationRepo.save(invitation);
    });
  }

  async previewInvitation(rawToken: string): Promise<InvitationPreviewView> {
    const now = this.clock.now();
    const invitation = await this.tx.inReadTx(() =>
      this.invitationRepo.findByTokenHash(sha256Hex(rawToken)),
    );
    if (!invitation) {
      throw new BusinessException(IdentityErrorCode.INVITATION_NOT_FOUND);
    }
    return {
      email: invitation.email,
      role: invitation.role,
      expiresAt: invitation.expiresAt.toISOString(),
      valid: invitation.isPending(now),
    };
  }

  async acceptInvitation(
    rawToken: string,
    input: AcceptInvitationRequest,
  ): Promise<{ sessionToken: string; user: UserView }> {
    const now = this.clock.now();
    const user = await this.tx.inWriteTx(async () => {
      const invitation = await this.invitationRepo.findByTokenHash(sha256Hex(rawToken));
      if (!invitation || !invitation.isPending(now)) {
        throw new BusinessException(IdentityErrorCode.INVITATION_NOT_FOUND);
      }
      const existing = await this.userRepo.findByEmail(invitation.email);
      if (existing) {
        throw new BusinessException(IdentityErrorCode.USER_ALREADY_EXISTS);
      }
      const createdUser = User.create({
        id: crypto.randomUUID(),
        email: invitation.email,
        displayName: input.displayName,
        passwordHash: input.password ? this.passwordHasher.hash(input.password) : null,
        role: invitation.role,
        now,
      });
      invitation.accept(now);
      await this.userRepo.save(createdUser);
      await this.invitationRepo.save(invitation);
      return createdUser;
    });

    const sessionToken = this.sessionSigner.sign(user.id, now);
    return {
      sessionToken,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        isActive: user.isActive,
        createdAt: user.createdAt.toISOString(),
      },
    };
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
      invitedBy: invitation.invitedBy,
      status,
      expiresAt: invitation.expiresAt.toISOString(),
      acceptedAt: invitation.acceptedAt ? invitation.acceptedAt.toISOString() : null,
      revokedAt: invitation.revokedAt ? invitation.revokedAt.toISOString() : null,
      createdAt: invitation.createdAt.toISOString(),
    };
  }
}
