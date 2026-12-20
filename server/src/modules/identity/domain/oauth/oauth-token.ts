import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { OAuthScope } from "../../identity.facade";

export class OAuthToken {
  static readonly CODE_TTL_MS = 60 * 1000;
  static readonly ACCESS_TTL_MS = 60 * 60 * 1000;
  static readonly REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

  readonly id!: string;
  readonly grantId!: string;
  readonly tokenType!: OAuthTokenType;
  readonly tokenHash!: string;
  readonly scopes!: readonly OAuthScope[];
  readonly pkceChallenge!: string | null;
  readonly pkceMethod!: string | null;
  readonly redirectUri!: string | null;
  readonly expiresAt!: Date;
  readonly usedAt!: Date | null;
  readonly revokedAt!: Date | null;
  readonly createdAt!: Date;

  private constructor(data: EntityData<OAuthToken>) {
    Object.assign(this, {
      ...data,
      scopes: Object.freeze([...data.scopes]),
    });
  }

  static create(params: {
    id: string;
    grantId: string;
    tokenType: OAuthTokenType;
    tokenHash: string;
    scopes: ReadonlyArray<OAuthScope>;
    pkceChallenge?: string | null;
    pkceMethod?: string | null;
    redirectUri?: string | null;
    expiresAt: Date;
    now: Date;
  }): OAuthToken {
    return new OAuthToken({
      id: params.id,
      grantId: params.grantId,
      tokenType: params.tokenType,
      tokenHash: params.tokenHash,
      scopes: Array.from(new Set(params.scopes)),
      pkceChallenge: params.pkceChallenge ?? null,
      pkceMethod: params.pkceMethod ?? null,
      redirectUri: params.redirectUri ?? null,
      expiresAt: params.expiresAt,
      usedAt: null,
      revokedAt: null,
      createdAt: params.now,
    });
  }

  static reconstitute(row: EntityData<OAuthToken>): OAuthToken {
    return new OAuthToken(row);
  }

  isValid(now: Date): boolean {
    if (this.revokedAt !== null) return false;
    if (this.expiresAt.getTime() <= now.getTime()) return false;
    if (this.tokenType === "code" && this.usedAt !== null) return false;
    return true;
  }

  markUsed(now: Date): void {
    if (!this.isValid(now)) {
      throw new DomainRuleViolation("이미 사용되었거나 만료된 인가 코드입니다.");
    }
    this.assign({ usedAt: now });
  }

  revoke(now: Date): void {
    if (this.revokedAt === null) {
      this.assign({ revokedAt: now });
    }
  }

  private assign(patch: Partial<EntityData<OAuthToken>>): void {
    Object.assign(this, patch);
  }
}

export type OAuthTokenType = "code" | "access" | "refresh";
