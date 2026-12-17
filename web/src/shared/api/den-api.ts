import { queryOptions } from "@tanstack/react-query";
import { apiRequest, buildQueryString } from "./http";
import type {
  CatalogItemDetail,
  CatalogItemSummary,
  CatalogItemType,
  CatalogSkillFileDetail,
  CatalogVisibility,
  CursorSlice,
  FeedLinkPreview,
  FeedMediaAttachment,
  FeedPostKind,
  FeedPostView,
  FeedReactionEmoji,
  FeedReactionSummaryView,
  FeedSourceView,
  FeedVisibility,
  ImpactReport,
  McpAuditLogView,
  OntologyDomainGroup,
  OntologyEntityDetail,
  OntologyEntitySummary,
  OntologyNamespace,
  OntologyStatsView,
  OntologyStatus,
  PatScope,
  PatView,
  ProjectSnippets,
  ProjectView,
  RevisionView,
  SyncFeedResult,
  UploadedMediaView,
  UserRole,
  UserView,
  YamlImportResult,
} from "./types";

export const denQueryKeys = {
  me: ["auth", "me"] as const,
  users: ["auth", "users"] as const,
  ontologyStats: ["ontology", "stats"] as const,
  ontologyList: (params: Record<string, unknown>) => ["ontology", "entities", params] as const,
  ontologyDetail: (entityKey: string) => ["ontology", "entity", entityKey] as const,
  ontologyRevisions: (entityKey: string) => ["ontology", "revisions", entityKey] as const,
  ontologyImpact: (entityKey: string) => ["ontology", "impact", entityKey] as const,
  catalogList: (params: Record<string, unknown>) => ["catalog", "items", params] as const,
  catalogDetail: (type: CatalogItemType, slug: string) => ["catalog", "item", type, slug] as const,
  catalogSkillFile: (slug: string, path: string) => ["catalog", "skill-file", slug, path] as const,
  feedSources: ["catalog", "feed-sources"] as const,
  projects: ["projects"] as const,
  projectSnippets: (slug: string) => ["projects", slug, "snippets"] as const,
  tokens: ["tokens"] as const,
  mcpAuditLogs: (params: Record<string, unknown>) => ["mcp", "audit-logs", params] as const,
  feedRoot: ["feed", "posts"] as const,
  feedPosts: (params: Record<string, unknown>) => ["feed", "posts", params] as const,
};

export const meQueryOptions = () =>
  queryOptions({
    queryKey: denQueryKeys.me,
    queryFn: () => apiRequest<UserView>("/api/v1/auth/me"),
    retry: false,
  });

export const denApi = {
  auth: {
    login: (email: string, password: string) =>
      apiRequest<UserView>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      }),
    logout: () => apiRequest<void>("/api/v1/auth/logout", { method: "POST" }),
    me: () => apiRequest<UserView>("/api/v1/auth/me"),
    listUsers: () => apiRequest<UserView[]>("/api/v1/auth/users"),
    createUser: (payload: {
      email: string;
      displayName: string;
      password: string;
      role: UserRole;
    }) =>
      apiRequest<UserView>("/api/v1/auth/users", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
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
    create: (payload: {
      itemType: CatalogItemType;
      slug: string;
      title: string;
      description: string;
      visibility: CatalogVisibility;
      audience?: "dev" | "ops" | "docs" | "all";
      status?: OntologyStatus;
      tags?: string[];
      spec?: Record<string, unknown>;
      contentBody?: string | null;
      refs?: string[];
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
        status?: OntologyStatus;
        contentBody?: string | null;
        spec?: Record<string, unknown>;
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
    deleteFeed: (slug: string) =>
      apiRequest<void>(`/api/v1/catalog/feed-sources/${encodeURIComponent(slug)}`, {
        method: "DELETE",
      }),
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
};
