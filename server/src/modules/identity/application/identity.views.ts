import type { OAuthScope, PatScope, ProjectVisibility, UserRole } from "../identity.facade";
import type { DeviceType } from "../domain/session/device-agent.policy";

export interface UserView {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  activeSessionCount?: number;
  createdAt: string;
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

export type LoginResponseView =
  | (UserView & { mfaRequired?: false; deviceLimitExceeded?: false })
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
  expiresAt: string;
  valid: boolean;
}

export interface GroupView {
  id: string;
  slug: string;
  name: string;
  description: string;
  memberIds: string[];
  memberCount: number;
  createdAt: string;
  updatedAt: string;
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

export interface OAuthUserInfoView {
  sub: string;
  iss: string;
  email: string;
  displayName: string;
  role: UserRole;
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
