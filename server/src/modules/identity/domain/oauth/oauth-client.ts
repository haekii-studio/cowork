import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { OAuthScope } from "../../identity.facade";

export class OAuthClient {
  readonly id!: string;
  readonly clientId!: string;
  readonly clientSecretHash!: string | null;
  readonly appSlug!: string;
  readonly name!: string;
  readonly redirectUris!: readonly string[];
  readonly allowedOrigins!: readonly string[];
  readonly allowedScopes!: readonly OAuthScope[];
  readonly isActive!: boolean;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;

  private constructor(data: EntityData<OAuthClient>) {
    Object.assign(this, {
      ...data,
      redirectUris: Object.freeze([...data.redirectUris]),
      allowedOrigins: Object.freeze([...data.allowedOrigins]),
      allowedScopes: Object.freeze([...data.allowedScopes]),
    });
  }

  static create(params: {
    id: string;
    clientId: string;
    clientSecretHash: string | null;
    appSlug: string;
    name: string;
    redirectUris: ReadonlyArray<string>;
    allowedOrigins: ReadonlyArray<string>;
    allowedScopes: ReadonlyArray<OAuthScope>;
    now: Date;
  }): OAuthClient {
    const appSlug = params.appSlug.trim().toLowerCase();
    const name = params.name.trim();
    if (!appSlug || !name) {
      throw new DomainRuleViolation("OAuth 클라이언트의 앱 슬러그와 이름은 필수입니다.");
    }
    return new OAuthClient({
      id: params.id,
      clientId: params.clientId.trim(),
      clientSecretHash: params.clientSecretHash,
      appSlug,
      name,
      redirectUris: OAuthClient.normalizeUnique(params.redirectUris),
      allowedOrigins: OAuthClient.normalizeUnique(params.allowedOrigins),
      allowedScopes: Array.from(new Set(params.allowedScopes)),
      isActive: true,
      createdAt: params.now,
      updatedAt: params.now,
    });
  }

  static reconstitute(row: EntityData<OAuthClient>): OAuthClient {
    return new OAuthClient(row);
  }

  sync(
    params: {
      name: string;
      redirectUris: ReadonlyArray<string>;
      allowedOrigins: ReadonlyArray<string>;
      allowedScopes: ReadonlyArray<OAuthScope>;
      isActive: boolean;
    },
    now: Date,
  ): void {
    this.assign({
      name: params.name.trim() || this.name,
      redirectUris: Object.freeze(OAuthClient.normalizeUnique(params.redirectUris)),
      allowedOrigins: Object.freeze(OAuthClient.normalizeUnique(params.allowedOrigins)),
      allowedScopes: Object.freeze(Array.from(new Set(params.allowedScopes))),
      isActive: params.isActive,
      updatedAt: now,
    });
  }

  allowsAllScopes(requested: ReadonlyArray<OAuthScope>): boolean {
    return requested.every((scope) => this.allowedScopes.includes(scope));
  }

  private assign(patch: Partial<EntityData<OAuthClient>>): void {
    Object.assign(this, patch);
  }

  private static normalizeUnique(values: ReadonlyArray<string>): string[] {
    return Array.from(new Set(values.map((v) => v.trim()).filter(Boolean)));
  }
}
