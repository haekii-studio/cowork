import type { EntityData } from "../../../../shared/domain/entity-data";
import type { OAuthScope } from "../../identity.facade";

export class OAuthGrant {
  readonly id!: string;
  readonly userId!: string;
  readonly clientId!: string;
  readonly approvedScopes!: readonly OAuthScope[];
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly revokedAt!: Date | null;

  private constructor(data: EntityData<OAuthGrant>) {
    Object.assign(this, {
      ...data,
      approvedScopes: Object.freeze([...data.approvedScopes]),
    });
  }

  static create(params: {
    id: string;
    userId: string;
    clientId: string;
    approvedScopes: ReadonlyArray<OAuthScope>;
    now: Date;
  }): OAuthGrant {
    return new OAuthGrant({
      id: params.id,
      userId: params.userId,
      clientId: params.clientId,
      approvedScopes: Array.from(new Set(params.approvedScopes)),
      createdAt: params.now,
      updatedAt: params.now,
      revokedAt: null,
    });
  }

  static reconstitute(row: EntityData<OAuthGrant>): OAuthGrant {
    return new OAuthGrant(row);
  }

  isActive(): boolean {
    return this.revokedAt === null;
  }

  coversScopes(requested: ReadonlyArray<OAuthScope>): boolean {
    return this.isActive() && requested.every((scope) => this.approvedScopes.includes(scope));
  }

  mergeScopes(nextScopes: ReadonlyArray<OAuthScope>, now: Date): void {
    const merged = Array.from(new Set([...this.approvedScopes, ...nextScopes]));
    this.assign({
      approvedScopes: Object.freeze(merged),
      updatedAt: now,
    });
  }

  revoke(now: Date): void {
    if (this.revokedAt === null) {
      this.assign({ revokedAt: now, updatedAt: now });
    }
  }

  private assign(patch: Partial<EntityData<OAuthGrant>>): void {
    Object.assign(this, patch);
  }
}
