import { queryOptions } from "@tanstack/react-query";
import { isDesktopRuntime } from "@/shared/platform/runtime";
import {
  buildAuthHeaders,
  getFetchCredentials,
  resolveApiUrl,
} from "./host-connection";
import { apiRequest, buildQueryString, ProblemDetailsError, type ProblemDetailsPayload } from "./http";
import type {
  AiUsageSummaryView,
  AuthUserWithOptionalTokenView,
  AdminAppNavItemView,
  AppAuthMode,
  AppCapability,
  AppDetailView,
  AppInstallScope,
  AppSummaryView,
  AssistantApprovalView,
  AssistantEquipmentType,
  AssistantMemoryCategory,
  AssistantMemoryView,
  AssistantMessageView,
  AssistantProfileView,
  AssistantThreadDetailView,
  AssistantThreadSummaryView,
  AssistantToolCallRecord,
  BotRoutineConfig,
  BotScheduleKind,
  BotScheduleView,
  BotStatsView,
  BrowseGitReposView,
  CatalogItemDetail,
  CatalogItemSummary,
  CatalogItemType,
  CatalogProposalDetailView,
  CatalogProposalStatus,
  CatalogProposalSummaryView,
  CatalogRevisionView,
  CatalogRuntime,
  CatalogSkillFileDetail,
  CatalogVisibility,
  ChatApprovalView,
  ChatAttachmentView,
  ChatMention,
  ChatMessageBookmarkView,
  ChatMessagesPageView,
  ChatMessageView,
  ChatReactionSummaryView,
  ChatRoomDetailView,
  ChatRoomKind,
  ChatRoomSummaryView,
  ChatRoomType,
  SyncLocalRunResultView,
  RoomNotifyMode,
  AgentApprovalPolicy,
  AgentThinkingOverride,
  AdminMessagingPolicyView,
  CreatedGitConnectionView,
  CreatedInvitationView,
  FavoriteAppItemView,
  IncomingSkillFileInput,
  CursorSlice,
  FeedLinkPreview,
  FeedMediaAttachment,
  FeedPostKind,
  FeedPostView,
  FeedReactionEmoji,
  FeedReactionSummaryView,
  FeedSourceView,
  FeedVisibility,
  GitAuthMethod,
  GitConnectionRepoView,
  GitConnectionView,
  GitProvider,
  GroupView,
  ImpactReport,
  LlmProviderType,
  LlmProviderView,
  LoginResponseView,
  McpAuditLogView,
  MemberDetailView,
  MessagingDirectoryView,
  NotificationListView,
  NotificationView,
  OAuthAuthorizeDecidePayload,
  OAuthAuthorizeDecideView,
  OAuthClientPreviewView,
  OAuthGrantView,
  OAuthScope,
  OntologyDomainGroup,
  OntologyEntityDetail,
  OntologyEntitySummary,
  OntologyNamespace,
  OntologyStatsView,
  OntologyStatus,
  PatScope,
  PatView,
  PermissionCatalogView,
  PermissionKey,
  ProjectContextBindingView,
  ProjectSnippets,
  ProjectView,
  PublicBrandingView,
  PublicInvitationView,
  RegisteredAppView,
  RevisionView,
  RoleView,
  RoomMemoryView,
  RotatedWebhookSecretView,
  RunRoutineResultView,
  SecurityAuditLogView,
  SyncFeedResult,
  SyncGitRepoResultView,
  TeamsListView,
  TeamView,
  TestMailResultView,
  TestStorageResultView,
  UploadBrandingLogoPayload,
  UploadedMediaView,
  UserInvitationView,
  UserPreferencesView,
  UserRole,
  UserSessionsListView,
  UserSessionView,
  UserView,
  VerifyGitConnectionResultView,
  WorkspaceSmtpView,
  WorkspaceStorageView,
  WsTicketView,
  StorageDriver,
  AgentCoreConnections,
  AgentEngine,
  AgentInvokeScope,
  AgentThinkingLevel,
  YamlImportResult,
} from "./types";

export const coworkQueryKeys = {
  me: ["auth", "me"] as const,
  myPreferences: ["auth", "me", "preferences"] as const,
  mySessions: ["auth", "sessions"] as const,
  branding: ["workspace", "branding"] as const,
  users: ["auth", "users"] as const,
  memberDetail: (userId: string) => ["auth", "users", userId] as const,
  myAiUsage: ["auth", "me", "ai-usage"] as const,
  roles: ["roles"] as const,
  permissionCatalog: ["roles", "permissions"] as const,
  teams: ["teams"] as const,
  ontologyStats: ["ontology", "stats"] as const,
  ontologyList: (params: Record<string, unknown>) => ["ontology", "entities", params] as const,
  ontologyDetail: (entityKey: string) => ["ontology", "entity", entityKey] as const,
  ontologyRevisions: (entityKey: string) => ["ontology", "revisions", entityKey] as const,
  ontologyImpact: (entityKey: string) => ["ontology", "impact", entityKey] as const,
  catalogList: (params: Record<string, unknown>) => ["catalog", "items", params] as const,
  catalogDetail: (type: CatalogItemType, slug: string) => ["catalog", "item", type, slug] as const,
  catalogRevisions: (type: CatalogItemType, slug: string) =>
    ["catalog", "revisions", type, slug] as const,
  catalogSkillFile: (slug: string, path: string) => ["catalog", "skill-file", slug, path] as const,
  catalogProposals: (status?: CatalogProposalStatus) =>
    ["catalog", "proposals", status ?? "all"] as const,
  catalogProposalDetail: (proposalId: string) => ["catalog", "proposal", proposalId] as const,
  feedSources: ["catalog", "feed-sources"] as const,
  projects: ["projects"] as const,
  projectBindings: (projectId: string) => ["projects", projectId, "bindings"] as const,
  projectSnippets: (slug: string) => ["projects", slug, "snippets"] as const,
  tokens: ["tokens"] as const,
  mcpAuditLogs: (params: Record<string, unknown>) => ["mcp", "audit-logs", params] as const,
  feedRoot: ["feed", "posts"] as const,
  feedPosts: (params: Record<string, unknown>) => ["feed", "posts", params] as const,
  llmProviders: ["admin", "llm-providers"] as const,
  assistantBots: ["assistant", "bots"] as const,
  assistantBot: (botId: string) => ["assistant", "bot", botId] as const,
  assistantBotMemories: (botId: string) => ["assistant", "bot", botId, "memories"] as const,
  assistantBotStats: (botId: string) => ["assistant", "bot", botId, "stats"] as const,
  assistantProfile: ["assistant", "profile"] as const,
  assistantMemories: ["assistant", "memories"] as const,
  assistantThreads: ["assistant", "threads"] as const,
  assistantThreadsByBot: (botId?: string) => ["assistant", "threads", botId ?? "all"] as const,
  assistantThread: (threadId: string) => ["assistant", "thread", threadId] as const,
  apps: ["apps"] as const,
  appFavorites: ["apps", "favorites"] as const,
  appDetail: (slug: string) => ["apps", slug] as const,
  adminNavApps: ["admin", "apps"] as const,
  gitConnections: ["admin", "git", "connections"] as const,
  oauthGrants: ["oauth", "grants"] as const,
  notifications: (unreadOnly = false, limit = 80) =>
    ["notifications", unreadOnly ? "unread" : "all", limit] as const,
  messagingDirectory: ["messaging", "directory"] as const,
  messagingRooms: ["messaging", "rooms"] as const,
  messagingRoom: (roomId: string) => ["messaging", "room", roomId] as const,
  messagingMessages: (roomId: string) => ["messaging", "messages", roomId] as const,
  messagingAttachments: (roomId: string) => ["messaging", "attachments", roomId] as const,
  messagingSchedules: (roomId: string) => ["messaging", "schedules", roomId] as const,
  messagingRoomMemories: (roomId: string) => ["messaging", "memories", roomId] as const,
  messagingBookmarks: ["messaging", "bookmarks"] as const,
  adminMessagingPolicy: ["admin", "messaging", "policy"] as const,
  invitations: ["admin", "invitations"] as const,
  groups: ["groups"] as const,
  smtpSettings: ["admin", "smtp"] as const,
  storageSettings: ["admin", "storage"] as const,
  securityAuditLogs: (params: Record<string, unknown>) => ["admin", "audit-logs", params] as const,
};

export const meQueryOptions = () =>
  queryOptions({
    queryKey: coworkQueryKeys.me,
    queryFn: () => apiRequest<UserView>("/api/v1/auth/me"),
    staleTime: 30_000,
    retry: false,
  });

export const DEFAULT_BRANDING: PublicBrandingView = {
  hostId: undefined,
  serverVersion: undefined,
  name: "Cowork",
  tagline: "팀의 대화와 사내 앱이 모이는 공간",
  themeColor: "#14161B",
  hasCustomLogo: false,
  logoVersion: 0,
  logoUrl: "/brand/default-logo.svg",
  faviconUrl: "/brand/default-favicon.svg",
  appleTouchIconUrl: "/brand/default-apple-touch-icon.png",
  icon192Url: "/brand/default-icon-192.png",
  icon512Url: "/brand/default-icon-512.png",
  updatedAt: "",
};

export const brandingQueryOptions = () =>
  queryOptions({
    queryKey: coworkQueryKeys.branding,
    queryFn: () => apiRequest<PublicBrandingView>("/api/v1/branding"),
    staleTime: 60_000,
    retry: 1,
  });

export const coworkApi = {
  branding: {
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
  },

  auth: {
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
  },

  invitations: {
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
  },

  roles: {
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
    remove: (id: string, fallbackRoleId?: string) => {
      const qs = fallbackRoleId ? `?fallbackRoleId=${encodeURIComponent(fallbackRoleId)}` : "";
      return apiRequest<void>(`/api/v1/admin/roles/${encodeURIComponent(id)}${qs}`, {
        method: "DELETE",
      });
    },
  },

  teams: {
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
  },

  groups: {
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
  },

  oauth: {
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
  },

  apps: {
    list: () => apiRequest<AppSummaryView[]>("/api/v1/apps"),
    listFavorites: () => apiRequest<FavoriteAppItemView[]>("/api/v1/apps/favorites"),
    addFavorite: (slug: string) =>
      apiRequest<FavoriteAppItemView[]>(`/api/v1/apps/${encodeURIComponent(slug)}/favorite`, {
        method: "POST",
      }),
    removeFavorite: (slug: string) =>
      apiRequest<void>(`/api/v1/apps/${encodeURIComponent(slug)}/favorite`, {
        method: "DELETE",
      }),
    reorderFavorites: (slugs: string[]) =>
      apiRequest<FavoriteAppItemView[]>("/api/v1/apps/favorites/order", {
        method: "PUT",
        body: JSON.stringify({ slugs }),
      }),
    get: (slug: string) => apiRequest<AppDetailView>(`/api/v1/apps/${encodeURIComponent(slug)}`),
    listAdminNav: () => apiRequest<AdminAppNavItemView[]>("/api/v1/admin/apps"),
    register: (payload: {
      slug: string;
      title: string;
      description: string;
      visibility?: CatalogVisibility;
      version?: string;
      iconUrl?: string | null;
      homepageUrl?: string | null;
      screenshots?: string[];
      tags?: string[];
      launchUrl: string;
      adminUrl?: string | null;
      mcpUrl?: string | null;
      allowedOrigins?: string[];
      redirectUris?: string[];
      authMode: AppAuthMode;
      capabilities?: AppCapability[];
      requestedScopes?: OAuthScope[];
      allowedRoleIds?: string[];
      allowedGroupIds?: string[];
      installForOrg?: boolean;
      pinned?: boolean;
    }) =>
      apiRequest<RegisteredAppView>("/api/v1/apps", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    approve: (
      slug: string,
      payload?: { allowedRoleIds?: string[]; allowedGroupIds?: string[]; installForOrg?: boolean },
    ) =>
      apiRequest<RegisteredAppView>(`/api/v1/apps/${encodeURIComponent(slug)}/approve`, {
        method: "POST",
        body: JSON.stringify(payload ?? { installForOrg: true }),
      }),
    rejectUpdate: (slug: string) =>
      apiRequest<AppDetailView>(`/api/v1/apps/${encodeURIComponent(slug)}/reject-update`, {
        method: "POST",
      }),
    update: (
      slug: string,
      payload: {
        title?: string;
        description?: string;
        visibility?: CatalogVisibility;
        version?: string;
        iconUrl?: string | null;
        homepageUrl?: string | null;
        screenshots?: string[];
        tags?: string[];
        launchUrl?: string;
        adminUrl?: string | null;
        mcpUrl?: string | null;
        allowedOrigins?: string[];
        redirectUris?: string[];
        authMode?: AppAuthMode;
        requestedScopes?: OAuthScope[];
        allowedRoleIds?: string[];
        allowedGroupIds?: string[];
      },
    ) =>
      apiRequest<RegisteredAppView>(`/api/v1/apps/${encodeURIComponent(slug)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    remove: (slug: string) =>
      apiRequest<void>(`/api/v1/apps/${encodeURIComponent(slug)}`, { method: "DELETE" }),
    install: (slug: string, payload: { scope: AppInstallScope; pinned?: boolean }) =>
      apiRequest<AppDetailView>(`/api/v1/apps/${encodeURIComponent(slug)}/install`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    uninstall: (slug: string, scope: AppInstallScope) =>
      apiRequest<void>(
        `/api/v1/apps/${encodeURIComponent(slug)}/install${buildQueryString({ scope })}`,
        { method: "DELETE" },
      ),
  },

  notifications: {
    list: (params?: { unreadOnly?: boolean; limit?: number }) =>
      apiRequest<NotificationListView>(
        `/api/v1/notifications${buildQueryString({
          unreadOnly: params?.unreadOnly ? "true" : undefined,
          limit: params?.limit,
        })}`,
      ),
    markRead: (id: string) =>
      apiRequest<NotificationView>(`/api/v1/notifications/${encodeURIComponent(id)}/read`, {
        method: "PATCH",
      }),
    markAllRead: () =>
      apiRequest<{ markedCount: number }>("/api/v1/notifications/read-all", {
        method: "POST",
      }),
  },

  smtp: {
    get: () => apiRequest<WorkspaceSmtpView>("/api/v1/admin/smtp"),
    update: (payload: {
      enabled: boolean;
      requireEmailMfa?: boolean;
      host?: string | null;
      port?: number | null;
      secure: boolean;
      username?: string | null;
      password?: string | null;
      fromAddress?: string | null;
    }) =>
      apiRequest<WorkspaceSmtpView>("/api/v1/admin/smtp", {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    sendTest: (to: string) =>
      apiRequest<TestMailResultView>("/api/v1/admin/smtp/test", {
        method: "POST",
        body: JSON.stringify({ to }),
      }),
  },

  storage: {
    get: () => apiRequest<WorkspaceStorageView>("/api/v1/admin/storage"),
    update: (payload: {
      driver: StorageDriver;
      bucket?: string;
      region?: string;
      endpoint?: string;
      accessKeyId?: string;
      secretAccessKey?: string | null;
      publicCdnUrl?: string;
      pathStyle?: boolean;
    }) =>
      apiRequest<WorkspaceStorageView>("/api/v1/admin/storage", {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    test: (payload?: {
      driver?: StorageDriver;
      bucket?: string;
      endpoint?: string;
      accessKeyId?: string;
    }) =>
      apiRequest<TestStorageResultView>("/api/v1/admin/storage/test", {
        method: "POST",
        body: JSON.stringify(payload ?? {}),
      }),
  },

  securityAudit: {
    list: (params?: { action?: string; appSlug?: string; limit?: number }) =>
      apiRequest<SecurityAuditLogView[]>(
        `/api/v1/admin/audit-logs${buildQueryString(params ?? {})}`,
      ),
  },

  ontology: {
    stats: () => apiRequest<OntologyStatsView>("/api/v1/ontology/stats"),
    list: (params: {
      q?: string;
      namespace?: OntologyNamespace;
      status?: OntologyStatus;
      cursor?: string;
      size?: number;
    }) =>
      apiRequest<CursorSlice<OntologyEntitySummary>>(
        `/api/v1/ontology/entities${buildQueryString(params)}`,
      ),
    get: (entityKey: string) =>
      apiRequest<OntologyEntityDetail>(`/api/v1/ontology/entities/${encodeURIComponent(entityKey)}`),
    create: (payload: {
      entityKey: string;
      domainGroup: OntologyDomainGroup;
      title?: string;
      summary?: string;
      status?: OntologyStatus;
      attributes: Record<string, unknown>;
      reason?: string;
    }) =>
      apiRequest<OntologyEntityDetail>("/api/v1/ontology/entities", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    update: (
      entityKey: string,
      payload: {
        title?: string;
        summary?: string;
        status?: OntologyStatus;
        attributes?: Record<string, unknown>;
        reason?: string;
      },
    ) =>
      apiRequest<OntologyEntityDetail>(
        `/api/v1/ontology/entities/${encodeURIComponent(entityKey)}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        },
      ),
    approve: (entityKey: string) =>
      apiRequest<OntologyEntityDetail>(
        `/api/v1/ontology/entities/${encodeURIComponent(entityKey)}/approve`,
        { method: "POST" },
      ),
    revisions: (entityKey: string) =>
      apiRequest<RevisionView[]>(
        `/api/v1/ontology/entities/${encodeURIComponent(entityKey)}/revisions`,
      ),
    rollback: (entityKey: string, revisionNo: number, reason?: string) =>
      apiRequest<OntologyEntityDetail>(
        `/api/v1/ontology/entities/${encodeURIComponent(entityKey)}/rollback`,
        {
          method: "POST",
          body: JSON.stringify({ revisionNo, reason }),
        },
      ),
    impact: (entityKey: string) =>
      apiRequest<ImpactReport>(
        `/api/v1/ontology/entities/${encodeURIComponent(entityKey)}/impact`,
      ),
    remove: (entityKey: string) =>
      apiRequest<void>(`/api/v1/ontology/entities/${encodeURIComponent(entityKey)}`, {
        method: "DELETE",
      }),
    importYaml: (files: Array<{ filename: string; content: string }>) =>
      apiRequest<YamlImportResult>("/api/v1/ontology/import/yaml", {
        method: "POST",
        body: JSON.stringify({ files }),
      }),
  },

  catalog: {
    list: (params: {
      q?: string;
      itemType?: CatalogItemType;
      visibility?: CatalogVisibility;
      runtime?: CatalogRuntime;
      compatibleWith?: "workspace" | "assistant";
      status?: OntologyStatus;
      cursor?: string;
      size?: number;
    }) =>
      apiRequest<CursorSlice<CatalogItemSummary>>(
        `/api/v1/catalog/items${buildQueryString(params)}`,
      ),
    get: (itemType: CatalogItemType, slug: string) =>
      apiRequest<CatalogItemDetail>(
        `/api/v1/catalog/items/${itemType}/${encodeURIComponent(slug)}`,
      ),
    getSkillFile: (slug: string, relPath: string) =>
      apiRequest<CatalogSkillFileDetail>(
        `/api/v1/catalog/skills/${encodeURIComponent(slug)}/file${buildQueryString({ path: relPath })}`,
      ),
    uploadMedia: (payload: {
      mimeType: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
      dataBase64: string;
    }) =>
      apiRequest<UploadedMediaView>("/api/v1/catalog/media", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    create: (payload: {
      itemType: CatalogItemType;
      slug: string;
      title: string;
      description: string;
      visibility: CatalogVisibility;
      audience?: "dev" | "ops" | "docs" | "all";
      runtime?: CatalogRuntime;
      status?: OntologyStatus;
      iconUrl?: string | null;
      screenshots?: string[];
      tags?: string[];
      spec?: Record<string, unknown>;
      contentBody?: string | null;
      refs?: string[];
      files?: IncomingSkillFileInput[];
    }) =>
      apiRequest<{ item: CatalogItemDetail; warnings: string[] }>("/api/v1/catalog/items", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    update: (
      itemType: CatalogItemType,
      slug: string,
      payload: {
        title?: string;
        description?: string;
        visibility?: CatalogVisibility;
        runtime?: CatalogRuntime;
        status?: OntologyStatus;
        iconUrl?: string | null;
        screenshots?: string[];
        tags?: string[];
        contentBody?: string | null;
        spec?: Record<string, unknown>;
        files?: IncomingSkillFileInput[];
      },
    ) =>
      apiRequest<{ item: CatalogItemDetail; warnings: string[] }>(
        `/api/v1/catalog/items/${itemType}/${encodeURIComponent(slug)}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        },
      ),
    remove: (itemType: CatalogItemType, slug: string) =>
      apiRequest<void>(`/api/v1/catalog/items/${itemType}/${encodeURIComponent(slug)}`, {
        method: "DELETE",
      }),
    listRevisions: (itemType: CatalogItemType, slug: string) =>
      apiRequest<CatalogRevisionView[]>(
        `/api/v1/catalog/items/${itemType}/${encodeURIComponent(slug)}/revisions`,
      ),
    publishRevision: (
      itemType: CatalogItemType,
      slug: string,
      payload: {
        version: string;
        changelog: string;
        title?: string;
        description?: string;
        runtime?: CatalogRuntime;
        contentBody?: string | null;
        files?: IncomingSkillFileInput[];
        status?: OntologyStatus;
      },
    ) =>
      apiRequest<CatalogRevisionView>(
        `/api/v1/catalog/items/${itemType}/${encodeURIComponent(slug)}/revisions`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    listProjectBindings: (projectId: string) =>
      apiRequest<ProjectContextBindingView[]>(
        `/api/v1/catalog/projects/${encodeURIComponent(projectId)}/bindings`,
      ),
    listProposals: (status?: CatalogProposalStatus) =>
      apiRequest<CatalogProposalSummaryView[]>(
        `/api/v1/catalog/proposals${buildQueryString({ status })}`,
      ),
    getProposal: (proposalId: string) =>
      apiRequest<CatalogProposalDetailView>(
        `/api/v1/catalog/proposals/${encodeURIComponent(proposalId)}`,
      ),
    approveProposal: (
      proposalId: string,
      payload: { newVersion: string; reviewNote?: string },
    ) =>
      apiRequest<CatalogProposalDetailView>(
        `/api/v1/catalog/proposals/${encodeURIComponent(proposalId)}/approve`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    rejectProposal: (proposalId: string, payload: { reviewNote: string }) =>
      apiRequest<CatalogProposalDetailView>(
        `/api/v1/catalog/proposals/${encodeURIComponent(proposalId)}/reject`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    listFeeds: () => apiRequest<FeedSourceView[]>("/api/v1/catalog/feed-sources"),
    createFeed: (payload: {
      slug: string;
      name: string;
      repoUrl: string;
      gitRef: string;
      paths: string[];
      visibility: CatalogVisibility;
    }) =>
      apiRequest<FeedSourceView>("/api/v1/catalog/feed-sources", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    syncFeed: (slug: string) =>
      apiRequest<SyncFeedResult>(`/api/v1/catalog/feed-sources/${encodeURIComponent(slug)}/sync`, {
        method: "POST",
      }),
    toggleFeed: (slug: string, enabled: boolean) =>
      apiRequest<FeedSourceView>(`/api/v1/catalog/feed-sources/${encodeURIComponent(slug)}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled }),
      }),
    deleteFeed: (slug: string) =>
      apiRequest<void>(`/api/v1/catalog/feed-sources/${encodeURIComponent(slug)}`, {
        method: "DELETE",
      }),
  },

  git: {
    listConnections: () => apiRequest<GitConnectionView[]>("/api/v1/admin/git/connections"),
    verifyConnection: (payload: {
      provider: GitProvider;
      authMethod?: GitAuthMethod;
      baseUrl?: string;
      token: string;
      allowPrivateNetwork?: boolean;
    }) =>
      apiRequest<VerifyGitConnectionResultView>("/api/v1/admin/git/connections/verify", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    createConnection: (payload: {
      name: string;
      provider: GitProvider;
      authMethod?: GitAuthMethod;
      baseUrl?: string;
      token: string;
      allowPrivateNetwork?: boolean;
      appId?: string | null;
      installationId?: string | null;
      pollIntervalSeconds?: number;
      enabled?: boolean;
    }) =>
      apiRequest<CreatedGitConnectionView>("/api/v1/admin/git/connections", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    updateConnection: (
      id: string,
      payload: {
        name?: string;
        authMethod?: GitAuthMethod;
        baseUrl?: string;
        token?: string;
        allowPrivateNetwork?: boolean;
        appId?: string | null;
        installationId?: string | null;
        pollIntervalSeconds?: number;
        enabled?: boolean;
      },
    ) =>
      apiRequest<GitConnectionView>(`/api/v1/admin/git/connections/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    deleteConnection: (id: string) =>
      apiRequest<void>(`/api/v1/admin/git/connections/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    rotateWebhookSecret: (id: string) =>
      apiRequest<RotatedWebhookSecretView>(
        `/api/v1/admin/git/connections/${encodeURIComponent(id)}/rotate-webhook-secret`,
        { method: "POST" },
      ),
    browseRemoteRepos: (
      id: string,
      params?: { q?: string; page?: number; perPage?: number },
    ) =>
      apiRequest<BrowseGitReposView>(
        `/api/v1/admin/git/connections/${encodeURIComponent(id)}/remote-repos${buildQueryString(params ?? {})}`,
      ),
    addRepo: (
      connectionId: string,
      payload: {
        repoFullName: string;
        cloneUrl: string;
        webUrl?: string;
        defaultBranch?: string;
        isPrivate?: boolean;
        syncImmediately?: boolean;
      },
    ) =>
      apiRequest<GitConnectionRepoView>(
        `/api/v1/admin/git/connections/${encodeURIComponent(connectionId)}/repos`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    updateRepo: (
      connectionId: string,
      repoId: string,
      payload: { defaultBranch?: string; enabled?: boolean },
    ) =>
      apiRequest<GitConnectionRepoView>(
        `/api/v1/admin/git/connections/${encodeURIComponent(connectionId)}/repos/${encodeURIComponent(repoId)}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        },
      ),
    removeRepo: (connectionId: string, repoId: string) =>
      apiRequest<void>(
        `/api/v1/admin/git/connections/${encodeURIComponent(connectionId)}/repos/${encodeURIComponent(repoId)}`,
        { method: "DELETE" },
      ),
    syncRepo: (repoId: string) =>
      apiRequest<SyncGitRepoResultView>(
        `/api/v1/admin/git/repos/${encodeURIComponent(repoId)}/sync`,
        { method: "POST" },
      ),
  },

  projects: {
    list: () => apiRequest<ProjectView[]>("/api/v1/projects"),
    snippets: (slug: string) =>
      apiRequest<ProjectSnippets>(`/api/v1/projects/${encodeURIComponent(slug)}/snippets`),
    create: (payload: {
      slug: string;
      name: string;
      repoSlug?: string | null;
      ontologyProductKey?: string | null;
      visibility?: "public" | "private" | "internal";
    }) =>
      apiRequest<ProjectView>("/api/v1/projects", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    rotateMarker: (slug: string) =>
      apiRequest<ProjectView>(`/api/v1/projects/${encodeURIComponent(slug)}/rotate-marker`, {
        method: "POST",
      }),
    remove: (slug: string) =>
      apiRequest<void>(`/api/v1/projects/${encodeURIComponent(slug)}`, {
        method: "DELETE",
      }),
  },

  tokens: {
    list: () => apiRequest<PatView[]>("/api/v1/tokens"),
    create: (payload: {
      name: string;
      scopes: PatScope[];
      allowedProjectIds?: string[] | null;
      expiresInDays?: number | null;
    }) =>
      apiRequest<{ token: PatView; rawToken: string }>("/api/v1/tokens", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    revoke: (id: string) =>
      apiRequest<void>(`/api/v1/tokens/${encodeURIComponent(id)}`, { method: "DELETE" }),
  },

  mcp: {
    listAuditLogs: (params?: { limit?: number; project?: string }) =>
      apiRequest<McpAuditLogView[]>(
        `/api/v1/mcp/audit-logs${buildQueryString(params ?? {})}`,
      ),
  },

  feed: {
    list: (params: {
      q?: string;
      kind?: FeedPostKind;
      visibility?: FeedVisibility;
      projectId?: string;
      cursor?: string;
      size?: number;
    }) =>
      apiRequest<CursorSlice<FeedPostView>>(
        `/api/v1/feed/posts${buildQueryString(params)}`,
      ),
    create: (payload: {
      title?: string;
      body: string;
      postKind?: "post" | "announcement";
      visibility?: FeedVisibility;
      projectId?: string | null;
      media?: FeedMediaAttachment[];
      linkPreviews?: FeedLinkPreview[];
      entityRefs?: string[];
      tags?: string[];
      pinned?: boolean;
    }) =>
      apiRequest<FeedPostView>("/api/v1/feed/posts", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    toggleReaction: (postId: string, emoji: FeedReactionEmoji) =>
      apiRequest<FeedReactionSummaryView[]>(
        `/api/v1/feed/posts/${encodeURIComponent(postId)}/reactions`,
        {
          method: "POST",
          body: JSON.stringify({ emoji }),
        },
      ),
    setPinned: (postId: string, pinned: boolean) =>
      apiRequest<FeedPostView>(`/api/v1/feed/posts/${encodeURIComponent(postId)}/pin`, {
        method: "PATCH",
        body: JSON.stringify({ pinned }),
      }),
    remove: (postId: string) =>
      apiRequest<void>(`/api/v1/feed/posts/${encodeURIComponent(postId)}`, {
        method: "DELETE",
      }),
    linkPreview: (url: string) =>
      apiRequest<FeedLinkPreview>("/api/v1/feed/link-preview", {
        method: "POST",
        body: JSON.stringify({ url }),
      }),
    uploadMedia: (payload: {
      mimeType: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
      dataBase64: string;
    }) =>
      apiRequest<UploadedMediaView>("/api/v1/feed/media", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  },

  llmProviders: {
    list: () => apiRequest<LlmProviderView[]>("/api/v1/admin/llm-providers"),
    create: (payload: {
      name: string;
      providerType: LlmProviderType;
      baseUrl?: string | null;
      defaultModel: string;
      apiKey: string;
      isDefault?: boolean;
      enabled?: boolean;
    }) =>
      apiRequest<LlmProviderView>("/api/v1/admin/llm-providers", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    update: (
      id: string,
      payload: {
        name?: string;
        baseUrl?: string | null;
        defaultModel?: string;
        apiKey?: string;
        isDefault?: boolean;
        enabled?: boolean;
      },
    ) =>
      apiRequest<LlmProviderView>(`/api/v1/admin/llm-providers/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    remove: (id: string) =>
      apiRequest<void>(`/api/v1/admin/llm-providers/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
  },

  assistant: {
    listBots: () => apiRequest<AssistantProfileView[]>("/api/v1/assistant/bots"),
    getBot: (botId: string) =>
      apiRequest<AssistantProfileView>(`/api/v1/assistant/bots/${encodeURIComponent(botId)}`),
    createBot: (payload: {
      scope?: "personal" | "org";
      name: string;
      description?: string;
      avatarShape?: string;
      avatarColor?: string;
      avatarUrl?: string | null;
      handle?: string | null;
      engine?: AgentEngine;
      acpEndpoint?: string;
      thinkingLevel?: AgentThinkingLevel;
      invokeScope?: AgentInvokeScope;
      coreConnections?: Partial<AgentCoreConnections>;
      disabledEquipmentKeys?: string[];
      systemInstructions?: string;
      preferredProviderId?: string | null;
      preferredModel?: string | null;
      routines?: BotRoutineConfig[];
    }) =>
      apiRequest<AssistantProfileView>("/api/v1/assistant/bots", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    updateBot: (
      botId: string,
      payload: {
        name?: string;
        description?: string;
        avatarShape?: string;
        avatarColor?: string;
        avatarUrl?: string | null;
        handle?: string | null;
        engine?: AgentEngine;
        acpEndpoint?: string;
        thinkingLevel?: AgentThinkingLevel;
        invokeScope?: AgentInvokeScope;
        coreConnections?: Partial<AgentCoreConnections>;
        disabledEquipmentKeys?: string[];
        routines?: BotRoutineConfig[];
        systemInstructions?: string;
        preferredProviderId?: string | null;
        preferredModel?: string | null;
      },
    ) =>
      apiRequest<AssistantProfileView>(`/api/v1/assistant/bots/${encodeURIComponent(botId)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    deleteBot: (botId: string) =>
      apiRequest<void>(`/api/v1/assistant/bots/${encodeURIComponent(botId)}`, {
        method: "DELETE",
      }),
    equipBot: (botId: string, payload: { itemType: AssistantEquipmentType; slug: string }) =>
      apiRequest<AssistantProfileView>(
        `/api/v1/assistant/bots/${encodeURIComponent(botId)}/equipments`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    unequipBot: (botId: string, canonicalKey: string) =>
      apiRequest<AssistantProfileView>(
        `/api/v1/assistant/bots/${encodeURIComponent(botId)}/equipments/${encodeURIComponent(canonicalKey)}`,
        { method: "DELETE" },
      ),
    listBotMemories: (botId: string) =>
      apiRequest<AssistantMemoryView[]>(
        `/api/v1/assistant/bots/${encodeURIComponent(botId)}/memories`,
      ),
    createBotMemory: (
      botId: string,
      payload: {
        category: AssistantMemoryCategory;
        content: string;
        importance?: number;
      },
    ) =>
      apiRequest<AssistantMemoryView>(
        `/api/v1/assistant/bots/${encodeURIComponent(botId)}/memories`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    getBotStats: (botId: string) =>
      apiRequest<BotStatsView>(`/api/v1/assistant/bots/${encodeURIComponent(botId)}/stats`),
    runBotRoutine: (botId: string, routineId: string) =>
      apiRequest<RunRoutineResultView>(
        `/api/v1/assistant/bots/${encodeURIComponent(botId)}/routines/${encodeURIComponent(routineId)}/run`,
        { method: "POST" },
      ),
    getProfile: () => apiRequest<AssistantProfileView>("/api/v1/assistant/profile"),
    updateProfile: (payload: {
      name?: string;
      description?: string;
      avatarShape?: string;
      avatarColor?: string;
      avatarUrl?: string | null;
      routines?: BotRoutineConfig[];
      systemInstructions?: string;
      preferredProviderId?: string | null;
      preferredModel?: string | null;
    }) =>
      apiRequest<AssistantProfileView>("/api/v1/assistant/profile", {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    equip: (payload: { itemType: AssistantEquipmentType; slug: string }) =>
      apiRequest<AssistantProfileView>("/api/v1/assistant/equipments", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    unequip: (canonicalKey: string) =>
      apiRequest<AssistantProfileView>(
        `/api/v1/assistant/equipments/${encodeURIComponent(canonicalKey)}`,
        { method: "DELETE" },
      ),
    listMemories: () => apiRequest<AssistantMemoryView[]>("/api/v1/assistant/memories"),
    createMemory: (payload: {
      category: AssistantMemoryCategory;
      content: string;
      importance?: number;
    }) =>
      apiRequest<AssistantMemoryView>("/api/v1/assistant/memories", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    deleteMemory: (memoryId: string) =>
      apiRequest<void>(`/api/v1/assistant/memories/${encodeURIComponent(memoryId)}`, {
        method: "DELETE",
      }),
    listThreads: (botId?: string) =>
      apiRequest<AssistantThreadSummaryView[]>(
        `/api/v1/assistant/threads${buildQueryString({ botId })}`,
      ),
    createThread: (payload?: { title?: string; profileId?: string }) =>
      apiRequest<AssistantThreadSummaryView>("/api/v1/assistant/threads", {
        method: "POST",
        body: JSON.stringify(payload ?? {}),
      }),
    getThread: (threadId: string) =>
      apiRequest<AssistantThreadDetailView>(
        `/api/v1/assistant/threads/${encodeURIComponent(threadId)}`,
      ),
    deleteThread: (threadId: string) =>
      apiRequest<void>(`/api/v1/assistant/threads/${encodeURIComponent(threadId)}`, {
        method: "DELETE",
      }),
    decideApproval: (
      approvalId: string,
      payload: { decision: "approve" | "reject"; reason?: string },
    ) =>
      apiRequest<AssistantApprovalView>(
        `/api/v1/assistant/approvals/${encodeURIComponent(approvalId)}/decision`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    streamMessage: async (
      threadId: string,
      content: string,
      handlers: {
        onUserMessage?: (msg: AssistantMessageView) => void;
        onTextDelta?: (text: string) => void;
        onToolCall?: (record: AssistantToolCallRecord) => void;
        onToolResult?: (record: AssistantToolCallRecord) => void;
        onApprovalRequired?: (approval: AssistantApprovalView) => void;
        onDone?: (payload: {
          threadTitle: string;
          message: AssistantMessageView;
          approvals: AssistantApprovalView[];
          mcpWarnings: Array<{ canonicalKey: string; reason: string }>;
        }) => void;
        onError?: (message: string) => void;
      },
      signal?: AbortSignal,
    ): Promise<void> => {
      const res = await fetch(
        resolveApiUrl(`/api/v1/assistant/threads/${encodeURIComponent(threadId)}/messages/stream`),
        {
          method: "POST",
          headers: buildAuthHeaders({
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          }),
          credentials: getFetchCredentials(),
          body: JSON.stringify({ content }),
          signal,
        },
      );

      if (!res.ok) {
        const ct = res.headers.get("content-type") ?? "";
        const data = ct.includes("json") ? ((await res.json()) as unknown) : await res.text();
        if (typeof data === "object" && data !== null && "detail" in data) {
          throw new ProblemDetailsError(data as ProblemDetailsPayload);
        }
        throw new ProblemDetailsError({
          title: res.statusText || "Stream Failed",
          status: res.status,
          detail: typeof data === "string" && data ? data : "스트리밍 요청에 실패했습니다.",
          code: "HTTP_ERROR",
        });
      }

      if (!res.body) return;

      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      const dispatchFrame = (frame: string) => {
        const lines = frame.split(/\r?\n/);
        let eventName = "message";
        const dataLines: string[] = [];
        for (const line of lines) {
          if (line.startsWith("event:")) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith("data:")) {
            dataLines.push(line.slice(5).trim());
          }
        }
        if (dataLines.length === 0) return;
        const raw = dataLines.join("\n");
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          return;
        }
        switch (eventName) {
          case "user-message":
            handlers.onUserMessage?.(parsed as AssistantMessageView);
            break;
          case "text-delta":
            handlers.onTextDelta?.(String((parsed as { text?: string }).text ?? ""));
            break;
          case "tool-call":
            handlers.onToolCall?.(parsed as AssistantToolCallRecord);
            break;
          case "tool-result":
            handlers.onToolResult?.(parsed as AssistantToolCallRecord);
            break;
          case "approval-required":
            handlers.onApprovalRequired?.(parsed as AssistantApprovalView);
            break;
          case "done":
            handlers.onDone?.(
              parsed as {
                threadTitle: string;
                message: AssistantMessageView;
                approvals: AssistantApprovalView[];
                mcpWarnings: Array<{ canonicalKey: string; reason: string }>;
              },
            );
            break;
          case "error":
            handlers.onError?.(String((parsed as { message?: string }).message ?? "스트림 오류"));
            break;
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let sepIndex = buffer.indexOf("\n\n");
        while (sepIndex !== -1) {
          const frame = buffer.slice(0, sepIndex).trim();
          buffer = buffer.slice(sepIndex + 2);
          if (frame) dispatchFrame(frame);
          sepIndex = buffer.indexOf("\n\n");
        }
      }
      if (buffer.trim()) {
        dispatchFrame(buffer.trim());
      }
    },
  },

  messaging: {
    directory: () => apiRequest<MessagingDirectoryView>("/api/v1/messages/directory"),
    listRooms: () => apiRequest<ChatRoomSummaryView[]>("/api/v1/messages/rooms"),
    createOrOpenRoom: (payload: {
      kind: ChatRoomKind;
      roomType?: ChatRoomType;
      targetUserId?: string;
      targetBotId?: string;
      name?: string;
      description?: string;
      memberUserIds?: string[];
      memberBotIds?: string[];
    }) =>
      apiRequest<ChatRoomDetailView>("/api/v1/messages/rooms", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    getRoom: (roomId: string) =>
      apiRequest<ChatRoomDetailView>(`/api/v1/messages/rooms/${encodeURIComponent(roomId)}`),
    updateRoom: (
      roomId: string,
      payload: {
        name?: string;
        description?: string;
        roomType?: ChatRoomType;
        pinned?: boolean;
        muted?: boolean;
        notifyMode?: RoomNotifyMode;
        hidden?: boolean;
        archived?: boolean;
        defaultBotIds?: string[];
        overrideModel?: string | null;
        overrideThinking?: AgentThinkingOverride | null;
        approvalPolicy?: AgentApprovalPolicy;
        retentionDays?: number;
      },
    ) =>
      apiRequest<ChatRoomDetailView>(`/api/v1/messages/rooms/${encodeURIComponent(roomId)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    addMembers: (roomId: string, payload: { userIds?: string[]; botIds?: string[] }) =>
      apiRequest<ChatRoomDetailView>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/members`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    removeMember: (roomId: string, memberId: string) =>
      apiRequest<void>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(memberId)}`,
        { method: "DELETE" },
      ),
    markRead: (roomId: string, seq?: number) =>
      apiRequest<{ roomId: string; lastReadSeq: number }>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/read`,
        {
          method: "PATCH",
          body: JSON.stringify(seq !== undefined ? { seq } : {}),
        },
      ),
    resetContext: (roomId: string) =>
      apiRequest<ChatMessageView>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/reset-context`,
        { method: "POST" },
      ),
    listMessages: (
      roomId: string,
      params?: { beforeSeq?: number; afterSeq?: number; q?: string; limit?: number },
    ) =>
      apiRequest<ChatMessagesPageView>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/messages${buildQueryString(params ?? {})}`,
      ),
    sendMessage: (
      roomId: string,
      payload: {
        clientMsgId?: string;
        bodyText: string;
        bodyDoc?: Record<string, unknown> | null;
        replyToMessageId?: string | null;
        attachmentIds?: string[];
        mentions?: ChatMention[];
      },
    ) =>
      apiRequest<ChatMessageView>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/messages`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    syncLocalRun: (
      roomId: string,
      payload: {
        clientRunId: string;
        providerKind: "claude" | "codex" | "antigravity";
        providerLabel: string;
        modelId: string;
        promptText: string;
        replyText: string;
        replyToMessageId?: string | null;
        toolCalls: Array<{
          callId: string;
          toolName: string;
          status: "running" | "completed" | "failed";
          summary?: string;
          inputPreview?: string;
          outputPreview?: string;
        }>;
      },
    ) =>
      apiRequest<SyncLocalRunResultView>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/local-runs`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    deleteMessage: (roomId: string, messageId: string) =>
      apiRequest<void>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(messageId)}`,
        { method: "DELETE" },
      ),
    toggleReaction: (roomId: string, messageId: string, emoji: string) =>
      apiRequest<ChatReactionSummaryView[]>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(messageId)}/reactions`,
        {
          method: "POST",
          body: JSON.stringify({ emoji }),
        },
      ),
    listAttachments: (roomId: string, limit = 40) =>
      apiRequest<ChatAttachmentView[]>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/attachments${buildQueryString({ limit })}`,
      ),
    uploadAttachment: (
      roomId: string,
      payload: {
        fileName: string;
        mimeType: string;
        contentBase64: string;
        width?: number | null;
        height?: number | null;
      },
    ) =>
      apiRequest<ChatAttachmentView>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/attachments`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    decideApproval: (
      approvalId: string,
      payload: { decision: "approve" | "reject"; reason?: string },
    ) =>
      apiRequest<ChatApprovalView>(
        `/api/v1/messages/approvals/${encodeURIComponent(approvalId)}/decision`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    listSchedules: (roomId: string) =>
      apiRequest<BotScheduleView[]>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/schedules`,
      ),
    listRoomMemories: (roomId: string) =>
      apiRequest<RoomMemoryView[]>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/memories`,
      ),
    createRoomMemory: (
      roomId: string,
      payload: {
        category: AssistantMemoryCategory;
        content: string;
        importance?: number;
      },
    ) =>
      apiRequest<RoomMemoryView>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/memories`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    deleteRoomMemory: (roomId: string, memoryId: string) =>
      apiRequest<void>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/memories/${encodeURIComponent(memoryId)}`,
        { method: "DELETE" },
      ),
    createSchedule: (
      roomId: string,
      payload: {
        botId?: string;
        title: string;
        prompt: string;
        scheduleKind: BotScheduleKind;
        cronExpr?: string | null;
        runAt?: string | null;
        timezone?: string;
        enabled?: boolean;
        notifyOnComplete?: boolean;
      },
    ) =>
      apiRequest<BotScheduleView>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/schedules`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    updateSchedule: (
      roomId: string,
      scheduleId: string,
      payload: {
        title?: string;
        prompt?: string;
        cronExpr?: string | null;
        runAt?: string | null;
        timezone?: string;
        enabled?: boolean;
        notifyOnComplete?: boolean;
      },
    ) =>
      apiRequest<BotScheduleView>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/schedules/${encodeURIComponent(scheduleId)}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        },
      ),
    deleteSchedule: (roomId: string, scheduleId: string) =>
      apiRequest<void>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/schedules/${encodeURIComponent(scheduleId)}`,
        { method: "DELETE" },
      ),
    runScheduleNow: (roomId: string, scheduleId: string) =>
      apiRequest<{ schedule: BotScheduleView; message: ChatMessageView | null }>(
        `/api/v1/messages/rooms/${encodeURIComponent(roomId)}/schedules/${encodeURIComponent(scheduleId)}/run-now`,
        { method: "POST" },
      ),
    listBookmarks: () => apiRequest<ChatMessageBookmarkView[]>("/api/v1/messages/bookmarks"),
    addBookmark: (messageId: string) =>
      apiRequest<ChatMessageBookmarkView>(
        `/api/v1/messages/bookmarks/${encodeURIComponent(messageId)}`,
        { method: "POST" },
      ),
    removeBookmark: (messageId: string) =>
      apiRequest<void>(`/api/v1/messages/bookmarks/${encodeURIComponent(messageId)}`, {
        method: "DELETE",
      }),
  },

  adminMessaging: {
    getPolicy: () => apiRequest<AdminMessagingPolicyView>("/api/v1/admin/messaging/policy"),
    updatePolicy: (payload: {
      defaultChannelIds?: string[];
      editWindowHours?: number;
      maxAttachmentMb?: number;
      linkPreviewEnabled?: boolean;
      approvalRoles?: string[];
      monthlyBudgetUsd?: number;
      allowModelOverride?: boolean;
    }) =>
      apiRequest<AdminMessagingPolicyView>("/api/v1/admin/messaging/policy", {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
  },
};
