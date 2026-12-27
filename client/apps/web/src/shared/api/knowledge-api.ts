import { apiRequest, buildQueryString } from "./http";
import type {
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
  CreatedGitConnectionView,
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
  ImpactReport,
  IncomingSkillFileInput,
  OntologyDomainGroup,
  OntologyEntityDetail,
  OntologyEntitySummary,
  OntologyNamespace,
  OntologyStatsView,
  OntologyStatus,
  ProjectContextBindingView,
  RevisionView,
  RotatedWebhookSecretView,
  SyncFeedResult,
  SyncGitRepoResultView,
  UploadedMediaView,
  VerifyGitConnectionResultView,
  YamlImportResult,
} from "./types";

/** 온톨로지 · 카탈로그 · Git 연동 · 피드 API 묶음입니다. */
export const ontologyApi = {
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
};

export const catalogApi = {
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
};

export const gitApi = {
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
};

export const feedApi = {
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
};
