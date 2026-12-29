import { isDesktopRuntime } from "@/shared/platform/runtime";
import { apiRequest } from "./http";
import type {
  AiUsageSummaryView,
  AuthUserWithOptionalTokenView,
  CreatedInvitationView,
  GroupView,
  LoginResponseView,
  MemberDetailView,
  OAuthAuthorizeDecidePayload,
  OAuthAuthorizeDecideView,
  OAuthClientPreviewView,
  OAuthGrantView,
  PermissionCatalogView,
  PermissionKey,
  PublicBrandingView,
  PublicInvitationView,
  RoleView,
  TeamsListView,
  TeamView,
  TransferOwnershipResultView,
  UploadBrandingLogoPayload,
  UserInvitationView,
  UserPreferencesView,
  UserRole,
  UserSessionsListView,
  UserSessionView,
  UserView,
  WsTicketView,
} from "./types";

/** 브랜딩 · 인증 · 초대 · 역할 · 팀 · 그룹 · OAuth API 묶음입니다. */
export const brandingApi = {
  get: () => apiRequest<PublicBrandingView>("/api/v1/branding"),
  update: (payload: { name?: string; tagline?: string; themeColor?: string }) =>
    apiRequest<PublicBrandingView>("/api/v1/admin/branding", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  uploadLogo: (payload: UploadBrandingLogoPayload) =>
    apiRequest<PublicBrandingView>("/api/v1/admin/branding/logo", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  resetLogo: () =>
    apiRequest<PublicBrandingView>("/api/v1/admin/branding/logo", {
      method: "DELETE",
    }),
};

export const authApi = {
  setupStatus: () => apiRequest<{ needsSetup: boolean }>("/api/v1/auth/setup-status"),
  setup: (payload: { displayName: string; email: string; password: string }) =>
    apiRequest<AuthUserWithOptionalTokenView>("/api/v1/auth/setup", {
      method: "POST",
      body: JSON.stringify({
        ...payload,
        ...(isDesktopRuntime() ? { tokenMode: "bearer" as const } : {}),
      }),
    }),
  login: (email: string, password: string) =>
    apiRequest<LoginResponseView>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email,
        password,
        ...(isDesktopRuntime() ? { tokenMode: "bearer" as const } : {}),
      }),
    }),
  verifyMfa: (mfaToken: string, code: string) =>
    apiRequest<LoginResponseView>("/api/v1/auth/login/mfa", {
      method: "POST",
      body: JSON.stringify({
        mfaToken,
        code,
        ...(isDesktopRuntime() ? { tokenMode: "bearer" as const } : {}),
      }),
    }),
  resendMfa: (mfaToken: string) =>
    apiRequest<{ delivered: boolean; expiresInSeconds: number; devCode?: string }>(
      "/api/v1/auth/login/mfa/resend",
      {
        method: "POST",
        body: JSON.stringify({ mfaToken }),
      },
    ),
  resolveDeviceLimit: (challengeToken: string, revokeSessionId: string) =>
    apiRequest<AuthUserWithOptionalTokenView>("/api/v1/auth/login/resolve-device-limit", {
      method: "POST",
      body: JSON.stringify({
        challengeToken,
        revokeSessionId,
        ...(isDesktopRuntime() ? { tokenMode: "bearer" as const } : {}),
      }),
    }),
  issueWsTicket: () =>
    apiRequest<WsTicketView>("/api/v1/auth/ws-ticket", {
      method: "POST",
    }),
  logout: () => apiRequest<void>("/api/v1/auth/logout", { method: "POST" }),
  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    apiRequest<void>("/api/v1/auth/change-password", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  me: () => apiRequest<UserView>("/api/v1/auth/me"),
  updateMe: (payload: {
    displayName?: string;
    title?: string;
    phone?: string;
    birthDate?: string;
    note?: string;
    avatarMember?: string | null;
    avatarStyle?: "3d" | "2d" | "pixel";
    avatarBgColor?: string | null;
    avatarUrl?: string | null;
    avatarDominantColor?: string | null;
  }) =>
    apiRequest<UserView>("/api/v1/auth/me", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  getMyPreferences: () => apiRequest<UserPreferencesView>("/api/v1/auth/me/preferences"),
  updateMyPreferences: (payload: Partial<Omit<UserPreferencesView, "statusUpdatedAt" | "updatedAt">>) =>
    apiRequest<UserPreferencesView>("/api/v1/auth/me/preferences", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  getMyAiUsage: () => apiRequest<AiUsageSummaryView>("/api/v1/auth/me/ai-usage"),
  listMySessions: () => apiRequest<UserSessionsListView>("/api/v1/auth/sessions"),
  renameMySession: (sessionId: string, deviceName: string) =>
    apiRequest<UserSessionView>(`/api/v1/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: "PATCH",
      body: JSON.stringify({ deviceName }),
    }),
  revokeMySession: (sessionId: string) =>
    apiRequest<void>(`/api/v1/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
    }),
  revokeOtherSessions: () =>
    apiRequest<{ revokedCount: number }>("/api/v1/auth/sessions", {
      method: "DELETE",
    }),
  listUsers: () => apiRequest<UserView[]>("/api/v1/auth/users"),
  getMemberDetail: (userId: string) =>
    apiRequest<MemberDetailView>(`/api/v1/auth/users/${encodeURIComponent(userId)}`),
  createUser: (payload: {
    email: string;
    displayName: string;
    title?: string;
    password: string;
    role: UserRole;
    roleIds?: string[];
    monthlyTokenLimit?: number | null;
    quotaEnforceHardBlock?: boolean;
  }) =>
    apiRequest<UserView>("/api/v1/auth/users", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateMember: (
    userId: string,
    payload: {
      displayName?: string;
      title?: string;
      phone?: string;
      birthDate?: string;
      note?: string;
      monthlyTokenLimit?: number | null;
      quotaEnforceHardBlock?: boolean;
    },
  ) =>
    apiRequest<MemberDetailView>(`/api/v1/auth/users/${encodeURIComponent(userId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  replaceUserRoles: (userId: string, roleIds: string[]) =>
    apiRequest<MemberDetailView>(`/api/v1/auth/users/${encodeURIComponent(userId)}/roles`, {
      method: "PUT",
      body: JSON.stringify({ roleIds }),
    }),
  replaceUserTeams: (userId: string, teamIds: string[], primaryTeamId: string | null) =>
    apiRequest<MemberDetailView>(`/api/v1/auth/users/${encodeURIComponent(userId)}/teams`, {
      method: "PUT",
      body: JSON.stringify({ teamIds, primaryTeamId }),
    }),
  updateUserStatus: (userId: string, isActive: boolean) =>
    apiRequest<UserView>(`/api/v1/auth/users/${encodeURIComponent(userId)}/status`, {
      method: "PATCH",
      body: JSON.stringify({ isActive }),
    }),
  listUserSessions: (userId: string) =>
    apiRequest<UserSessionsListView>(
      `/api/v1/auth/users/${encodeURIComponent(userId)}/sessions`,
    ),
  revokeUserSession: (userId: string, sessionId: string) =>
    apiRequest<void>(
      `/api/v1/auth/users/${encodeURIComponent(userId)}/sessions/${encodeURIComponent(sessionId)}`,
      { method: "DELETE" },
    ),
  revokeUserSessions: (userId: string) =>
    apiRequest<{ revokedCount: number }>(
      `/api/v1/auth/users/${encodeURIComponent(userId)}/sessions`,
      { method: "DELETE" },
    ),
};

export const invitationsApi = {
  list: () => apiRequest<UserInvitationView[]>("/api/v1/admin/invitations"),
  create: (payload: {
    email: string;
    role: UserRole;
    roleIds?: string[];
    teamId?: string | null;
    expiresInDays?: number;
  }) =>
    apiRequest<CreatedInvitationView>("/api/v1/admin/invitations", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  revoke: (id: string) =>
    apiRequest<void>(`/api/v1/admin/invitations/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  inspect: (token: string) =>
    apiRequest<PublicInvitationView>(`/api/v1/auth/invitations/${encodeURIComponent(token)}`),
  accept: (token: string, payload: { displayName: string; password: string }) =>
    apiRequest<UserView>(`/api/v1/auth/invitations/${encodeURIComponent(token)}/accept`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};

export const rolesApi = {
  list: () => apiRequest<RoleView[]>("/api/v1/roles"),
  permissions: () => apiRequest<PermissionCatalogView>("/api/v1/roles/permissions"),
  create: (payload: {
    slug: string;
    name: string;
    description?: string;
    position?: number;
    permissions?: PermissionKey[];
  }) =>
    apiRequest<RoleView>("/api/v1/admin/roles", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  update: (
    id: string,
    payload: {
      name?: string;
      description?: string;
      position?: number;
      permissions?: PermissionKey[];
    },
  ) =>
    apiRequest<RoleView>(`/api/v1/admin/roles/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  replaceMembers: (id: string, userIds: string[]) =>
    apiRequest<RoleView>(`/api/v1/admin/roles/${encodeURIComponent(id)}/members`, {
      method: "PUT",
      body: JSON.stringify({ userIds }),
    }),
  transferOwnership: (payload: {
    targetUserId: string;
    previousOwnerNextRoleId?: string;
  }) =>
    apiRequest<TransferOwnershipResultView>("/api/v1/admin/roles/owner/transfer", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  remove: (id: string, fallbackRoleId?: string) => {
    const qs = fallbackRoleId ? `?fallbackRoleId=${encodeURIComponent(fallbackRoleId)}` : "";
    return apiRequest<void>(`/api/v1/admin/roles/${encodeURIComponent(id)}${qs}`, {
      method: "DELETE",
    });
  },
};

export const teamsApi = {
  list: () => apiRequest<TeamsListView>("/api/v1/teams"),
  create: (payload: {
    slug: string;
    name: string;
    description?: string;
    colorHex?: string;
    icon?: string | null;
    parentId?: string | null;
    leadUserId?: string | null;
    position?: number;
  }) =>
    apiRequest<TeamView>("/api/v1/admin/teams", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  update: (
    id: string,
    payload: {
      name?: string;
      description?: string;
      colorHex?: string;
      icon?: string | null;
      parentId?: string | null;
      leadUserId?: string | null;
      position?: number;
    },
  ) =>
    apiRequest<TeamView>(`/api/v1/admin/teams/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  replaceMembers: (id: string, members: Array<{ userId: string; isPrimary: boolean }>) =>
    apiRequest<TeamView>(`/api/v1/admin/teams/${encodeURIComponent(id)}/members`, {
      method: "PUT",
      body: JSON.stringify({ members }),
    }),
  remove: (id: string) =>
    apiRequest<void>(`/api/v1/admin/teams/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
};

export const groupsApi = {
  list: () =>
    apiRequest<RoleView[]>("/api/v1/roles").then((list): GroupView[] =>
      list.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        description: r.description,
        memberIds: r.memberIds,
        memberCount: r.memberCount,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      })),
    ),
  create: (payload: { slug: string; name: string; description?: string }) =>
    apiRequest<GroupView>("/api/v1/admin/groups", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  update: (id: string, payload: { name?: string; description?: string }) =>
    apiRequest<GroupView>(`/api/v1/admin/groups/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  replaceMembers: (id: string, userIds: string[]) =>
    apiRequest<GroupView>(`/api/v1/admin/groups/${encodeURIComponent(id)}/members`, {
      method: "PUT",
      body: JSON.stringify({ userIds }),
    }),
  remove: (id: string) =>
    apiRequest<void>(`/api/v1/admin/groups/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
};

export const mediaApi = {
  uploadAvatar: (payload: {
    fileName: string;
    mimeType: string;
    contentBase64: string;
  }) =>
    apiRequest<{
      blobId: string;
      url: string;
      thumbnailUrl: string;
      displayUrl: string;
      dominantColor: string | null;
      width: number | null;
      height: number | null;
      mimeType: string;
      sizeBytes: number;
    }>("/api/v1/media/avatars", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};

export const oauthApi = {
  getClientPreview: (clientId: string) =>
    apiRequest<OAuthClientPreviewView>(
      `/api/v1/oauth/clients/${encodeURIComponent(clientId)}`,
    ),
  authorizeDecide: (payload: OAuthAuthorizeDecidePayload) =>
    apiRequest<OAuthAuthorizeDecideView>("/api/v1/oauth/authorize/decide", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listGrants: () => apiRequest<OAuthGrantView[]>("/api/v1/oauth/grants"),
  revokeGrant: (clientId: string) =>
    apiRequest<void>(`/api/v1/oauth/grants/${encodeURIComponent(clientId)}`, {
      method: "DELETE",
    }),
};
