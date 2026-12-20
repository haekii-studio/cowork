import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import { ALL_OAUTH_SCOPES, type OAuthScope, type UserRole } from "../../../identity";

export class AppManifest {
  readonly catalogItemId!: string;
  readonly launchUrl!: string;
  readonly adminUrl!: string | null;
  readonly mcpUrl!: string | null;
  readonly allowedOrigins!: readonly string[];
  readonly authMode!: AppAuthMode;
  readonly oauthClientId!: string | null;
  readonly requestedScopes!: readonly OAuthScope[];
  readonly allowedGroupIds!: readonly string[];
  readonly updatedAt!: Date;

  private constructor(data: EntityData<AppManifest>) {
    Object.assign(this, {
      ...data,
      allowedOrigins: Object.freeze([...data.allowedOrigins]),
      requestedScopes: Object.freeze([...data.requestedScopes]),
      allowedGroupIds: Object.freeze([...data.allowedGroupIds]),
    });
  }

  static create(params: {
    catalogItemId: string;
    launchUrl: string;
    adminUrl?: string | null;
    mcpUrl?: string | null;
    allowedOrigins?: ReadonlyArray<string>;
    authMode: AppAuthMode;
    oauthClientId?: string | null;
    requestedScopes?: ReadonlyArray<OAuthScope>;
    allowedGroupIds?: ReadonlyArray<string>;
    now: Date;
  }): AppManifest {
    const normalized = AppManifest.validateAndNormalize({
      launchUrl: params.launchUrl,
      adminUrl: params.adminUrl ?? null,
      mcpUrl: params.mcpUrl ?? null,
      allowedOrigins: params.allowedOrigins ?? [],
      authMode: params.authMode,
      requestedScopes: params.requestedScopes ?? [],
      allowedGroupIds: params.allowedGroupIds ?? [],
    });

    return new AppManifest({
      catalogItemId: params.catalogItemId,
      launchUrl: normalized.launchUrl,
      adminUrl: normalized.adminUrl,
      mcpUrl: normalized.mcpUrl,
      allowedOrigins: normalized.allowedOrigins,
      authMode: params.authMode,
      oauthClientId: params.authMode === "oauth" ? (params.oauthClientId ?? null) : null,
      requestedScopes: normalized.requestedScopes,
      allowedGroupIds: normalized.allowedGroupIds,
      updatedAt: params.now,
    });
  }

  static reconstitute(data: EntityData<AppManifest>): AppManifest {
    return new AppManifest(data);
  }

  update(
    patch: {
      launchUrl?: string;
      adminUrl?: string | null;
      mcpUrl?: string | null;
      allowedOrigins?: ReadonlyArray<string>;
      authMode?: AppAuthMode;
      requestedScopes?: ReadonlyArray<OAuthScope>;
      allowedGroupIds?: ReadonlyArray<string>;
    },
    now: Date,
  ): void {
    const nextAuthMode = patch.authMode ?? this.authMode;
    const normalized = AppManifest.validateAndNormalize({
      launchUrl: patch.launchUrl ?? this.launchUrl,
      adminUrl: patch.adminUrl !== undefined ? patch.adminUrl : this.adminUrl,
      mcpUrl: patch.mcpUrl !== undefined ? patch.mcpUrl : this.mcpUrl,
      allowedOrigins: patch.allowedOrigins ?? this.allowedOrigins,
      authMode: nextAuthMode,
      requestedScopes: patch.requestedScopes ?? this.requestedScopes,
      allowedGroupIds: patch.allowedGroupIds ?? this.allowedGroupIds,
    });

    this.assign({
      launchUrl: normalized.launchUrl,
      adminUrl: normalized.adminUrl,
      mcpUrl: normalized.mcpUrl,
      allowedOrigins: Object.freeze(normalized.allowedOrigins),
      authMode: nextAuthMode,
      oauthClientId: nextAuthMode === "oauth" ? this.oauthClientId : null,
      requestedScopes: Object.freeze(normalized.requestedScopes),
      allowedGroupIds: Object.freeze(normalized.allowedGroupIds),
      updatedAt: now,
    });
  }

  bindOAuthClient(clientId: string, now: Date): void {
    if (this.authMode !== "oauth") {
      throw new DomainRuleViolation("인증 모드가 oauth가 아닌 인앱에는 OAuth 클라이언트를 연결할 수 없습니다.");
    }
    this.assign({
      oauthClientId: clientId.trim(),
      updatedAt: now,
    });
  }

  /**
   * 평면 그룹 기반 접근 가능 여부를 판정합니다.
   * owner·admin은 항상 접근할 수 있으며, allowedGroupIds가 비어 있으면 모든 구성원에게 공개됩니다.
   */
  isAccessibleTo(role: UserRole, userGroupIds: ReadonlyArray<string>): boolean {
    if (role === "owner" || role === "admin") {
      return true;
    }
    if (this.allowedGroupIds.length === 0) {
      return true;
    }
    const memberSet = new Set(userGroupIds);
    return this.allowedGroupIds.some((gid) => memberSet.has(gid));
  }

  private assign(patch: Partial<EntityData<AppManifest>>): void {
    Object.assign(this, patch);
  }

  private static validateAndNormalize(input: {
    launchUrl: string;
    adminUrl: string | null;
    mcpUrl: string | null;
    allowedOrigins: ReadonlyArray<string>;
    authMode: AppAuthMode;
    requestedScopes: ReadonlyArray<OAuthScope>;
    allowedGroupIds: ReadonlyArray<string>;
  }): {
    launchUrl: string;
    adminUrl: string | null;
    mcpUrl: string | null;
    allowedOrigins: string[];
    requestedScopes: OAuthScope[];
    allowedGroupIds: string[];
  } {
    const launchParsed = AppManifest.parseHttpUrl(input.launchUrl, "launchUrl");
    const adminParsed = input.adminUrl ? AppManifest.parseHttpUrl(input.adminUrl, "adminUrl") : null;
    const mcpParsed = input.mcpUrl ? AppManifest.parseHttpUrl(input.mcpUrl, "mcpUrl") : null;

    const originSet = new Set<string>();
    originSet.add(launchParsed.origin);
    if (adminParsed) {
      originSet.add(adminParsed.origin);
    }
    for (const rawOrigin of input.allowedOrigins) {
      const trimmed = rawOrigin.trim();
      if (!trimmed) continue;
      const parsedOrigin = AppManifest.parseHttpUrl(trimmed, "allowedOrigins");
      originSet.add(parsedOrigin.origin);
    }

    let requestedScopes: OAuthScope[] = [];
    if (input.authMode === "oauth") {
      const validSet = new Set<string>(ALL_OAUTH_SCOPES);
      const filtered = input.requestedScopes.filter((s) => validSet.has(s));
      requestedScopes = filtered.length > 0 ? Array.from(new Set(filtered)) : ["identity:read"];
    }

    const allowedGroupIds = Array.from(
      new Set(input.allowedGroupIds.map((id) => id.trim()).filter(Boolean)),
    );

    return {
      launchUrl: launchParsed.toString(),
      adminUrl: adminParsed ? adminParsed.toString() : null,
      mcpUrl: mcpParsed ? mcpParsed.toString() : null,
      allowedOrigins: Array.from(originSet),
      requestedScopes,
      allowedGroupIds,
    };
  }

  private static parseHttpUrl(raw: string, field: string): URL {
    const trimmed = raw.trim();
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new DomainRuleViolation(`${field} URL 형식이 올바르지 않습니다.`, [
        { field, message: "http:// 또는 https://로 시작하는 전체 URL을 입력하세요." },
      ]);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new DomainRuleViolation(`${field}는 http 또는 https 프로토콜만 허용됩니다.`, [
        { field, message: `허용되지 않는 프로토콜: ${parsed.protocol}` },
      ]);
    }
    return parsed;
  }
}

export type AppAuthMode = "none" | "oauth";
