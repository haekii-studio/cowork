import { apiRequest, buildQueryString } from "./http";
import { resolveApiUrl } from "./host-connection";
import type {
  AdminAppNavItemView,
  AppDetailView,
  AppInstallScope,
  AppSummaryView,
  BuilderPluginToolsView,
  BuilderSourcesOverviewView,
  BuilderToolTestResultView,
  CatalogItemType,
  CatalogSkillFileDetail,
  CreatedGitConnectionView,
  CreatedPublicPluginSourceView,
  FavoriteAppItemView,
  GitConnectionRepoView,
  GitConnectionView,
  GitProvider,
  GitRepoActivationState,
  InstallPluginResultView,
  McpAuditLogView,
  NotificationListView,
  NotificationView,
  PatScope,
  PatView,
  PluginAgentBindingsView,
  PluginAgentBindingView,
  PluginDetailView,
  PluginListParams,
  PluginListView,
  PluginPermissionMode,
  PluginSidebarPrefItem,
  PluginSkillDetail,
  PluginSkillFilesView,
  PluginSyncResultView,
  ProjectSnippets,
  ProjectView,
  PublicSourceKind,
  PushConfigView,
  PushSubscriptionView,
  PushTestResultView,
  RefreshPluginMcpToolsView,
  RegisteredAppView,
  RotatedWebhookSecretView,
  ScanGitConnectionResultView,
  SecurityAuditLogView,
  StorageDriver,
  SyncGitRepoResultView,
  SyncPublicSourceResultView,
  TeamSidebarDefaultItem,
  TestMailResultView,
  TestStorageResultView,
  UpsertPushSubscriptionPayload,
  VerifyGitConnectionResultView,
  WorkspaceSmtpView,
  WorkspaceStorageView,
} from "./types";

/** 앱 · 알림 · 메일(SMTP) · 스토리지 · 보안 감사 · 프로젝트 · PAT · MCP API 묶음입니다. */
export const appsApi = {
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
};

export const notificationsApi = {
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
  getPushConfig: () => apiRequest<PushConfigView>("/api/v1/notifications/push/config"),
  listPushSubscriptions: () =>
    apiRequest<{ items: PushSubscriptionView[] }>("/api/v1/notifications/push/subscriptions"),
  upsertPushSubscription: (payload: UpsertPushSubscriptionPayload) =>
    apiRequest<PushSubscriptionView>("/api/v1/notifications/push/subscriptions", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deletePushSubscription: (id: string) =>
    apiRequest<{ revoked: boolean }>(
      `/api/v1/notifications/push/subscriptions/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    ),
  unsubscribePush: (endpoint: string) =>
    apiRequest<{ revoked: boolean }>("/api/v1/notifications/push/unsubscribe", {
      method: "POST",
      body: JSON.stringify({ endpoint }),
    }),
  sendTestPush: (payload?: { subscriptionId?: string }) =>
    apiRequest<PushTestResultView>("/api/v1/notifications/push/test", {
      method: "POST",
      body: JSON.stringify(payload ?? {}),
    }),
};

export const smtpApi = {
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
};

export const storageApi = {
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
    region?: string;
    endpoint?: string;
    accessKeyId?: string;
    secretAccessKey?: string;
    pathStyle?: boolean;
  }) =>
    apiRequest<TestStorageResultView>("/api/v1/admin/storage/test", {
      method: "POST",
      body: JSON.stringify(payload ?? {}),
    }),
};

export const securityAuditApi = {
  list: (params?: { action?: string; appSlug?: string; limit?: number }) =>
    apiRequest<SecurityAuditLogView[]>(
      `/api/v1/admin/audit-logs${buildQueryString(params ?? {})}`,
    ),
};

export const projectsApi = {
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
};

export const tokensApi = {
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
};

export const mcpApi = {
  listAuditLogs: (params?: { limit?: number; project?: string }) =>
    apiRequest<McpAuditLogView[]>(
      `/api/v1/mcp/audit-logs${buildQueryString(params ?? {})}`,
    ),
};

export const pluginsApi = {
  list: (params?: PluginListParams) =>
    apiRequest<PluginListView>(
      `/api/v1/plugins${buildQueryString({
        tab: params?.tab,
        q: params?.q,
        category: params?.category,
        capability: params?.capability,
        source: params?.source,
      })}`,
    ),
  get: (slug: string, itemType?: CatalogItemType) =>
    apiRequest<PluginDetailView>(
      `/api/v1/plugins/${encodeURIComponent(slug)}${buildQueryString({ itemType })}`,
    ),
  sync: (slug: string, itemType?: CatalogItemType) =>
    apiRequest<PluginSyncResultView>(
      `/api/v1/plugins/${encodeURIComponent(slug)}/sync${buildQueryString({ itemType })}`,
      { method: "POST" },
    ),
  updateSidebarDefault: (slug: string, payload: { visible?: boolean; order?: number }) =>
    apiRequest<{ slug: string; teamSidebarVisible: boolean; teamSidebarOrder: number }>(
      `/api/v1/plugins/${encodeURIComponent(slug)}/sidebar-default`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    ),
  reorderSidebarDefaults: (items: TeamSidebarDefaultItem[]) =>
    apiRequest<{ updatedCount: number }>("/api/v1/plugins/sidebar-default/order", {
      method: "PUT",
      body: JSON.stringify({ items }),
    }),
  saveSidebarPrefs: (items: PluginSidebarPrefItem[]) =>
    apiRequest<{ updatedCount: number }>("/api/v1/plugins/sidebar-prefs", {
      method: "PUT",
      body: JSON.stringify({ items }),
    }),
  resetSidebarPref: (slug: string) =>
    apiRequest<void>(`/api/v1/plugins/sidebar-prefs/${encodeURIComponent(slug)}`, {
      method: "DELETE",
    }),
  resetAllSidebarPrefs: () =>
    apiRequest<void>("/api/v1/plugins/sidebar-prefs", {
      method: "DELETE",
    }),
  listSkillFiles: (slug: string, itemType?: CatalogItemType) =>
    apiRequest<PluginSkillFilesView>(
      `/api/v1/plugins/${encodeURIComponent(slug)}/skill/files${buildQueryString({ itemType })}`,
    ),
  getSkillFile: (slug: string, relPath: string, itemType?: CatalogItemType) =>
    apiRequest<CatalogSkillFileDetail>(
      `/api/v1/plugins/${encodeURIComponent(slug)}/skill/file${buildQueryString({
        path: relPath,
        itemType,
      })}`,
    ),
  getSkillFileRawUrl: (slug: string, relPath: string, itemType?: CatalogItemType) =>
    resolveApiUrl(
      `/api/v1/plugins/${encodeURIComponent(slug)}/skill/file/raw${buildQueryString({
        path: relPath,
        itemType,
      })}`,
    ),
  getPluginSkillDetail: (slug: string, skillSlug: string, itemType?: CatalogItemType) =>
    apiRequest<PluginSkillDetail>(
      `/api/v1/plugins/${encodeURIComponent(slug)}/skills/${encodeURIComponent(skillSlug)}${buildQueryString({ itemType })}`,
    ),
  getPluginSkillFile: (
    slug: string,
    skillSlug: string,
    relPath: string,
    itemType?: CatalogItemType,
  ) =>
    apiRequest<CatalogSkillFileDetail>(
      `/api/v1/plugins/${encodeURIComponent(slug)}/skills/${encodeURIComponent(skillSlug)}/file${buildQueryString({
        path: relPath,
        itemType,
      })}`,
    ),
  getPluginSkillFileRawUrl: (
    slug: string,
    skillSlug: string,
    relPath: string,
    itemType?: CatalogItemType,
  ) =>
    resolveApiUrl(
      `/api/v1/plugins/${encodeURIComponent(slug)}/skills/${encodeURIComponent(skillSlug)}/file/raw${buildQueryString({
        path: relPath,
        itemType,
      })}`,
    ),
  refreshMcpTools: (slug: string, params?: { itemType?: CatalogItemType; serverKey?: string }) =>
    apiRequest<RefreshPluginMcpToolsView>(
      `/api/v1/plugins/${encodeURIComponent(slug)}/refresh-mcp-tools${buildQueryString(params ?? {})}`,
      { method: "POST" },
    ),
  install: (slug: string, payload?: { itemType?: CatalogItemType; pinned?: boolean }) =>
    apiRequest<InstallPluginResultView>(`/api/v1/plugins/${encodeURIComponent(slug)}/install`, {
      method: "POST",
      body: JSON.stringify(payload ?? {}),
    }),
  uninstall: (slug: string, itemType?: CatalogItemType) =>
    apiRequest<void>(
      `/api/v1/plugins/${encodeURIComponent(slug)}/install${buildQueryString({ itemType })}`,
      { method: "DELETE" },
    ),
  listAgents: (slug: string, itemType?: CatalogItemType) =>
    apiRequest<PluginAgentBindingsView>(
      `/api/v1/plugins/${encodeURIComponent(slug)}/agents${buildQueryString({ itemType })}`,
    ),
  updateAgentBinding: (
    slug: string,
    agentId: string,
    payload: {
      itemType?: CatalogItemType;
      enabled?: boolean;
      permissionMode?: PluginPermissionMode;
    },
  ) =>
    apiRequest<PluginAgentBindingView>(
      `/api/v1/plugins/${encodeURIComponent(slug)}/agents/${encodeURIComponent(agentId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    ),
};

export const builderApi = {
  sources: {
    overview: () => apiRequest<BuilderSourcesOverviewView>("/api/v1/builder/sources"),
    verifyConnection: (payload: {
      provider: GitProvider;
      baseUrl: string;
      token: string;
      allowPrivateNetwork?: boolean;
    }) =>
      apiRequest<VerifyGitConnectionResultView>("/api/v1/builder/sources/connections/verify", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    createConnection: (payload: {
      name: string;
      provider: GitProvider;
      baseUrl: string;
      token: string;
      allowPrivateNetwork?: boolean;
      pollIntervalSeconds?: number;
      enabled?: boolean;
    }) =>
      apiRequest<CreatedGitConnectionView>("/api/v1/builder/sources/connections", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    updateConnection: (
      id: string,
      payload: {
        name?: string;
        baseUrl?: string;
        token?: string;
        allowPrivateNetwork?: boolean;
        pollIntervalSeconds?: number;
        enabled?: boolean;
      },
    ) =>
      apiRequest<GitConnectionView>(
        `/api/v1/builder/sources/connections/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        },
      ),
    removeConnection: (id: string) =>
      apiRequest<void>(`/api/v1/builder/sources/connections/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    rotateWebhook: (id: string) =>
      apiRequest<RotatedWebhookSecretView>(
        `/api/v1/builder/sources/connections/${encodeURIComponent(id)}/rotate-webhook`,
        { method: "POST" },
      ),
    scanConnection: (id: string, payload?: { maxRepos?: number }) =>
      apiRequest<ScanGitConnectionResultView>(
        `/api/v1/builder/sources/connections/${encodeURIComponent(id)}/scan`,
        {
          method: "POST",
          body: JSON.stringify(payload ?? {}),
        },
      ),
    setRepoActivation: (
      connectionId: string,
      payload: {
        repoFullName: string;
        cloneUrl: string;
        webUrl?: string;
        defaultBranch?: string;
        isPrivate?: boolean;
        activationState?: GitRepoActivationState;
        syncImmediately?: boolean;
      },
    ) =>
      apiRequest<GitConnectionRepoView>(
        `/api/v1/builder/sources/connections/${encodeURIComponent(connectionId)}/repos`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    updateRepo: (
      connectionId: string,
      repoId: string,
      payload: {
        defaultBranch?: string;
        enabled?: boolean;
        activationState?: GitRepoActivationState;
      },
    ) =>
      apiRequest<GitConnectionRepoView>(
        `/api/v1/builder/sources/connections/${encodeURIComponent(connectionId)}/repos/${encodeURIComponent(repoId)}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        },
      ),
    syncRepo: (connectionId: string, repoId: string) =>
      apiRequest<SyncGitRepoResultView>(
        `/api/v1/builder/sources/connections/${encodeURIComponent(connectionId)}/repos/${encodeURIComponent(repoId)}/sync`,
        { method: "POST" },
      ),
    addPublicSource: (payload: {
      repoUrl: string;
      sourceKind: PublicSourceKind;
      name?: string;
      gitRef?: string;
      pollIntervalSeconds?: number;
    }) =>
      apiRequest<CreatedPublicPluginSourceView>("/api/v1/builder/sources/public", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    syncPublicSource: (slug: string) =>
      apiRequest<SyncPublicSourceResultView>(
        `/api/v1/builder/sources/public/${encodeURIComponent(slug)}/sync`,
        { method: "POST" },
      ),
    removePublicSource: (slug: string) =>
      apiRequest<void>(`/api/v1/builder/sources/public/${encodeURIComponent(slug)}`, {
        method: "DELETE",
      }),
  },
  listTools: (slug: string, itemType?: CatalogItemType) =>
    apiRequest<BuilderPluginToolsView>(
      `/api/v1/builder/plugins/${encodeURIComponent(slug)}/tools${buildQueryString({ itemType })}`,
    ),
  testTool: (
    slug: string,
    payload: {
      itemType?: CatalogItemType;
      toolName: string;
      args?: Record<string, unknown>;
    },
  ) =>
    apiRequest<BuilderToolTestResultView>(
      `/api/v1/builder/plugins/${encodeURIComponent(slug)}/test`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
};
