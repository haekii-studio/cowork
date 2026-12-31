import type { EntityData } from "../../../../shared/domain/entity-data";
import type { OAuthScope } from "../../identity.facade";

export class OAuthGrant {
  readonly id!: string;
  readonly userId!: string;
  readonly clientId!: string;
  readonly approvedScopes!: readonly OAuthScope[];
  readonly allowedProjectIds!: readonly string[] | null;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly revokedAt!: Date | null;

  private constructor(data: EntityData<OAuthGrant>) {
    Object.assign(this, {
      ...data,
      approvedScopes: Object.freeze([...data.approvedScopes]),
      allowedProjectIds:
        data.allowedProjectIds === null || data.allowedProjectIds === undefined
          ? null
          : Object.freeze([...data.allowedProjectIds]),
    });
  }

  static create(params: {
    id: string;
    userId: string;
    clientId: string;
    approvedScopes: ReadonlyArray<OAuthScope>;
    allowedProjectIds?: ReadonlyArray<string> | null;
    now: Date;
  }): OAuthGrant {
    return new OAuthGrant({
      id: params.id,
      userId: params.userId,
      clientId: params.clientId,
      approvedScopes: Array.from(new Set(params.approvedScopes)),
      allowedProjectIds:
        params.allowedProjectIds === undefined || params.allowedProjectIds === null
          ? null
          : Array.from(new Set(params.allowedProjectIds)),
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

  hasSameAllowedProjects(candidate: ReadonlyArray<string> | null): boolean {
    if (candidate === null) return this.allowedProjectIds === null;
    if (this.allowedProjectIds === null) return false;
    const a = Array.from(new Set(this.allowedProjectIds)).sort();
    const b = Array.from(new Set(candidate)).sort();
    if (a.length !== b.length) return false;
    return a.every((val, idx) => val === b[idx]);
  }

  updateAllowedProjects(allowedProjectIds: ReadonlyArray<string> | null, now: Date): void {
    this.assign({
      allowedProjectIds:
        allowedProjectIds === null
          ? null
          : Object.freeze(Array.from(new Set(allowedProjectIds))),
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
