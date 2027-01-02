import crypto from "node:crypto";
import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { PatScope } from "../../identity.facade";

export class PersonalAccessToken {
  static readonly ALL_SCOPES: readonly PatScope[] = Object.freeze([
    "mcp:read",
    "ontology:read",
    "ontology:propose",
    "ontology:write",
    "catalog:read",
    "catalog:write",
    "projects:write",
  ]);

  static readonly DEFAULT_SCOPES: readonly PatScope[] = Object.freeze([
    "mcp:read",
    "ontology:read",
    "ontology:propose",
    "catalog:read",
  ]);

  readonly id!: string;
  readonly userId!: string;
  readonly name!: string;
  readonly tokenPrefix!: string;
  readonly tokenHash!: string;
  readonly scopes!: readonly PatScope[];
  readonly allowedProjectIds!: readonly string[] | null;
  readonly expiresAt!: Date | null;
  readonly lastUsedAt!: Date | null;
  readonly revokedAt!: Date | null;
  readonly createdAt!: Date;

  private constructor(data: EntityData<PersonalAccessToken>) {
    Object.assign(this, {
      ...data,
      scopes: Object.freeze([...data.scopes]),
      allowedProjectIds: data.allowedProjectIds ? Object.freeze([...data.allowedProjectIds]) : null,
    });
  }

  static generateRawToken(): { rawToken: string; tokenPrefix: string; tokenHash: string } {
    const randomPart = crypto.randomBytes(24).toString("base64url");
    const rawToken = `fellow_pat_${randomPart}`;
    return {
      rawToken,
      tokenPrefix: rawToken.slice(0, 16),
      tokenHash: PersonalAccessToken.hash(rawToken),
    };
  }

  static hash(rawToken: string): string {
    return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
  }

  static create(params: {
    id: string;
    userId: string;
    name: string;
    tokenPrefix: string;
    tokenHash: string;
    scopes: readonly PatScope[];
    allowedProjectIds: readonly string[] | null;
    expiresAt: Date | null;
    now: Date;
  }): PersonalAccessToken {
    const name = params.name.trim();
    if (!name || name.length > 100) {
      throw new DomainRuleViolation("토큰 이름은 1~100자여야 합니다.", [
        { field: "name", message: "토큰 이름을 1~100자로 입력하세요." },
      ]);
    }
    const scopes = [...new Set(params.scopes)];
    if (scopes.length === 0) {
      throw new DomainRuleViolation("토큰에는 최소 1개 이상의 스코프가 필요합니다.", [
        { field: "scopes", message: "스코프를 1개 이상 선택하세요." },
      ]);
    }
    return new PersonalAccessToken({
      id: params.id,
      userId: params.userId,
      name,
      tokenPrefix: params.tokenPrefix,
      tokenHash: params.tokenHash,
      scopes,
      allowedProjectIds:
        params.allowedProjectIds && params.allowedProjectIds.length > 0
          ? [...new Set(params.allowedProjectIds)]
          : null,
      expiresAt: params.expiresAt,
      lastUsedAt: null,
      revokedAt: null,
      createdAt: params.now,
    });
  }

  static reconstitute(row: EntityData<PersonalAccessToken>): PersonalAccessToken {
    return new PersonalAccessToken(row);
  }

  isUsableAt(now: Date): boolean {
    if (this.revokedAt !== null) return false;
    if (this.expiresAt !== null && this.expiresAt.getTime() <= now.getTime()) {
      return false;
    }
    return true;
  }

  revoke(now: Date): void {
    this.assign({ revokedAt: now });
  }

  private assign(patch: Partial<EntityData<PersonalAccessToken>>): void {
    Object.assign(this, patch);
  }
}
