import { apiRequest, buildQueryString } from "./http";
import type {
  ApproveProposalResult,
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
  CursorSlice,
  FeedLinkPreview,
  FeedMediaAttachment,
  FeedPostKind,
  FeedPostView,
  FeedReactionEmoji,
  FeedReactionSummaryView,
  FeedSourceView,
  FeedVisibility,
  GlobalRevisionView,
  ImpactReport,
  IncomingSkillFileInput,
  KnowledgeConstraintRuleKind,
  KnowledgeConstraintView,
  KnowledgeDomainGroup,
  KnowledgeEntityTypeView,
  KnowledgeNamespace,
  KnowledgeProposalKind,
  KnowledgeProposalStatus,
  KnowledgeProposalView,
  KnowledgeRelationTypeView,
  KnowledgeReviewReport,
  KnowledgeSchemaView,
  KnowledgeSourceChannel,
  OntologyEntityDetail,
  OntologyEntitySummary,
  OntologyStatsView,
  OntologyStatus,
  OntologyValidityFilter,
  PinnedKnowledgeSummary,
  ProjectContextBindingView,
  RevisionView,
  SupersedeEntityResult,
  SyncFeedResult,
  UploadedMediaView,
} from "./types";

/** 지식베이스 · 카탈로그 · 피드 API 묶음입니다. */
export const ontologyApi = {
  stats: (asOf?: string) =>
    apiRequest<OntologyStatsView>(`/api/v1/ontology/stats${buildQueryString({ asOf })}`),
  pinnedSummary: (params?: { asOf?: string; limit?: number }) =>
    apiRequest<PinnedKnowledgeSummary>(
      `/api/v1/ontology/pinned-summary${buildQueryString(params ?? {})}`,
    ),
  reviewCandidates: (params?: { asOf?: string; expiringWithinDays?: number }) =>
    apiRequest<KnowledgeReviewReport>(
      `/api/v1/ontology/review-candidates${buildQueryString(params ?? {})}`,
    ),
  globalRevisions: (limit = 50) =>
    apiRequest<GlobalRevisionView[]>(`/api/v1/ontology/revisions${buildQueryString({ limit })}`),
  list: (params: {
    q?: string;
    namespace?: KnowledgeNamespace;
    domainGroup?: KnowledgeDomainGroup;
    status?: OntologyStatus;
    pinned?: boolean;
    asOf?: string;
    includeExpired?: boolean;
    includeScheduled?: boolean;
    validity?: OntologyValidityFilter;
    cursor?: string;
    size?: number;
  }) =>
    apiRequest<CursorSlice<OntologyEntitySummary>>(
      `/api/v1/ontology/entities${buildQueryString({
        ...params,
        pinned: params.pinned === undefined ? undefined : String(params.pinned),
        includeExpired:
          params.includeExpired === undefined ? undefined : String(params.includeExpired),
        includeScheduled:
          params.includeScheduled === undefined ? undefined : String(params.includeScheduled),
      })}`,
    ),
  get: (entityKey: string) =>
    apiRequest<OntologyEntityDetail>(`/api/v1/ontology/entities/${encodeURIComponent(entityKey)}`),
  create: (payload: {
    entityKey: string;
    domainGroup: KnowledgeDomainGroup;
    title?: string;
    summary?: string;
    status?: OntologyStatus;
    pinned?: boolean;
    validFrom?: string | null;
    validTo?: string | null;
    attributes: Record<string, unknown>;
    reason?: string;
    sourceChannel?: KnowledgeSourceChannel;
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
      pinned?: boolean;
      validFrom?: string | null;
      validTo?: string | null;
      attributes?: Record<string, unknown>;
      reason?: string;
      sourceChannel?: KnowledgeSourceChannel;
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
  supersede: (
    entityKey: string,
    payload: {
      newEntityKey: string;
      domainGroup?: KnowledgeDomainGroup;
      title?: string;
      summary?: string;
      attributes: Record<string, unknown>;
      effectiveFrom?: string;
      validTo?: string | null;
      pinned?: boolean;
      reason?: string;
      sourceChannel?: KnowledgeSourceChannel;
    },
  ) =>
    apiRequest<SupersedeEntityResult>(
      `/api/v1/ontology/entities/${encodeURIComponent(entityKey)}/supersede`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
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
  /** TBox 동적 스키마 조회 · 관리 (ADR-0024) */
  schema: () => apiRequest<KnowledgeSchemaView>("/api/v1/ontology/schema"),
  createEntityType: (payload: {
    slug: string;
    namespace: string;
    label: string;
    keyPrefix: string;
    icon?: string;
    description?: string;
    requiredFields?: string[];
    optionalFields?: string[];
    defaultTemplate?: Record<string, unknown>;
    invariantCode?: string | null;
  }) =>
    apiRequest<KnowledgeEntityTypeView>("/api/v1/ontology/schema/entity-types", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateEntityType: (
    slug: string,
    payload: {
      label?: string;
      icon?: string;
      description?: string;
      requiredFields?: string[];
      optionalFields?: string[];
      defaultTemplate?: Record<string, unknown>;
    },
  ) =>
    apiRequest<KnowledgeEntityTypeView>(
      `/api/v1/ontology/schema/entity-types/${encodeURIComponent(slug)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    ),
  deleteEntityType: (slug: string) =>
    apiRequest<void>(`/api/v1/ontology/schema/entity-types/${encodeURIComponent(slug)}`, {
      method: "DELETE",
    }),
  createRelationType: (payload: {
    key: string;
    label: string;
    inverseLabel: string;
    fromTypes?: string[];
    toTypes?: string[];
    description?: string;
  }) =>
    apiRequest<KnowledgeRelationTypeView>("/api/v1/ontology/schema/relation-types", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteRelationType: (key: string) =>
    apiRequest<void>(`/api/v1/ontology/schema/relation-types/${encodeURIComponent(key)}`, {
      method: "DELETE",
    }),
  createConstraint: (payload: {
    code: string;
    label: string;
    targetType: string;
    ruleKind: KnowledgeConstraintRuleKind;
    config?: Record<string, unknown>;
    enabled?: boolean;
  }) =>
    apiRequest<KnowledgeConstraintView>("/api/v1/ontology/schema/constraints", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateConstraint: (
    id: string,
    payload: {
      label?: string;
      enabled?: boolean;
      config?: Record<string, unknown>;
    },
  ) =>
    apiRequest<KnowledgeConstraintView>(
      `/api/v1/ontology/schema/constraints/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    ),
  /** 원본 비파괴 변경 제안 큐 (ADR-0024) */
  listProposals: (params?: { status?: KnowledgeProposalStatus; entityKey?: string; limit?: number }) =>
    apiRequest<KnowledgeProposalView[]>(
      `/api/v1/ontology/proposals${buildQueryString(params ?? {})}`,
    ),
  createProposal: (payload: {
    entityKey: string;
    domainGroup: KnowledgeDomainGroup;
    kind: KnowledgeProposalKind;
    afterPatch: Record<string, unknown>;
    reason?: string;
    sourceChannel?: KnowledgeSourceChannel;
  }) =>
    apiRequest<KnowledgeProposalView>("/api/v1/ontology/proposals", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  approveProposal: (
    id: string,
    payload?: {
      mode?: "apply" | "supersede";
      reviewNote?: string;
    },
  ) =>
    apiRequest<ApproveProposalResult>(
      `/api/v1/ontology/proposals/${encodeURIComponent(id)}/approve`,
      {
        method: "POST",
        body: JSON.stringify(payload ?? { mode: "apply" }),
      },
    ),
  rejectProposal: (id: string, payload?: { reviewNote?: string }) =>
    apiRequest<KnowledgeProposalView>(
      `/api/v1/ontology/proposals/${encodeURIComponent(id)}/reject`,
      {
        method: "POST",
        body: JSON.stringify(payload ?? {}),
      },
    ),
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
      version?: string;
      homepageUrl?: string | null;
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
