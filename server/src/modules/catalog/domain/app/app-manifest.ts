import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import { ALL_OAUTH_SCOPES, type OAuthScope, type UserRole } from "../../../identity";

export class AppManifest {
  private static readonly VALID_CAPABILITIES = new Set<AppCapability>([
    "ui",
    "mcp",
    "a2ui",
    "skill",
  ]);
  private static readonly VALID_BROWSER_PERMISSIONS = new Set<AppBrowserPermission>([
    "microphone",
  ]);

  readonly catalogItemId!: string;
  readonly launchUrl!: string;
  readonly adminUrl!: string | null;
  readonly mcpUrl!: string | null;
  readonly allowedOrigins!: readonly string[];
  readonly authMode!: AppAuthMode;
  readonly oauthClientId!: string | null;
  readonly requestedScopes!: readonly OAuthScope[];
  readonly browserPermissions!: readonly AppBrowserPermission[];
  readonly allowedGroupIds!: readonly string[];
  readonly capabilities!: readonly AppCapability[];
  readonly approvalStatus!: AppApprovalStatus;
  readonly pendingManifestJson!: PendingAppManifestUpdate | null;
  readonly sourceRepoId!: string | null;
  readonly sourcePath!: string | null;
  readonly sourceDisconnected!: boolean;
  readonly sourceDisconnectedReason!: string | null;
  readonly updatedAt!: Date;

  private constructor(data: EntityData<AppManifest>) {
    Object.assign(this, {
      ...data,
      allowedOrigins: Object.freeze([...data.allowedOrigins]),
      requestedScopes: Object.freeze([...data.requestedScopes]),
      browserPermissions: Object.freeze([...data.browserPermissions]),
      allowedGroupIds: Object.freeze([...data.allowedGroupIds]),
      capabilities: Object.freeze([...data.capabilities]),
      pendingManifestJson: data.pendingManifestJson
        ? Object.freeze(structuredClone(data.pendingManifestJson))
        : null,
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
    browserPermissions?: ReadonlyArray<AppBrowserPermission>;
    allowedGroupIds?: ReadonlyArray<string>;
    capabilities?: ReadonlyArray<AppCapability>;
    approvalStatus?: AppApprovalStatus;
    pendingManifestJson?: PendingAppManifestUpdate | null;
    sourceRepoId?: string | null;
    sourcePath?: string | null;
    sourceDisconnected?: boolean;
    sourceDisconnectedReason?: string | null;
    now: Date;
  }): AppManifest {
    const normalized = AppManifest.validateAndNormalize({
      launchUrl: params.launchUrl,
      adminUrl: params.adminUrl ?? null,
      mcpUrl: params.mcpUrl ?? null,
      allowedOrigins: params.allowedOrigins ?? [],
      authMode: params.authMode,
      requestedScopes: params.requestedScopes ?? [],
      browserPermissions: params.browserPermissions ?? [],
      allowedGroupIds: params.allowedGroupIds ?? [],
      capabilities: params.capabilities,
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
      browserPermissions: normalized.browserPermissions,
      allowedGroupIds: normalized.allowedGroupIds,
      capabilities: normalized.capabilities,
      approvalStatus: params.approvalStatus ?? "approved",
      pendingManifestJson: params.pendingManifestJson ?? null,
      sourceRepoId: params.sourceRepoId ?? null,
      sourcePath: params.sourcePath ?? null,
      sourceDisconnected: Boolean(params.sourceDisconnected),
      sourceDisconnectedReason: params.sourceDisconnectedReason ?? null,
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
      browserPermissions?: ReadonlyArray<AppBrowserPermission>;
      allowedGroupIds?: ReadonlyArray<string>;
      capabilities?: ReadonlyArray<AppCapability>;
      sourceRepoId?: string | null;
      sourcePath?: string | null;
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
      browserPermissions: patch.browserPermissions ?? this.browserPermissions,
      allowedGroupIds: patch.allowedGroupIds ?? this.allowedGroupIds,
      capabilities: patch.capabilities ?? this.capabilities,
    });

    this.assign({
      launchUrl: normalized.launchUrl,
      adminUrl: normalized.adminUrl,
      mcpUrl: normalized.mcpUrl,
      allowedOrigins: Object.freeze(normalized.allowedOrigins),
      authMode: nextAuthMode,
      oauthClientId: nextAuthMode === "oauth" ? this.oauthClientId : null,
      requestedScopes: Object.freeze(normalized.requestedScopes),
      browserPermissions: Object.freeze(normalized.browserPermissions),
      allowedGroupIds: Object.freeze(normalized.allowedGroupIds),
      capabilities: Object.freeze(normalized.capabilities),
      sourceRepoId: patch.sourceRepoId !== undefined ? patch.sourceRepoId : this.sourceRepoId,
      sourcePath: patch.sourcePath !== undefined ? patch.sourcePath : this.sourcePath,
      updatedAt: now,
    });
  }

  bindOAuthClient(clientId: string, now: Date): void {
    if (this.authMode !== "oauth") {
      throw new DomainRuleViolation(
        "인증 모드가 oauth가 아닌 인앱에는 OAuth 클라이언트를 연결할 수 없습니다.",
      );
    }
    this.assign({
      oauthClientId: clientId.trim(),
      updatedAt: now,
    });
  }

  /**
   * Git 자동 감지로 등록된 미설치 앱을 관리자가 설치·SSO 활성화할 때 승인 상태로 전환합니다.
   */
  approveInstallation(now: Date): void {
    this.assign({
      approvalStatus: "approved",
      pendingManifestJson: null,
      sourceDisconnected: false,
      sourceDisconnectedReason: null,
      updatedAt: now,
    });
  }

  /**
   * 이미 설치된 앱의 스코프 · 기기 권한 증가 또는 Origin 변경이 감지되면 실행 중인 설정을 유지한 채 재승인 대기열에 보관합니다.
   */
  queueReapproval(pending: PendingAppManifestUpdate, now: Date): void {
    this.assign({
      approvalStatus: "pending_reapproval",
      pendingManifestJson: Object.freeze(structuredClone(pending)),
      sourceDisconnected: false,
      sourceDisconnectedReason: null,
      updatedAt: now,
    });
  }

  /**
   * 재승인 대기 중인 매니페스트 변경을 실제 실행 설정으로 반영합니다.
   */
  approvePendingUpdate(now: Date): void {
    if (this.approvalStatus !== "pending_reapproval" || !this.pendingManifestJson) {
      throw new DomainRuleViolation("재승인 대기 중인 매니페스트 변경 사항이 없습니다.");
    }
    const p = this.pendingManifestJson;
    this.update(
      {
        launchUrl: p.launchUrl,
        adminUrl: p.adminUrl,
        mcpUrl: p.mcpUrl,
        allowedOrigins: p.allowedOrigins,
        authMode: p.authMode,
        requestedScopes: p.requestedScopes,
        browserPermissions: p.browserPermissions,
        capabilities: p.capabilities,
      },
      now,
    );
    this.assign({
      approvalStatus: "approved",
      pendingManifestJson: null,
      sourceDisconnected: false,
      sourceDisconnectedReason: null,
      updatedAt: now,
    });
  }

  rejectPendingUpdate(now: Date): void {
    this.assign({
      approvalStatus: "approved",
      pendingManifestJson: null,
      updatedAt: now,
    });
  }

  /**
   * 원본 Git 파일이 사라지거나 토큰이 만료되어도 운영 중단을 막기 위해 OAuth를 유지한 채 경고 상태만 기록합니다.
   */
  markSourceDisconnected(reason: string, now: Date): void {
    this.assign({
      sourceDisconnected: true,
      sourceDisconnectedReason: reason.trim().slice(0, 500) || "원본 저장소 연결이 끊겼습니다.",
      updatedAt: now,
    });
  }

  clearSourceDisconnected(now: Date): void {
    if (!this.sourceDisconnected && this.sourceDisconnectedReason === null) return;
    this.assign({
      sourceDisconnected: false,
      sourceDisconnectedReason: null,
      updatedAt: now,
    });
  }

  /**
   * 평면 그룹 기반 접근 가능 여부를 판정합니다.
   * owner·admin은 항상 접근할 수 있으며, 미설치 상태(pending_install)의 앱은 일반 구성원에게 숨깁니다.
   */
  isAccessibleTo(role: UserRole, userGroupIds: ReadonlyArray<string>): boolean {
    if (role === "owner" || role === "admin") {
      return true;
    }
    if (this.approvalStatus === "pending_install") {
      return false;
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
    browserPermissions: ReadonlyArray<AppBrowserPermission>;
    allowedGroupIds: ReadonlyArray<string>;
    capabilities?: ReadonlyArray<AppCapability>;
  }): {
    launchUrl: string;
    adminUrl: string | null;
    mcpUrl: string | null;
    allowedOrigins: string[];
    requestedScopes: OAuthScope[];
    browserPermissions: AppBrowserPermission[];
    allowedGroupIds: string[];
    capabilities: AppCapability[];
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

    const browserPermissions = Array.from(
      new Set(
        input.browserPermissions.filter((p) => AppManifest.VALID_BROWSER_PERMISSIONS.has(p)),
      ),
    );

    const allowedGroupIds = Array.from(
      new Set(input.allowedGroupIds.map((id) => id.trim()).filter(Boolean)),
    );

    const rawCaps = (input.capabilities ?? []).filter((c) =>
      AppManifest.VALID_CAPABILITIES.has(c),
    );
    const capSet = new Set<AppCapability>(rawCaps.length > 0 ? rawCaps : ["ui"]);
    if (mcpParsed) {
      capSet.add("mcp");
    }

    return {
      launchUrl: launchParsed.toString(),
      adminUrl: adminParsed ? adminParsed.toString() : null,
      mcpUrl: mcpParsed ? mcpParsed.toString() : null,
      allowedOrigins: Array.from(originSet),
      requestedScopes,
      browserPermissions,
      allowedGroupIds,
      capabilities: Array.from(capSet),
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
export type AppCapability = "ui" | "mcp" | "a2ui" | "skill";
/** 인앱이 사용자 기기에 접근하려고 선언하는 권한입니다. 선언하지 않은 앱에는 어떤 기기 권한도 위임하지 않습니다. */
export type AppBrowserPermission = "microphone";
export type AppApprovalStatus = "pending_install" | "approved" | "pending_reapproval";

export interface PendingAppManifestUpdate {
  title: string;
  description: string;
  version: string;
  iconUrl: string | null;
  homepageUrl: string | null;
  tags: string[];
  launchUrl: string;
  adminUrl: string | null;
  mcpUrl: string | null;
  allowedOrigins: string[];
  redirectUris: string[];
  authMode: AppAuthMode;
  requestedScopes: OAuthScope[];
  browserPermissions: AppBrowserPermission[];
  capabilities: AppCapability[];
  reasons: string[];
  detectedCommit: string | null;
  detectedAt: string;
}
