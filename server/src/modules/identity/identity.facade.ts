import type { BillingSource, PermissionKey } from "./domain/role/permission-key";
import type {
  GlobalNotifyLevel,
  MobilePushDelaySeconds,
  NotificationPrefs,
} from "./domain/preferences/user-preferences";
import type { AiQuotaStatus } from "./domain/user/ai-quota.policy";

export type { GlobalNotifyLevel, MobilePushDelaySeconds, NotificationPrefs };

export type UserRole = "owner" | "admin" | "member";
export type ProjectVisibility = "public" | "private" | "internal";
export type PatScope =
  | "mcp:read"
  | "ontology:read"
  | "ontology:propose"
  | "ontology:write"
  | "catalog:read"
  | "catalog:write"
  | "projects:write";

export type OAuthScope =
  | "identity:read"
  | "org:read"
  | "notifications:write"
  | "calendar:write"
  | "files:read"
  | "files:write"
  | "ontology:read"
  | "ontology:propose"
  | "ontology:write"
  | "projects:write"
  | "catalog:read"
  | "catalog:write"
  | "mcp:read";

export const ALL_OAUTH_SCOPES: readonly OAuthScope[] = [
  "identity:read",
  "org:read",
  "notifications:write",
  "calendar:write",
  "files:read",
  "files:write",
  "ontology:read",
  "ontology:propose",
  "ontology:write",
  "projects:write",
  "catalog:read",
  "catalog:write",
  "mcp:read",
];

export const MCP_OAUTH_SCOPES: readonly OAuthScope[] = [
  "identity:read",
  "ontology:read",
  "ontology:propose",
  "ontology:write",
  "projects:write",
  "catalog:read",
  "catalog:write",
];

export interface AuthPrincipal {
  userId: string;
  email: string;
  displayName: string;
  title?: string;
  role: UserRole;
  roleIds?: ReadonlyArray<string>;
  roleSlugs?: ReadonlyArray<string>;
  permissions?: ReadonlyArray<PermissionKey>;
  authType: "session" | "pat" | "oauth";
  sessionId?: string;
  patId?: string;
  oauthClientId?: string;
  scopes: ReadonlyArray<PatScope>;
  allowedProjectIds: ReadonlyArray<string> | null;
}

export interface OAuthAccessContext {
  tokenId: string;
  grantId: string;
  clientId: string;
  appSlug: string;
  userId: string;
  email: string;
  displayName: string;
  title: string;
  role: UserRole;
  roleIds: ReadonlyArray<string>;
  roles: ReadonlyArray<string>;
  permissions: ReadonlyArray<PermissionKey>;
  primaryTeamId: string | null;
  primaryTeamSlug: string | null;
  teamIds: ReadonlyArray<string>;
  /** @deprecated roles 별칭입니다. 하위 호환용으로 유지됩니다. */
  groups: ReadonlyArray<string>;
  scopes: ReadonlyArray<OAuthScope>;
  allowedProjectIds: ReadonlyArray<string> | null;
}

export interface ProvisionedOAuthClient {
  clientId: string;
  clientSecret: string;
  appSlug: string;
  allowedOrigins: string[];
  allowedScopes: OAuthScope[];
}

export interface UserSummary {
  id: string;
  publicId?: string;
  email: string;
  displayName: string;
  title?: string;
  role: UserRole;
  isActive?: boolean;
  avatarMember?: string | null;
  avatarStyle?: "3d" | "2d" | "pixel";
  avatarBgColor?: string | null;
  avatarUrl?: string | null;
  avatarDominantColor?: string | null;
  presenceStatus?: "online" | "away" | "dnd" | "offline";
  statusMessage?: string;
  statusClearLabel?: string;
}

export interface RoleSummary {
  id: string;
  publicId?: string;
  slug: string;
  name: string;
  description: string;
  isSystem: boolean;
  permissions: PermissionKey[];
}

export interface GroupSummary {
  id: string;
  slug: string;
  name: string;
  description: string;
}

export interface TeamSummary {
  id: string;
  publicId?: string;
  slug: string;
  name: string;
}

export interface AiQuotaCheckResult {
  monthKey: string;
  billingSource: BillingSource;
  usedOrgTokens: number;
  usedPersonalTokens: number;
  monthlyTokenLimit: number | null;
  enforceHardBlock: boolean;
  usagePercent: number;
  status: AiQuotaStatus;
  shouldBlock: boolean;
  crossedWarningThreshold: 80 | 100 | null;
}

export interface UserNotificationPrefsSnapshot {
  readonly timezone: string;
  readonly notificationPrefs: NotificationPrefs;
}

export interface ProjectSummary {
  id: string;
  publicId?: string;
  slug: string;
  name: string;
  repoSlug: string | null;
  ontologyProductKey: string | null;
  visibility: ProjectVisibility;
  isActive: boolean;
}

export interface ProjectAccessContext {
  project: ProjectSummary;
  guardMode: "project_query" | "marker_verified";
}

export interface OnboardedProjectResult {
  created: boolean;
  project: ProjectSummary;
  mcpJson: Record<string, unknown>;
  markerJson: {
    schemaVersion: 1;
    project: string;
  };
}

export interface IdentityFacade {
  authenticatePat(rawToken: string): Promise<AuthPrincipal | null>;
  authenticateBearerToken(
    rawToken: string,
    ipAddress?: string | null,
  ): Promise<AuthPrincipal | null>;
  authenticateSessionToken(
    sessionToken: string,
    ipAddress?: string | null,
  ): Promise<AuthPrincipal | null>;
  consumeWsTicket(ticket: string, ipAddress?: string | null): Promise<AuthPrincipal | null>;
  verifyOAuthAccessToken(rawToken: string): Promise<OAuthAccessContext | null>;
  provisionOAuthClient(params: {
    appSlug: string;
    name: string;
    redirectUris: ReadonlyArray<string>;
    allowedOrigins: ReadonlyArray<string>;
    allowedScopes: ReadonlyArray<OAuthScope>;
  }): Promise<ProvisionedOAuthClient>;
  syncOAuthClient(params: {
    clientId: string;
    name: string;
    redirectUris: ReadonlyArray<string>;
    allowedOrigins: ReadonlyArray<string>;
    allowedScopes: ReadonlyArray<OAuthScope>;
    isActive: boolean;
  }): Promise<void>;
  listUserRoleIds(userId: string): Promise<string[]>;
  listUserRoleSlugs(userId: string): Promise<string[]>;
  listRoleMemberUserIds(roleIds: ReadonlyArray<string>): Promise<string[]>;
  listTeamMemberUserIds(teamIds: ReadonlyArray<string>): Promise<string[]>;
  listUserTeamIds(userId: string): Promise<string[]>;
  listAllTeams(): Promise<TeamSummary[]>;
  /** @deprecated listUserRoleIds의 하위 호환 별칭입니다. */
  listUserGroupIds(userId: string): Promise<string[]>;
  /** @deprecated listUserRoleSlugs의 하위 호환 별칭입니다. */
  listUserGroupSlugs(userId: string): Promise<string[]>;
  /** @deprecated listRoleMemberUserIds의 하위 호환 별칭입니다. */
  listGroupMemberUserIds(groupIds: ReadonlyArray<string>): Promise<string[]>;
  checkAiQuota(userId: string, billingSource: BillingSource): Promise<AiQuotaCheckResult>;
  consumeAiQuotaAlert(userId: string): Promise<AiQuotaCheckResult | null>;
  listAdminUserIds(): Promise<string[]>;
  resolveAuthorizedProject(params: {
    principal: AuthPrincipal;
    projectSlug: string;
    guardMode?: "project_query" | "marker_verified";
  }): Promise<ProjectAccessContext>;
  ensureProjectForOnboarding(params: {
    principal: AuthPrincipal;
    slug: string;
    name: string;
    repoSlug?: string | null;
    visibility?: ProjectVisibility;
  }): Promise<OnboardedProjectResult>;
  findUsersByIds(ids: ReadonlyArray<string>): Promise<Map<string, UserSummary>>;
  findUserNotificationPrefsByIds(
    userIds: ReadonlyArray<string>,
  ): Promise<Map<string, UserNotificationPrefsSnapshot>>;
  listActiveUsers(): Promise<UserSummary[]>;
  findActiveUserById(userId: string): Promise<UserSummary | null>;
  listProjectsForPrincipal(principal: AuthPrincipal): Promise<ProjectSummary[]>;
}

export const IDENTITY_FACADE_TOKEN = Symbol("IDENTITY_FACADE");
export const USER_ONBOARDING_REGISTRY_TOKEN = Symbol("USER_ONBOARDING_REGISTRY");
