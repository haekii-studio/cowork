export type UserRole = "owner" | "admin" | "member";
export type OntologyNamespace =
  | "infra"
  | "secret"
  | "product"
  | "policy"
  | "role"
  | "glossary"
  | "hr";
export type OntologyDomainGroup =
  | "domains"
  | "accounts"
  | "secrets"
  | "products"
  | "policies"
  | "roles"
  | "glossary"
  | "hr";
export type OntologyStatus = "verified" | "inferred" | "needs-review";
export type CatalogItemType = "guide" | "skill" | "mcp" | "bundle" | "app";
export type CatalogRuntime = "workspace" | "assistant" | "universal";
export type ContextBindingMode = "tracked" | "frozen";
export type ContextDriftStatus = "up_to_date" | "outdated" | "drifted" | "frozen";
export type CatalogProposalStatus = "pending" | "approved" | "rejected";
export type CatalogVisibility = "public" | "org_private";
export type CatalogAudience = "dev" | "ops" | "docs" | "all";
export type PatScope =
  | "mcp:read"
  | "ontology:read"
  | "ontology:propose"
  | "ontology:write"
  | "catalog:read"
  | "catalog:write"
  | "projects:write";

export interface CursorSlice<T> {
  items: T[];
  nextCursor: string | null;
}

export interface UserView {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
}

export interface LoginMfaChallengeView {
  mfaRequired: true;
  mfaToken: string;
  email: string;
  delivered: boolean;
  expiresInSeconds: number;
  devCode?: string;
}

export type LoginResponseView = (UserView & { mfaRequired?: false }) | LoginMfaChallengeView;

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

export interface ProjectView {
  id: string;
  slug: string;
  name: string;
  repoSlug: string | null;
  ontologyProductKey: string | null;
  markerToken: string;
  visibility: "public" | "private" | "internal";
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSnippets {
  mcpJson: Record<string, unknown>;
  markerJson: {
    schemaVersion: 1;
    project: string;
    markerToken: string;
  };
}

export interface OntologyStatsView {
  total: number;
  byStatus: Record<OntologyStatus, number>;
  byNamespace: Record<string, number>;
}

export interface OntologyEntitySummary {
  id: string;
  entityKey: string;
  namespace: OntologyNamespace;
  domainGroup: OntologyDomainGroup;
  title: string;
  summary: string;
  status: OntologyStatus;
  currentRevisionNo: number;
  updatedAt: string;
}

export interface OntologyRelationEdge {
  fromEntityKey: string;
  fromDomainGroup: OntologyDomainGroup;
  toEntityKey: string;
  toDomainGroup: OntologyDomainGroup;
  relationType: string;
  sourceField: string;
}

export interface OntologyEntityDetail extends OntologyEntitySummary {
  attributes: Record<string, unknown>;
  outgoingRelations: OntologyRelationEdge[];
  incomingRelations: OntologyRelationEdge[];
  createdAt: string;
}

export interface RevisionView {
  id: string;
  revisionNo: number;
  changeType: string;
  statusSnapshot: OntologyStatus;
  attributesSnapshot: Record<string, unknown>;
  diffSummary: string | null;
  reason: string | null;
  actorId: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
}

export interface ImpactReport {
  rootEntityKey: string;
  rootTitle: string;
  directEntities: Array<{
    entityKey: string;
    title: string;
    domainGroup: OntologyDomainGroup;
    status: OntologyStatus;
    depth: number;
    viaRelationType: string;
    viaSourceField: string;
    path: string[];
  }>;
  transitiveEntities: Array<{
    entityKey: string;
    title: string;
    domainGroup: OntologyDomainGroup;
    status: OntologyStatus;
    depth: number;
    viaRelationType: string;
    viaSourceField: string;
    path: string[];
  }>;
  impactedAssets: Array<{
    assetType: "guide" | "skill" | "mcp" | "bundle" | "app" | "feed_source";
    canonicalKey: string;
    title: string;
    refField: string;
    viaEntityKey: string;
    depth: number;
  }>;
}

export interface YamlImportResult {
  created: number;
  updated: number;
  warnings: string[];
  entityKeys: string[];
}

export interface CatalogItemSummary {
  id: string;
  itemType: CatalogItemType;
  slug: string;
  canonicalKey: string;
  title: string;
  description: string;
  visibility: CatalogVisibility;
  origin: "local" | "synced";
  audience: CatalogAudience;
  runtime: CatalogRuntime;
  autonomy: "advisory" | "draft" | "execute" | null;
  tier: "core" | "domain" | "product" | null;
  status: OntologyStatus;
  version: string;
  iconUrl: string | null;
  homepageUrl: string | null;
  screenshots: string[];
  tags: string[];
  updatedAt: string;
}

export interface CatalogSkillFileSummary {
  relPath: string;
  contentHash: string;
  blobSha256: string | null;
  mimeType: string;
  sizeBytes: number;
  isBinary: boolean;
  executable: boolean;
  lineCount: number;
  downloadUrl: string;
  updatedAt: string;
}

export interface IncomingSkillFileInput {
  relPath: string;
  content?: string;
  contentBase64?: string;
  mimeType?: string;
  isBinary?: boolean;
  executable?: boolean;
}

export interface CatalogItemDetail extends CatalogItemSummary {
  feedSourceId: string | null;
  screenshots: string[];
  activation: Record<string, unknown>;
  spec: Record<string, unknown>;
  contentBody: string | null;
  refs: Array<{ targetEntityKey: string; refField: string }>;
  files: CatalogSkillFileSummary[];
  bundleMembers: CatalogItemSummary[];
  createdAt: string;
}

export interface CatalogSkillFileDetail extends CatalogSkillFileSummary {
  content: string | null;
}

export interface FeedSourceView {
  id: string;
  slug: string;
  name: string;
  repoUrl: string;
  gitRef: string;
  paths: string[];
  productEntityKey: string | null;
  visibility: CatalogVisibility;
  enabled: boolean;
  lastSyncedCommit: string | null;
  lastSyncedAt: string | null;
  lastSyncStatus: "idle" | "syncing" | "success" | "failed";
  lastSyncError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SyncFeedResult {
  sourceSlug: string;
  commitSha: string;
  importedCount: number;
  skippedCount: number;
  warnings: string[];
}

export type McpGuardMode = "project_query" | "marker_verified" | "initialize_open" | "rejected";
export type McpAuditStatus = "ok" | "denied" | "error";

export interface McpAuditLogView {
  id: string;
  traceId: string;
  userId: string | null;
  patId: string | null;
  projectSlug: string | null;
  guardMode: McpGuardMode;
  method: string;
  targetName: string | null;
  status: McpAuditStatus;
  latencyMs: number;
  createdAt: string;
}

export type FeedAuthorType = "user" | "agent" | "system";
export type FeedAvatarStyle = "aura" | "pastel" | "tile";
export type FeedPostKind = "post" | "agent_report" | "announcement" | "approval_notice";
export type FeedVisibility = "org" | "project" | "admin_only";
export type FeedReactionEmoji = "thumbs_up" | "heart" | "sparkles" | "rocket" | "eyes";

export interface FeedMediaAttachment {
  url: string;
  alt: string;
  mimeType?: string;
}

export interface FeedLinkPreview {
  url: string;
  title: string;
  description: string;
  imageUrl: string | null;
  siteName: string | null;
  hostname: string;
}

export interface FeedReactionSummaryView {
  emoji: FeedReactionEmoji;
  count: number;
  reactedByMe: boolean;
}

export interface FeedPostView {
  id: string;
  authorType: FeedAuthorType;
  authorUserId: string | null;
  authorName: string;
  authorHandle: string;
  authorAvatarStyle: FeedAvatarStyle;
  authorBadge: string | null;
  postKind: FeedPostKind;
  visibility: FeedVisibility;
  projectId: string | null;
  projectSlug: string | null;
  projectName: string | null;
  title: string;
  body: string;
  media: FeedMediaAttachment[];
  linkPreviews: FeedLinkPreview[];
  entityRefs: string[];
  tags: string[];
  pinned: boolean;
  reactions: FeedReactionSummaryView[];
  canDelete: boolean;
  canPin: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UploadedMediaView {
  filename: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
}

export type LlmProviderType = "openai" | "anthropic" | "google" | "openai_compatible";
export type AssistantScope = "personal" | "team" | "org";
export type AssistantEquipmentType = "skill" | "mcp";
export type AssistantMemoryCategory = "preference" | "fact" | "workflow" | "project";
export type AssistantApprovalStatus = "pending" | "executed" | "rejected" | "failed";

export interface BotRoutineConfig {
  id: string;
  title: string;
  prompt: string;
  schedule: string;
  postToFeed: boolean;
  enabled: boolean;
  lastRunAt: string | null;
}

export interface LlmProviderView {
  id: string;
  name: string;
  providerType: LlmProviderType;
  baseUrl: string | null;
  defaultModel: string;
  apiKeyHint: string;
  isDefault: boolean;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AvailableLlmProviderOptionView {
  id: string;
  name: string;
  providerType: LlmProviderType;
  defaultModel: string;
  isDefault: boolean;
}

export interface ActiveLlmStatusView {
  configured: boolean;
  source: "database" | "env" | "none";
  providerId: string | null;
  providerName: string | null;
  providerType: LlmProviderType | null;
  model: string | null;
}

export interface AssistantEquipmentView {
  id: string;
  itemType: AssistantEquipmentType;
  canonicalKey: string;
  slug: string;
  title: string;
  description: string;
  status: string;
  transport: string | null;
  enabled: boolean;
  createdAt: string;
}

export interface AssistantProfileView {
  id: string;
  scope: AssistantScope;
  ownerUserId: string;
  name: string;
  description: string;
  avatarShape: string;
  avatarColor: string;
  avatarUrl: string | null;
  routines: BotRoutineConfig[];
  isDefault: boolean;
  canEdit: boolean;
  canDelete: boolean;
  systemInstructions: string;
  preferredProviderId: string | null;
  preferredModel: string | null;
  activeLlm: ActiveLlmStatusView;
  availableProviders: AvailableLlmProviderOptionView[];
  equipments: AssistantEquipmentView[];
  pendingApprovalCount: number;
  memoryCount: number;
  updatedAt: string;
}

export interface AssistantMemoryView {
  id: string;
  profileId: string | null;
  category: AssistantMemoryCategory;
  content: string;
  importance: number;
  sourceThreadId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AssistantToolCallRecord {
  callId: string;
  toolName: string;
  source: "core" | "mcp";
  args: Record<string, unknown>;
  resultPreview: string;
  status: "ok" | "approval_required" | "error";
}

export interface AssistantMessageView {
  id: string;
  seq: number;
  role: "user" | "assistant";
  content: string;
  toolCalls: AssistantToolCallRecord[];
  modelUsed: string | null;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  createdAt: string;
}

export interface AssistantApprovalView {
  id: string;
  threadId: string;
  messageId: string | null;
  toolName: string;
  title: string;
  summary: string;
  toolArgs: Record<string, unknown>;
  status: AssistantApprovalStatus;
  resultSummary: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface AssistantThreadSummaryView {
  id: string;
  profileId: string;
  title: string;
  lastMessageAt: string;
  createdAt: string;
  pendingApprovalCount: number;
}

export interface AssistantThreadDetailView {
  id: string;
  profileId: string;
  title: string;
  rollingSummary: string;
  lastMessageAt: string;
  createdAt: string;
  messages: AssistantMessageView[];
  approvals: AssistantApprovalView[];
}

export interface BotDailyUsageView {
  date: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  messageCount: number;
}

export interface BotModelUsageView {
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  messageCount: number;
}

export interface BotStatsView {
  profileId: string;
  memoryCount: number;
  memoryCapacityMax: number;
  memoryCharsUsed: number;
  memoryCharsMax: number;
  threadCount: number;
  messageCount: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalEstimatedCostUsd: number;
  last30Days: BotDailyUsageView[];
  byModel: BotModelUsageView[];
}

export interface RunRoutineResultView {
  routineId: string;
  output: string;
  feedPostId: string | null;
  ranAt: string;
}

export interface PublicBrandingView {
  name: string;
  tagline: string;
  themeColor: string;
  hasCustomLogo: boolean;
  logoVersion: number;
  logoUrl: string;
  faviconUrl: string;
  appleTouchIconUrl: string;
  icon192Url: string;
  icon512Url: string;
  updatedAt: string;
}

export interface UploadBrandingLogoPayload {
  logo: {
    mimeType: "image/png" | "image/jpeg" | "image/webp" | "image/svg+xml";
    dataBase64: string;
  };
  favicon: { mimeType: "image/png"; dataBase64: string };
  appleTouchIcon: { mimeType: "image/png"; dataBase64: string };
  icon192: { mimeType: "image/png"; dataBase64: string };
  icon512: { mimeType: "image/png"; dataBase64: string };
}

export interface ContextRevisionFileView {
  relPath: string;
  content: string;
  contentHash: string;
}

export interface CatalogRevisionView {
  id: string;
  catalogItemId: string;
  version: string;
  contentHash: string;
  contentBody: string | null;
  files: ContextRevisionFileView[];
  changelog: string;
  createdBy: string | null;
  createdAt: string;
}

export interface ProjectContextBindingView {
  id: string;
  projectId: string;
  catalogItemId: string;
  canonicalKey: string;
  itemType: CatalogItemType;
  slug: string;
  title: string;
  targetPath: string;
  lockedVersion: string;
  latestVersion: string;
  baseHash: string;
  lastObservedHash: string | null;
  mode: ContextBindingMode;
  frozenReason: string | null;
  driftStatus: ContextDriftStatus;
  lastSyncedAt: string;
  lastCheckedAt: string | null;
  updatedAt: string;
}

export interface CatalogProposalSummaryView {
  id: string;
  targetItemId: string;
  canonicalKey: string;
  itemType: CatalogItemType;
  slug: string;
  itemTitle: string;
  currentVersion: string;
  sourceProjectId: string | null;
  sourceProjectSlug: string | null;
  sourceProjectName: string | null;
  baseVersion: string;
  summary: string;
  status: CatalogProposalStatus;
  publishedVersion: string | null;
  reviewNote: string | null;
  proposedBy: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface CatalogProposalDetailView extends CatalogProposalSummaryView {
  currentContentBody: string | null;
  currentFiles: ContextRevisionFileView[];
  proposedContentBody: string | null;
  proposedFiles: ContextRevisionFileView[];
}

// ============================================================================
// 인앱 플랫폼 · 파운데이션 타입 (ADR 0007)
// ============================================================================

export type OAuthScope =
  | "identity:read"
  | "notifications:write"
  | "files:read"
  | "files:write"
  | "ontology:read";

export type AppAuthMode = "none" | "oauth";
export type AppInstallScope = "org" | "personal";

export interface AppSummaryView {
  id: string;
  slug: string;
  canonicalKey: string;
  title: string;
  description: string;
  visibility: CatalogVisibility;
  version: string;
  iconUrl: string | null;
  homepageUrl: string | null;
  tags: string[];
  launchUrl: string;
  adminUrl: string | null;
  mcpUrl: string | null;
  authMode: AppAuthMode;
  requestedScopes: OAuthScope[];
  allowedGroupIds: string[];
  installedScopes: AppInstallScope[];
  pinned: boolean;
  updatedAt: string;
}

export interface AppDetailView extends AppSummaryView {
  screenshots: string[];
  allowedOrigins: string[];
  oauthClientId: string | null;
  createdAt: string;
}

export interface RegisteredAppView {
  app: AppDetailView;
  oauthCredentials: {
    clientId: string;
    clientSecret: string;
  } | null;
}

export interface AdminAppNavItemView {
  slug: string;
  title: string;
  iconUrl: string | null;
  adminUrl: string;
  allowedOrigins: string[];
  authMode: AppAuthMode;
  oauthClientId: string | null;
  requestedScopes: OAuthScope[];
}

export interface OAuthAuthorizeDecidePayload {
  clientId: string;
  scopes: OAuthScope[];
  codeChallenge: string;
  codeChallengeMethod?: "S256";
  redirectUri?: string;
  approve: boolean;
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

export interface OAuthGrantView {
  id: string;
  clientId: string;
  appSlug: string;
  appName: string;
  approvedScopes: OAuthScope[];
  createdAt: string;
  updatedAt: string;
}

export interface NotificationView {
  id: string;
  appSlug: string | null;
  title: string;
  body: string;
  deepLinkPath: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationListView {
  unreadCount: number;
  items: NotificationView[];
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

export interface UserInvitationView {
  id: string;
  email: string;
  role: UserRole;
  invitedBy: string;
  status?: "pending" | "accepted" | "revoked" | "expired";
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreatedInvitationView {
  invitation: UserInvitationView;
  inviteUrl: string;
  delivered: boolean;
}

export interface PublicInvitationView {
  email: string;
  role: UserRole;
  expiresAt: string;
  valid: boolean;
}

export interface WorkspaceSmtpView {
  enabled: boolean;
  requireEmailMfa: boolean;
  host: string | null;
  port: number | null;
  secure: boolean;
  username: string | null;
  hasPassword: boolean;
  passwordHint: string | null;
  fromAddress: string | null;
  updatedAt: string;
}

export interface TestMailResultView {
  delivered: boolean;
  reason?: string;
}

export interface SecurityAuditLogView {
  id: string;
  actorUserId: string | null;
  actorEmail: string | null;
  actorDisplayName: string | null;
  appSlug: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: string;
}
