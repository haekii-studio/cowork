import type { OAuthScope, PatScope, ProjectVisibility, UserRole } from "../identity.facade";
import type { PermissionKey } from "../domain/role/permission-key";
import type { DeviceType } from "../domain/session/device-agent.policy";
import type { AiQuotaStatus } from "../domain/user/ai-quota.policy";

export interface SetupStatusView {
  needsSetup: boolean;
}

export interface MemberRoleBadgeView {
  id: string;
  slug: string;
  name: string;
  isSystem: boolean;
}

export interface MemberTeamBadgeView {
  id: string;
  slug: string;
  name: string;
  isPrimary: boolean;
}

export interface AiUsageSummaryView {
  monthKey: string;
  orgInputTokens: number;
  orgOutputTokens: number;
  orgTotalTokens: number;
  orgEstimatedCostUsd: number;
  personalInputTokens: number;
  personalOutputTokens: number;
  personalTotalTokens: number;
  personalEstimatedCostUsd: number;
  monthlyTokenLimit: number | null;
  quotaEnforceHardBlock: boolean;
  usagePercent: number;
  status: AiQuotaStatus;
}

export interface UserView {
  id: string;
  publicId?: string;
  email: string;
  displayName: string;
  title: string;
  phone?: string;
  birthDate?: string;
  note?: string;
  avatarMember?: string | null;
  avatarStyle?: "3d" | "2d" | "pixel";
  avatarBgColor?: string | null;
  avatarUrl?: string | null;
  avatarDominantColor?: string | null;
  presenceStatus?: "online" | "away" | "dnd" | "offline";
  statusMessage?: string;
  statusClearLabel?: string;
  role: UserRole;
  roleIds?: string[];
  roles?: MemberRoleBadgeView[];
  permissions?: PermissionKey[];
  teams?: MemberTeamBadgeView[];
  primaryTeamId?: string | null;
  teamsEnabled?: boolean;
  isActive: boolean;
  activeSessionCount?: number;
  monthlyTokenLimit?: number | null;
  quotaEnforceHardBlock?: boolean;
  aiUsage?: AiUsageSummaryView;
  createdAt: string;
}

export interface MemberDetailView extends UserView {
  sessions: UserSessionsListView;
  aiUsage: AiUsageSummaryView;
  emailMfaEnabledByOrg: boolean;
}

export interface RoleView {
  id: string;
  publicId?: string;
  slug: string;
  name: string;
  description: string;
  position: number;
  isSystem: boolean;
  permissions: PermissionKey[];
  memberIds: string[];
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TeamLeadView {
  id: string;
  displayName: string;
  email: string;
  title: string;
  isActive: boolean;
  avatarMember?: string | null;
  avatarStyle?: "3d" | "2d" | "pixel";
  avatarBgColor?: string | null;
  avatarUrl?: string | null;
  avatarDominantColor?: string | null;
}

export interface TeamMemberView {
  userId: string;
  displayName: string;
  email: string;
  title: string;
  isActive: boolean;
  isPrimary: boolean;
  avatarMember?: string | null;
  avatarStyle?: "3d" | "2d" | "pixel";
  avatarBgColor?: string | null;
  avatarUrl?: string | null;
  avatarDominantColor?: string | null;
}

export interface TeamView {
  id: string;
  publicId?: string;
  slug: string;
  name: string;
  description: string;
  colorHex: string;
  icon: string | null;
  parentId: string | null;
  leadUserId: string | null;
  leadUser: TeamLeadView | null;
  position: number;
  depth: number;
  members: TeamMemberView[];
  memberIds: string[];
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TeamsListView {
  teamsEnabled: boolean;
  items: TeamView[];
}

export interface FoundationOrgMemberView {
  id: string;
  publicId?: string;
  name: string;
  displayName: string;
  email: string;
  title: string;
  status: "active" | "inactive";
  isActive: boolean;
  roleIds: string[];
  roles: string[];
  primaryTeamId: string | null;
  teamIds: string[];
}

export interface FoundationOrgTeamView {
  id: string;
  publicId?: string;
  slug: string;
  name: string;
  description: string;
  colorHex: string;
  icon: string | null;
  parentId: string | null;
  leadUserId: string | null;
  leadUserActive: boolean | null;
  position: number;
  memberCount: number;
}

export interface TransferOwnershipResultView {
  ownerRole: RoleView;
  newOwnerUserId: string;
  previousOwnerUserId: string;
  previousOwnerNextRoleId: string;
}

export interface FoundationOrgSnapshotView {
  teamsEnabled: boolean;
  members: FoundationOrgMemberView[];
  teams: FoundationOrgTeamView[];
}

export interface UserSessionView {
  id: string;
  deviceId: string;
  deviceName: string;
  deviceType: DeviceType;
  os: string;
  browser: string;
  ipAddress: string | null;
  isCurrent: boolean;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
}

export interface UserSessionsListView {
  maxDevices: number;
  items: UserSessionView[];
}

export interface LoginMfaChallengeView {
  mfaRequired: true;
  mfaToken: string;
  email: string;
  delivered: boolean;
  expiresInSeconds: number;
  devCode?: string;
}

export interface LoginDeviceLimitChallengeView {
  mfaRequired?: false;
  deviceLimitExceeded: true;
  challengeToken: string;
  maxDevices: number;
  currentDevice: {
    deviceName: string;
    deviceType: DeviceType;
    os: string;
    browser: string;
    ipAddress: string | null;
  };
  activeSessions: UserSessionView[];
}

export interface BearerSessionTokensView {
  accessToken: string;
  expiresAt: string;
  sessionId: string;
}

export interface WsTicketView {
  ticket: string;
  expiresAt: string;
  expiresInSeconds: number;
}

export type AuthUserWithOptionalTokenView = UserView & Partial<BearerSessionTokensView>;

export type LoginResponseView =
  | (AuthUserWithOptionalTokenView & { mfaRequired?: false; deviceLimitExceeded?: false })
  | LoginMfaChallengeView
  | LoginDeviceLimitChallengeView;

export interface OtpRequestResultView {
  delivered: boolean;
  expiresInSeconds: number;
  devCode?: string;
}

export interface InvitationView {
  id: string;
  email: string;
  role: UserRole;
  roleIds: string[];
  teamId: string | null;
  invitedBy: string;
  status: "pending" | "accepted" | "revoked" | "expired";
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreatedInvitationView {
  invitation: InvitationView;
  inviteUrl: string;
  delivered: boolean;
}

export interface InvitationPreviewView {
  email: string;
  role: UserRole;
  roleNames: string[];
  expiresAt: string;
  valid: boolean;
}

export interface OAuthGrantView {
  id: string;
  clientId: string;
  appSlug: string;
  appName: string;
  approvedScopes: OAuthScope[];
  createdAt: string;
  updatedAt: string;
}

export interface OAuthAuthorizeDecideView {
  status: "authorized" | "consent_required";
  code?: string;
  clientId: string;
  appSlug: string;
  appName: string;
  requestedScopes: OAuthScope[];
  approvedScopes: OAuthScope[];
}

export interface OAuthTokenView {
  token_type: "Bearer";
  access_token: string;
  refresh_token: string;
  expires_in: number;
  scope: string;
  iss: string;
}

export interface OAuthDynamicClientView {
  client_id: string;
  client_secret?: string;
  client_id_issued_at: number;
  client_name: string;
  redirect_uris: string[];
  grant_types: string[];
  response_types: string[];
  token_endpoint_auth_method: "none" | "client_secret_post" | "client_secret_basic";
  scope: string;
}

export interface OAuthClientPreviewView {
  clientId: string;
  name: string;
  appSlug: string;
  redirectUris: string[];
  allowedScopes: OAuthScope[];
  isDynamic: boolean;
}

export interface OAuthAuthorizationServerMetadataView {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  revocation_endpoint: string;
  registration_endpoint: string;
  response_types_supported: string[];
  grant_types_supported: string[];
  code_challenge_methods_supported: string[];
  token_endpoint_auth_methods_supported: string[];
  scopes_supported: OAuthScope[];
}

export interface OAuthProtectedResourceMetadataView {
  resource: string;
  authorization_servers: string[];
  bearer_methods_supported: string[];
  scopes_supported: OAuthScope[];
  resource_documentation?: string;
}

export interface OAuthUserInfoView {
  sub: string;
  iss: string;
  email: string;
  displayName: string;
  title: string;
  phone?: string;
  birthDate?: string;
  note?: string;
  avatarMember?: string | null;
  avatarStyle?: "3d" | "2d" | "pixel";
  avatarBgColor?: string | null;
  avatarUrl?: string | null;
  avatarDominantColor?: string | null;
  presenceStatus?: "online" | "away" | "dnd" | "offline";
  statusMessage?: string;
  statusClearLabel?: string;
  role: UserRole;
  roles: string[];
  roleIds: string[];
  permissions: PermissionKey[];
  primaryTeamId: string | null;
  primaryTeamSlug: string | null;
  teamIds: string[];
  /** @deprecated roles 별칭입니다. */
  groups: string[];
}

export interface PatView {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: PatScope[];
  allowedProjectIds: string[] | null;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface IssuedPatView {
  token: PatView;
  rawToken: string;
}

export interface ProjectView {
  id: string;
  publicId?: string;
  slug: string;
  name: string;
  repoSlug: string | null;
  ontologyProductKey: string | null;
  markerToken: string;
  visibility: ProjectVisibility;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSnippetsView {
  mcpJson: Record<string, unknown>;
  markerJson: {
    schemaVersion: 1;
    project: string;
    markerToken: string;
  };
}
