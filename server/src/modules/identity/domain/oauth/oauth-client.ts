import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { OAuthScope } from "../../identity.facade";
import { OAuthRedirectUriPolicy } from "./oauth-redirect-uri.policy";

export class OAuthClient {
  readonly id!: string;
  readonly clientId!: string;
  readonly clientSecretHash!: string | null;
  readonly appSlug!: string;
  readonly name!: string;
  readonly redirectUris!: readonly string[];
  readonly allowedOrigins!: readonly string[];
  readonly allowedScopes!: readonly OAuthScope[];
  readonly tokenEndpointAuthMethod!: OAuthTokenAuthMethod;
  readonly isDynamic!: boolean;
  readonly isActive!: boolean;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;

  private constructor(data: EntityData<OAuthClient>) {
    Object.assign(this, {
      ...data,
      redirectUris: Object.freeze([...data.redirectUris]),
      allowedOrigins: Object.freeze([...data.allowedOrigins]),
      allowedScopes: Object.freeze([...data.allowedScopes]),
      tokenEndpointAuthMethod: data.tokenEndpointAuthMethod ?? "client_secret_post",
      isDynamic: Boolean(data.isDynamic),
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
    tokenEndpointAuthMethod?: OAuthTokenAuthMethod;
    isDynamic?: boolean;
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
      tokenEndpointAuthMethod: params.tokenEndpointAuthMethod ?? "client_secret_post",
      isDynamic: Boolean(params.isDynamic),
      isActive: true,
      createdAt: params.now,
      updatedAt: params.now,
    });
  }

  static createDynamic(params: {
    id: string;
    clientId: string;
    clientSecretHash: string | null;
    name: string;
    redirectUris: ReadonlyArray<string>;
    allowedScopes: ReadonlyArray<OAuthScope>;
    tokenEndpointAuthMethod: OAuthTokenAuthMethod;
    now: Date;
  }): OAuthClient {
    const name = params.name.trim();
    if (!name || name.length > 120) {
      throw new DomainRuleViolation("클라이언트 이름은 1~120자여야 합니다.");
    }
    const validRedirects = OAuthRedirectUriPolicy.assertValidRedirectUris(params.redirectUris);
    return new OAuthClient({
      id: params.id,
      clientId: params.clientId.trim(),
      clientSecretHash: params.clientSecretHash,
      appSlug: `mcp-${params.clientId.replace(/^(?:fellow|cowork|coop)_mcp_/, "").slice(0, 16).toLowerCase()}`,
      name,
      redirectUris: validRedirects,
      allowedOrigins: [],
      allowedScopes: Array.from(new Set(params.allowedScopes)),
      tokenEndpointAuthMethod: params.tokenEndpointAuthMethod,
      isDynamic: true,
      isActive: true,
      createdAt: params.now,
      updatedAt: params.now,
    });
  }

  static reconstitute(row: EntityData<OAuthClient>): OAuthClient {
    return new OAuthClient({
      ...row,
      tokenEndpointAuthMethod: row.tokenEndpointAuthMethod ?? "client_secret_post",
      isDynamic: Boolean(row.isDynamic),
    });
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

export type OAuthTokenAuthMethod = "none" | "client_secret_post" | "client_secret_basic";
