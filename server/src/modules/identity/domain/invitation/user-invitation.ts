import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { UserRole } from "../../identity.facade";

export class UserInvitation {
  readonly id!: string;
  readonly email!: string;
  readonly role!: UserRole;
  readonly roleIds!: readonly string[];
  readonly teamId!: string | null;
  readonly invitedBy!: string;
  readonly tokenHash!: string;
  readonly expiresAt!: Date;
  readonly acceptedAt!: Date | null;
  readonly revokedAt!: Date | null;
  readonly createdAt!: Date;

  private constructor(data: EntityData<UserInvitation>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    email: string;
    role: UserRole;
    roleIds?: ReadonlyArray<string>;
    teamId?: string | null;
    invitedBy: string;
    tokenHash: string;
    expiresAt: Date;
    now: Date;
  }): UserInvitation {
    const email = params.email.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      throw new DomainRuleViolation("초대할 이메일 형식이 올바르지 않습니다.", [
        { field: "email", message: "유효한 이메일 주소를 입력하세요." },
      ]);
    }
    if (params.expiresAt.getTime() <= params.now.getTime()) {
      throw new DomainRuleViolation("초대 만료 시각은 현재보다 이후여야 합니다.");
    }
    return new UserInvitation({
      id: params.id,
      email,
      role: params.role,
      roleIds: Object.freeze(Array.from(new Set((params.roleIds ?? []).filter(Boolean)))),
      teamId: params.teamId ?? null,
      invitedBy: params.invitedBy,
      tokenHash: params.tokenHash,
      expiresAt: params.expiresAt,
      acceptedAt: null,
      revokedAt: null,
      createdAt: params.now,
    });
  }

  static reconstitute(row: EntityData<UserInvitation>): UserInvitation {
    return new UserInvitation({
      ...row,
      roleIds: Object.freeze([...(row.roleIds ?? [])]),
      teamId: row.teamId ?? null,
    });
  }

  isPending(now: Date): boolean {
    return (
      this.acceptedAt === null &&
      this.revokedAt === null &&
      this.expiresAt.getTime() > now.getTime()
    );
  }

  accept(now: Date): void {
    if (!this.isPending(now)) {
      throw new DomainRuleViolation("만료되었거나 이미 처리된 초대장입니다.");
    }
    this.assign({ acceptedAt: now });
  }

  revoke(now: Date): void {
    if (this.acceptedAt !== null) {
      throw new DomainRuleViolation("이미 수락된 초대장은 취소할 수 없습니다.");
    }
    if (this.revokedAt === null) {
      this.assign({ revokedAt: now });
    }
  }

  private assign(patch: Partial<EntityData<UserInvitation>>): void {
    Object.assign(this, patch);
  }
}
