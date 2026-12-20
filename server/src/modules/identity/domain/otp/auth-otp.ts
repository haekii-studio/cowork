import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";

export class AuthOtp {
  static readonly MAX_ATTEMPTS = 5;
  static readonly TTL_MS = 5 * 60 * 1000;

  readonly id!: string;
  readonly email!: string;
  readonly codeHash!: string;
  readonly purpose!: AuthOtpPurpose;
  readonly attempts!: number;
  readonly expiresAt!: Date;
  readonly usedAt!: Date | null;
  readonly createdAt!: Date;

  private constructor(data: EntityData<AuthOtp>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    email: string;
    codeHash: string;
    purpose: AuthOtpPurpose;
    now: Date;
  }): AuthOtp {
    const email = params.email.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      throw new DomainRuleViolation("유효한 이메일 주소가 아닙니다.");
    }
    return new AuthOtp({
      id: params.id,
      email,
      codeHash: params.codeHash,
      purpose: params.purpose,
      attempts: 0,
      expiresAt: new Date(params.now.getTime() + AuthOtp.TTL_MS),
      usedAt: null,
      createdAt: params.now,
    });
  }

  static reconstitute(row: EntityData<AuthOtp>): AuthOtp {
    return new AuthOtp(row);
  }

  isUsable(now: Date): boolean {
    return (
      this.usedAt === null &&
      this.attempts < AuthOtp.MAX_ATTEMPTS &&
      this.expiresAt.getTime() > now.getTime()
    );
  }

  recordFailure(): void {
    this.assign({ attempts: this.attempts + 1 });
  }

  markUsed(now: Date): void {
    if (!this.isUsable(now)) {
      throw new DomainRuleViolation("만료되었거나 시도 횟수를 초과한 인증 코드입니다.");
    }
    this.assign({ usedAt: now });
  }

  private assign(patch: Partial<EntityData<AuthOtp>>): void {
    Object.assign(this, patch);
  }
}

export type AuthOtpPurpose = "login" | "password_reset";
