export type UserRole = "owner" | "admin" | "member";
export type PermissionKey =
  | "settings.read"
  | "settings.manage"
  | "directory.read"
  | "directory.manage"
  | "roles.read"
  | "roles.manage"
  | "audit.read"
  | "agents.use"
  | "agents.manage"
  | "apps.use"
  | "apps.publish"
  | "apps.approve"
  | "knowledge.read"
  | "knowledge.propose"
  | "knowledge.write";

export type PermissionDomainId =
  | "settings"
  | "directory"
  | "roles"
  | "audit"
  | "agents"
  | "apps"
  | "knowledge";

export type PermissionGroupId = "org" | "collab" | "apps" | "ontology";
export type AiQuotaStatus = "ok" | "warn_80" | "warn_100" | "blocked";

export interface PermissionLevelMeta {
  id: string;
  label: string;
  keys: PermissionKey[];
  tier: 0 | 1 | 2 | 3;
}

export interface PermissionDomainMeta {
  id: PermissionDomainId;
  label: string;
  description: string;
  icon: string;
  levels: PermissionLevelMeta[];
}

export interface PermissionDefinition {
  key: PermissionKey;
  group: PermissionGroupId;
  domain: PermissionDomainId;
  title: string;
  description: string;
  implies: PermissionKey[];
}

export interface PermissionGroupMeta {
  id: PermissionGroupId;
  label: string;
  description: string;
}

export interface PermissionCatalogView {
  domains: PermissionDomainMeta[];
  groups: PermissionGroupMeta[];
  permissions: PermissionDefinition[];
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
/** TBox 동적 커스텀 유형을 허용하는 확장 슬러그 타입입니다. */
export type KnowledgeNamespace = OntologyNamespace | (string & {});
export type KnowledgeDomainGroup = OntologyDomainGroup | (string & {});
export type KnowledgeSourceChannel = "web" | "mcp" | "assistant" | "system";
export type OntologyStatus = "verified" | "inferred" | "needs-review";
export type CatalogItemType = "guide" | "skill" | "mcp" | "bundle" | "app";
export type CatalogRuntime = "workspace" | "assistant" | "universal";
export type ContextBindingMode = "tracked" | "frozen";
export type ContextDriftStatus = "up_to_date" | "outdated" | "drifted" | "frozen";
export type CatalogProposalStatus = "pending" | "approved" | "rejected";
export type CatalogVisibility = "public" | "org_private";
export type CatalogSourceOrigin = "official" | "org" | "external";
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

export type DeviceType = "desktop" | "mobile" | "tablet";

export type AvatarArtStyle = "3d" | "2d";

export interface UserView {
  id: string;
  publicId?: string;
  email: string;
  displayName: string;
  title?: string;
  phone?: string;
  birthDate?: string;
  note?: string;
  avatarMember?: string | null;
  avatarStyle?: AvatarArtStyle;
  avatarBgColor?: string | null;
  avatarUrl?: string | null;
  avatarDominantColor?: string | null;
  presenceStatus?: PresenceStatus;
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

export interface TransferOwnershipResultView {
  ownerRole: RoleView;
  newOwnerUserId: string;
  previousOwnerUserId: string;
  previousOwnerNextRoleId: string;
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
  avatarStyle?: AvatarArtStyle;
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
  avatarStyle?: AvatarArtStyle;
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
  colorHex?: string;
  icon?: string | null;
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
  accessToken?: string;
  expiresAt?: string;
  sessionId?: string;
}

export interface WsTicketView {
  ticket: string;
  expiresAt: string;
  expiresInSeconds: number;
}

export type AuthUserWithOptionalTokenView = UserView & BearerSessionTokensView;

export type LoginResponseView =
  | (AuthUserWithOptionalTokenView & { mfaRequired?: false; deviceLimitExceeded?: false })
  | LoginMfaChallengeView
  | LoginDeviceLimitChallengeView;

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
  publicId?: string;
  slug: string;
  name: string;
  repoSlug: string | null;
  ontologyProductKey: string | null;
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
  };
}

export type OntologyValidityFilter = "active" | "scheduled" | "expired" | "all";

export interface OntologyStatsView {
  total: number;
  pinned?: number;
  byStatus: Record<OntologyStatus, number>;
  byValidity?: {
    active: number;
    scheduled: number;
    expired: number;
  };
  byNamespace: Record<string, number>;
}

export interface KnowledgeActorSummary {
  id: string;
  displayName: string;
  avatarUrl?: string | null;
  avatarStyle?: AvatarArtStyle | string | null;
  avatarMember?: string | null;
  avatarBgColor?: string | null;
}

export interface OntologyEntitySummary {
  id: string;
  entityKey: string;
  namespace: KnowledgeNamespace;
  domainGroup: KnowledgeDomainGroup;
  title: string;
  summary: string;
  status: OntologyStatus;
  pinned?: boolean;
  validFrom?: string | null;
  validTo?: string | null;
  currentRevisionNo: number;
  sourceChannel?: KnowledgeSourceChannel;
  createdBy?: KnowledgeActorSummary | null;
  updatedBy?: KnowledgeActorSummary | null;
  updatedAt: string;
}

export interface OntologyRelationEdge {
  fromEntityKey: string;
  fromDomainGroup: KnowledgeDomainGroup;
  toEntityKey: string;
  toDomainGroup: KnowledgeDomainGroup;
  relationType: string;
  relationLabel?: string;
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
  sourceChannel?: KnowledgeSourceChannel;
  actorId: string | null;
  actor?: KnowledgeActorSummary | null;
  approvedBy: string | null;
  approver?: KnowledgeActorSummary | null;
  approvedAt: string | null;
  createdAt: string;
}

export interface GlobalRevisionView extends RevisionView {
  entityKey: string;
  entityTitle: string;
  domainGroup: KnowledgeDomainGroup;
  currentRevisionNo: number;
}

export interface PinnedKnowledgeIndexItem {
  entityKey: string;
  title: string;
  domainGroup: KnowledgeDomainGroup;
  namespace: KnowledgeNamespace;
  status: OntologyStatus;
  validFrom: string | null;
  validTo: string | null;
  keyRelations: string[];
}

export interface PinnedKnowledgeSummary {
  asOf: string;
  markdown: string;
  items: PinnedKnowledgeIndexItem[];
  totalPinnedCount: number;
  truncated: boolean;
}

export type KnowledgeViolationKind =
  | "missing_required_relation"
  | "missing_required_field"
  | "orphan_secret";

export interface KnowledgeReviewCandidate {
  kind: "duplicate" | "conflict" | "expiring_soon" | KnowledgeViolationKind;
  severity: "info" | "warning";
  entityKeys: string[];
  title: string;
  summary: string;
  validTo?: string | null;
}

export interface KnowledgeReviewReport {
  asOf: string;
  expiringWithinDays: number;
  duplicates: KnowledgeReviewCandidate[];
  conflicts: KnowledgeReviewCandidate[];
  expiringSoon: KnowledgeReviewCandidate[];
  constraintViolations: KnowledgeReviewCandidate[];
  totalCount: number;
}

export interface SupersedeEntityResult {
  supersededEntityKey: string;
  supersededValidTo: string;
  createdEntity: OntologyEntityDetail;
}

export interface ImpactNode {
  entityKey: string;
  title: string;
  domainGroup: KnowledgeDomainGroup;
  status: OntologyStatus;
  depth: number;
  viaRelationType: string;
  relationLabel?: string;
  viaSourceField: string;
  path: string[];
}

export interface ImpactReport {
  rootEntityKey: string;
  rootTitle: string;
  directEntities: ImpactNode[];
  transitiveEntities: ImpactNode[];
  impactedAssets: Array<{
    assetType: "guide" | "skill" | "mcp" | "bundle" | "app" | "feed_source";
    canonicalKey: string;
    title: string;
    refField: string;
    viaEntityKey: string;
    depth: number;
  }>;
}

export interface KnowledgeEntityTypeView {
  slug: string;
  namespace: string;
  label: string;
  keyPrefix: string;
  icon: string;
  description: string;
  isCore: boolean;
  requiredFields: string[];
  optionalFields: string[];
  defaultTemplate: Record<string, unknown>;
  invariantCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeRelationTypeView {
  key: string;
  label: string;
  inverseLabel: string;
  fromTypes: string[];
  toTypes: string[];
  description: string;
  isCore: boolean;
  createdAt: string;
}

export type KnowledgeConstraintRuleKind =
  | "no_raw_secret"
  | "required_relation"
  | "required_field"
  | "orphan_warning"
  | "expiring_soon";

export interface KnowledgeConstraintView {
  id: string;
  code: string;
  label: string;
  targetType: string;
  ruleKind: KnowledgeConstraintRuleKind;
  config: Record<string, unknown>;
  isLocked: boolean;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeSchemaView {
  entityTypes: KnowledgeEntityTypeView[];
  relationTypes: KnowledgeRelationTypeView[];
  constraints: KnowledgeConstraintView[];
}

export type KnowledgeProposalKind = "create" | "update" | "supersede";
export type KnowledgeProposalStatus = "pending" | "approved" | "rejected";

export interface KnowledgeProposalView {
  id: string;
  entityKey: string;
  domainGroup: KnowledgeDomainGroup;
  kind: KnowledgeProposalKind;
  status: KnowledgeProposalStatus;
  beforeSnapshot: Record<string, unknown> | null;
  afterPatch: Record<string, unknown>;
  reason: string;
  sourceChannel: KnowledgeSourceChannel;
  proposedBy: KnowledgeActorSummary | null;
  reviewedBy: KnowledgeActorSummary | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApproveProposalResult {
  proposal: KnowledgeProposalView;
  mode: "apply" | "supersede";
  entity: OntologyEntityDetail;
  supersededEntityKey?: string;
  supersededValidTo?: string;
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
  sourceOrigin?: CatalogSourceOrigin;
  sourceRepoId?: string | null;
  sourcePath?: string | null;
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

export type PublicSourceKind = "repo" | "index";

export interface PublicIndexEntrySummary {
  slug: string;
  title: string;
  description?: string;
  repoUrl: string;
  gitRef?: string;
  path?: string;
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
  sourceKind?: PublicSourceKind;
  lastEtag?: string | null;
  pollIntervalSeconds?: number;
  diagnostics?: PluginSourceDiagnostic[];
  subscribedEntries?: PublicIndexEntrySummary[];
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

export type McpGuardMode =
  | "project_query"
  | "marker_verified"
  | "initialize_open"
  | "pat_org_open"
  | "rejected";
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
export type FeedAvatarStyle = "bite" | "glyph" | "aura" | "pastel" | "tile";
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
export type AssistantEquipmentType = "skill" | "mcp" | "app" | "guide" | "bundle";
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

export interface DiscoveredLlmModelView {
  id: string;
  label: string;
  ownedBy?: string | null;
  contextWindowTokens?: number | null;
}

export interface LlmProviderModelsView {
  providerId: string | null;
  providerType: LlmProviderType;
  models: DiscoveredLlmModelView[];
  source: "remote" | "fallback";
  errorMessage: string | null;
  fetchedAt: string;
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
  permissionMode?: PluginPermissionMode;
  createdAt: string;
  updatedAt?: string;
}

export type ContextBudgetStatus = "ok" | "warning" | "overflow";

export interface ContextBudgetTrackView {
  usedTokens: number;
  budgetTokens: number;
  percent: number;
  status: ContextBudgetStatus;
}

export interface ContextBudgetItemView {
  id: string;
  label: string;
  description: string;
  tokens: number;
  pluginSlug?: string;
  pluginTitle?: string;
  skillSlug?: string;
  serverKey?: string;
  toolCount?: number;
  enabled: boolean;
}

export interface ContextBudgetConnectedPluginView {
  id: string;
  canonicalKey: string;
  slug: string;
  itemType: AssistantEquipmentType;
  title: string;
  description: string;
  enabled: boolean;
  permissionMode: PluginPermissionMode;
  agentConnectable: boolean;
  skillCount: number;
  mcpServerCount: number;
  mcpToolCount: number;
  skillsTokenEstimate: number;
  mcpToolsTokenEstimate: number;
  totalPreloadTokens: number;
  toolsSyncedAt: string | null;
  hasUi: boolean;
  hasSkill: boolean;
  hasMcp: boolean;
  updatedAt: string;
}

export interface AgentContextBudgetView {
  botId: string;
  modelId: string | null;
  modelLabel: string;
  contextWindowTokens: number;
  contextWindowLabel: string;
  contextWindowSource: "discovered" | "catalog" | "fallback";
  track1: ContextBudgetTrackView;
  track2: ContextBudgetTrackView;
  mcpToolSearchThreshold: number;
  mcpToolSearchActive: boolean;
  skillDescriptionTruncationActive: boolean;
  groups: {
    instructions: {
      totalTokens: number;
      items: ContextBudgetItemView[];
    };
    skills: {
      totalTokens: number;
      items: ContextBudgetItemView[];
    };
    mcpTools: {
      totalTokens: number;
      items: ContextBudgetItemView[];
    };
  };
  connectedPlugins: ContextBudgetConnectedPluginView[];
}

export type AgentEngine = "builtin" | "claude_code" | "codex" | "custom_acp";
export type AgentThinkingLevel = "꺼짐" | "낮음" | "보통" | "높음";
export type AgentInvokeScope = "전체" | "지정 팀" | "초대 방";

export interface AgentCoreConnections {
  knowledge: boolean;
  feed: boolean;
  memory: boolean;
}

export interface AssistantProfileView {
  id: string;
  publicId?: string;
  scope: AssistantScope;
  ownerUserId: string;
  name: string;
  description: string;
  avatarShape: string;
  avatarColor: string;
  avatarStyle?: AvatarArtStyle;
  avatarUrl: string | null;
  avatarDominantColor?: string | null;
  handle?: string | null;
  engine?: AgentEngine;
  acpEndpoint?: string;
  thinkingLevel?: AgentThinkingLevel;
  invokeScope?: AgentInvokeScope;
  coreConnections?: AgentCoreConnections;
  disabledEquipmentKeys?: string[];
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
  hostId?: string;
  serverVersion?: string;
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
  | "mcp:read";

export type AppAuthMode = "none" | "oauth";
/** 인앱이 선언하는 사용자 기기 권한 */
export type AppBrowserPermission = "microphone";
export type AppInstallScope = "org" | "personal";
export type AppCapability = "ui" | "mcp" | "a2ui" | "skill";
export type AppApprovalStatus = "pending_install" | "approved" | "pending_reapproval";

export interface PendingAppManifestUpdate {
  title: string;
  description: string;
  version: string;
  iconUrl: string | null;
  homepageUrl: string | null;
  tags: string[];
  launchUrl: string;
  adminUrl: string | null;
  mcpUrl: string | null;
  allowedOrigins: string[];
  redirectUris: string[];
  authMode: AppAuthMode;
  requestedScopes: OAuthScope[];
  browserPermissions: AppBrowserPermission[];
  capabilities: AppCapability[];
  reasons: string[];
  detectedCommit: string | null;
  detectedAt: string;
}

export interface AppSummaryView {
  id: string;
  slug: string;
  canonicalKey: string;
  title: string;
  description: string;
  visibility: CatalogVisibility;
  sourceOrigin?: CatalogSourceOrigin;
  version: string;
  iconUrl: string | null;
  homepageUrl: string | null;
  tags: string[];
  launchUrl: string;
  adminUrl: string | null;
  mcpUrl: string | null;
  authMode: AppAuthMode;
  capabilities?: AppCapability[];
  approvalStatus?: AppApprovalStatus;
  pendingManifest?: PendingAppManifestUpdate | null;
  sourceRepoId?: string | null;
  sourcePath?: string | null;
  sourceCommitSha?: string | null;
  sourceLastSyncedAt?: string | null;
  sourceDiagnostics?: PluginSourceDiagnostic[];
  sourceRepoFullName?: string | null;
  sourceWebUrl?: string | null;
  sourceBranch?: string | null;
  sourceConnectionId?: string | null;
  sourcePublicSlug?: string | null;
  sourceDisconnected?: boolean;
  sourceDisconnectedReason?: string | null;
  teamSidebarVisible?: boolean;
  teamSidebarOrder?: number;
  sidebarHiddenByUser?: boolean | null;
  sidebarPositionByUser?: number | null;
  effectiveSidebarVisible?: boolean;
  effectiveSidebarOrder?: number;
  requestedScopes: OAuthScope[];
  browserPermissions: AppBrowserPermission[];
  allowedRoleIds?: string[];
  allowedGroupIds: string[];
  installedScopes: AppInstallScope[];
  pinned: boolean;
  favorited?: boolean;
  favoritePosition?: number | null;
  updatedAt: string;
}

export interface FavoriteAppItemView {
  slug: string;
  title: string;
  iconUrl: string | null;
  launchUrl: string;
  authMode: AppAuthMode;
  capabilities: AppCapability[];
  position: number;
}

export interface AppDetailView extends AppSummaryView {
  screenshots: string[];
  allowedOrigins: string[];
  oauthClientId: string | null;
  contentBody: string | null;
  files: CatalogSkillFileSummary[];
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
  resource?: string;
  allowedProjectIds?: string[] | null;
  approve: boolean;
}

export interface OAuthClientPreviewView {
  clientId: string;
  name: string;
  appSlug: string;
  redirectUris: string[];
  allowedScopes: OAuthScope[];
  isDynamic: boolean;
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
  allowedProjectIds: string[] | null;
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

export type PushProvider = "web_push" | "fcm" | "apns";
export type PushSubscriptionStatus = "active" | "expired" | "revoked";

export interface PushConfigView {
  enabled: boolean;
  vapidPublicKey: string | null;
}

export interface PushSubscriptionView {
  id: string;
  provider: PushProvider;
  endpoint: string;
  deviceLabel: string;
  status: PushSubscriptionStatus;
  failureCount: number;
  lastError: string | null;
  lastSeenAt: string;
  lastPushedAt: string | null;
  createdAt: string;
}

export interface UpsertPushSubscriptionPayload {
  provider?: PushProvider;
  endpoint: string;
  p256dh?: string | null;
  auth?: string | null;
  deviceLabel?: string;
}

export interface PushTestResultView {
  attempted: number;
  delivered: number;
  expired: number;
  failed: number;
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
  roleIds?: string[];
  teamId?: string | null;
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
  roleNames?: string[];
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

// ============================================================================
// 통합 메시징 · 첨부 · 자율 봇 스케줄 타입 (ADR 0008)
// ============================================================================

export type ChatRoomKind = "dm" | "group" | "bot_dm";
export type ChatRoomType = "channel_public" | "channel_private" | "group";
export type RoomNotifyMode = "all" | "mentions" | "mute";
export type AgentApprovalPolicy = "ask_all" | "read_auto" | "trusted_read";
export type AgentThinkingOverride = "꺼짐" | "낮음" | "보통" | "높음";
export type ChatMemberType = "user" | "bot";
export type ChatMemberRole = "owner" | "member";
export type ChatSenderType = "user" | "bot" | "system";
export type ChatMessageKind = "text" | "system" | "context_reset" | "proactive";
export type ChatApprovalStatus = "pending" | "executed" | "rejected" | "failed";
export type BotScheduleKind = "once" | "cron";
export type BotScheduleLastStatus = "ok" | "failed" | "skipped";

export interface ChatMention {
  kind: "user" | "bot" | "entity";
  id: string;
  label: string;
}

export type PresenceStatus = "online" | "away" | "dnd" | "offline";
export type GlobalNotifyLevel = "all" | "mentions" | "off";
export type ComposerSendKey = "enter" | "ctrl_enter";
export type TimelineDensity = "comfortable" | "compact";
export type ClockFormat = "24h" | "12h";

export type MobilePushDelaySeconds = 0 | 15 | 30 | 60;

export interface UserPreferencesView {
  bio: string;
  timezone: string;
  statusPresets: Array<{ id: string; label: string; clearLabel: string }>;
  notificationPrefs: {
    globalLevel: GlobalNotifyLevel;
    dndEnabled: boolean;
    dndStart: string;
    dndEnd: string;
    dndWeekends: boolean;
    pushEnabled: boolean;
    emailDigestEnabled: boolean;
    approvalPriorityEnabled: boolean;
    soundEnabled: boolean;
    keywords: string[];
    mobilePushDelaySeconds?: MobilePushDelaySeconds;
  };
  chatPrefs: {
    sendKey: ComposerSendKey;
    density: TimelineDensity;
    clockFormat: ClockFormat;
    linkPreviews: boolean;
    codeWrap: boolean;
    expandThinking: boolean;
    showToolPayload: boolean;
    showModelMeta: boolean;
    allowedTools: Array<{
      id: string;
      toolName: string;
      scopeLabel: string;
      grantedDate: string;
    }>;
  };
  presenceStatus: PresenceStatus;
  statusMessage: string;
  statusClearLabel: string;
  statusUpdatedAt: string | null;
  updatedAt: string;
}

export type StorageDriver = "local_cas" | "s3" | "r2" | "custom";

export interface WorkspaceStorageView {
  driver: StorageDriver;
  bucket: string;
  region: string;
  endpoint: string;
  accessKeyId: string;
  hasSecretKey: boolean;
  publicCdnUrl: string;
  pathStyle: boolean;
  updatedAt: string;
}

export interface TestStorageResultView {
  ok: boolean;
  message: string;
}

export interface DirectoryUserSummary {
  id: string;
  email: string;
  displayName: string;
  title?: string;
  role: UserRole;
  avatarMember?: string | null;
  avatarStyle?: AvatarArtStyle;
  avatarBgColor?: string | null;
  avatarUrl?: string | null;
  avatarDominantColor?: string | null;
  presenceStatus?: PresenceStatus;
  statusMessage?: string;
  statusClearLabel?: string;
}

export interface DirectoryBotSummary {
  id: string;
  scope: AssistantScope;
  ownerUserId: string;
  name: string;
  description: string;
  avatarShape: string;
  avatarColor: string;
  avatarStyle?: AvatarArtStyle;
  avatarUrl: string | null;
  avatarDominantColor?: string | null;
  handle?: string | null;
  engine?: AgentEngine;
  acpEndpoint?: string;
  thinkingLevel?: AgentThinkingLevel;
  invokeScope?: AgentInvokeScope;
  coreConnections?: AgentCoreConnections;
  disabledEquipmentKeys?: string[];
  isDefault: boolean;
}

export interface RoomMemoryView {
  id: string;
  roomId: string;
  profileId: string | null;
  ownerUserId: string;
  category: AssistantMemoryCategory;
  content: string;
  importance: number;
  createdAt: string;
  updatedAt: string;
}

export interface MessagingDirectoryView {
  users: DirectoryUserSummary[];
  bots: DirectoryBotSummary[];
}

export interface ChatRoomMemberView {
  id: string;
  memberType: ChatMemberType;
  role: ChatMemberRole;
  userId: string | null;
  botId: string | null;
  botHandle?: string | null;
  displayName: string;
  email: string | null;
  botScope: AssistantScope | null;
  avatarShape: string | null;
  avatarColor: string | null;
  avatarStyle?: AvatarArtStyle | null;
  avatarUrl: string | null;
  avatarDominantColor?: string | null;
  presenceStatus?: PresenceStatus | null;
  lastReadSeq: number;
  joinedAt: string;
}

export interface ChatRoomSummaryView {
  id: string;
  publicId?: string;
  kind: ChatRoomKind;
  roomType?: ChatRoomType;
  title: string;
  description: string;
  primaryBotId: string | null;
  defaultBotIds?: string[];
  overrideModel?: string | null;
  overrideThinking?: AgentThinkingOverride | null;
  approvalPolicy?: AgentApprovalPolicy;
  retentionDays?: number;
  avatarLabel: string;
  avatarShape: string | null;
  avatarColor: string | null;
  avatarStyle?: AvatarArtStyle | null;
  avatarUrl: string | null;
  avatarDominantColor?: string | null;
  isDefaultPersonalBot: boolean;
  isDefaultChannel?: boolean;
  memberCount: number;
  botCount: number;
  lastSeq: number;
  contextResetSeq: number;
  lastReadSeq: number;
  unreadCount: number;
  pinned: boolean;
  muted: boolean;
  notifyMode?: RoomNotifyMode;
  hidden?: boolean;
  archived?: boolean;
  lastMessagePreview: string;
  lastMessageAt: string;
  peerUserId: string | null;
  peerPresenceStatus?: PresenceStatus | null;
}

export interface ChatMessageBookmarkView {
  messageId: string;
  roomId: string;
  roomTitle: string;
  senderName: string;
  bodyText: string;
  savedAt: string;
}

export interface AdminMessagingPolicyView {
  defaultChannelIds: string[];
  editWindowHours: number;
  maxAttachmentMb: number;
  linkPreviewEnabled: boolean;
  approvalRoles: string[];
  monthlyBudgetUsd: number;
  currentMonthUsageUsd: number;
  allowModelOverride: boolean;
  updatedAt: string;
}

export interface ChatAttachmentView {
  id: string;
  roomId: string;
  messageId: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  dominantColor?: string | null;
  url: string;
  thumbnailUrl?: string | null;
  displayUrl?: string | null;
  isImage: boolean;
  createdAt: string;
}

export interface ChatReactionSummaryView {
  emoji: string;
  count: number;
  reactedByMe: boolean;
  userIds: string[];
}

export interface ChatReplyPreviewView {
  id: string;
  seq: number;
  senderName: string;
  bodyText: string;
  deleted: boolean;
}

export interface ChatApprovalView {
  id: string;
  roomId: string;
  messageId: string | null;
  botId: string | null;
  requestedByUserId: string;
  decidedByUserId: string | null;
  toolName: string;
  title: string;
  summary: string;
  toolArgs: Record<string, unknown>;
  status: ChatApprovalStatus;
  resultSummary: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface ChatMessageView {
  id: string;
  roomId: string;
  seq: number;
  clientMsgId: string | null;
  senderType: ChatSenderType;
  senderUserId: string | null;
  senderBotId: string | null;
  senderName: string;
  senderAvatarShape: string | null;
  senderAvatarColor: string | null;
  senderAvatarStyle?: AvatarArtStyle | null;
  senderAvatarUrl: string | null;
  senderAvatarDominantColor?: string | null;
  senderPresenceStatus?: PresenceStatus | null;
  messageKind: ChatMessageKind;
  bodyText: string;
  bodyDoc: Record<string, unknown> | null;
  replyTo: ChatReplyPreviewView | null;
  mentions: ChatMention[];
  toolCalls: AssistantToolCallRecord[];
  modelUsed: string | null;
  attachments: ChatAttachmentView[];
  reactions: ChatReactionSummaryView[];
  approvals: ChatApprovalView[];
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
}

export interface ChatMessagesPageView {
  roomId: string;
  items: ChatMessageView[];
  hasMoreBefore: boolean;
  oldestSeq: number | null;
  newestSeq: number | null;
}

export interface SyncLocalRunResultView {
  userMessage: ChatMessageView;
  assistantMessage: ChatMessageView;
  duplicate: boolean;
}

export interface ChatRoomDetailView extends ChatRoomSummaryView {
  members: ChatRoomMemberView[];
  pendingApprovals: ChatApprovalView[];
  scheduleCount: number;
}

export interface BotScheduleView {
  id: string;
  roomId: string;
  botId: string;
  botName: string;
  ownerUserId: string;
  title: string;
  prompt: string;
  scheduleKind: BotScheduleKind;
  cronExpr: string | null;
  runAt: string | null;
  timezone: string;
  enabled: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastStatus: BotScheduleLastStatus | null;
  lastError: string | null;
  notifyOnComplete: boolean;
  createdAt: string;
  updatedAt: string;
}

export type MessagingWsEvent =
  | { type: "connected"; userId: string; serverTime: string }
  | { type: "pong"; serverTime: string }
  | { type: "room.updated"; roomId: string; removedUserId?: string | null; deleted?: boolean }
  | { type: "message.created"; roomId: string; message: ChatMessageView }
  | { type: "message.updated"; roomId: string; message: ChatMessageView }
  | { type: "message.deleted"; roomId: string; messageId: string }
  | {
      type: "reaction.updated";
      roomId: string;
      messageId: string;
      reactions: ChatReactionSummaryView[];
    }
  | { type: "typing"; roomId: string; userId: string; displayName: string; isTyping: boolean }
  | { type: "read.updated"; roomId: string; userId: string; lastReadSeq: number }
  | {
      type: "bot.start";
      roomId: string;
      runId: string;
      botId: string;
      botName: string;
      botAvatarShape?: string | null;
      botAvatarColor?: string | null;
      botAvatarUrl?: string | null;
      triggerType?: "dm" | "mention" | "schedule";
    }
  | { type: "bot.delta"; roomId: string; runId: string; botId: string; text: string }
  | {
      type: "bot.tool";
      roomId: string;
      runId: string;
      botId: string;
      toolCall: AssistantToolCallRecord;
    }
  | { type: "bot.approval"; roomId: string; runId: string; approval: ChatApprovalView }
  | {
      type: "bot.done";
      roomId: string;
      runId: string;
      botId: string;
      message: ChatMessageView;
    }
  | { type: "bot.error"; roomId: string; runId: string; botId: string; error: string }
  | { type: "approval.updated"; roomId: string; approval: ChatApprovalView }
  | { type: "schedule.updated"; roomId: string; schedule: BotScheduleView }
  | { type: "schedule.deleted"; roomId: string; scheduleId: string }
  | { type: "notification.created"; notification: NotificationView }
  | { type: "presence.changed"; userId: string; presenceStatus: PresenceStatus };

// ============================================================================
// Cowork 다중 Git 호스팅 1:N 연동 타입 (ADR 0009)
// ============================================================================

export type GitProvider = "github" | "gitlab" | "gitea";
export type GitAuthMethod = "pat" | "github_app";
export type GitRepoSyncStatus = "idle" | "syncing" | "success" | "failed";
export type GitRepoActivationState = "candidate" | "active" | "disabled";
export type PluginDiagnosticSeverity = "error" | "warning" | "info";

export interface PluginSourceDiagnostic {
  severity: PluginDiagnosticSeverity;
  code: string;
  message: string;
  path?: string | null;
  label?: string | null;
}

export interface DetectedManifestSummary {
  path: string;
  kind: string;
  slug?: string;
  title?: string;
  pluginCount?: number;
}

export interface GitRepoSyncSummary {
  skills: number;
  guides: number;
  apps: number;
  appsPendingInstall: number;
  appsPendingReapproval: number;
  ontology: number;
}

export interface GitConnectionRepoView {
  id: string;
  connectionId: string;
  repoFullName: string;
  cloneUrl: string;
  webUrl: string;
  defaultBranch: string;
  isPrivate: boolean;
  enabled: boolean;
  activationState?: GitRepoActivationState;
  pluginCount?: number;
  detectedManifests?: DetectedManifestSummary[];
  diagnostics?: PluginSourceDiagnostic[];
  lastSyncedCommit: string | null;
  lastSyncedAt: string | null;
  lastSyncStatus: GitRepoSyncStatus;
  lastSyncError: string | null;
  lastSyncSummary: GitRepoSyncSummary;
  createdAt: string;
  updatedAt: string;
}

export interface PublicPluginSourceView {
  id: string;
  slug: string;
  name: string;
  repoUrl: string;
  gitRef: string;
  sourceKind: PublicSourceKind;
  enabled: boolean;
  pollIntervalSeconds: number;
  lastEtag: string | null;
  lastSyncedCommit: string | null;
  lastSyncedAt: string | null;
  lastSyncStatus: "idle" | "syncing" | "success" | "failed";
  lastSyncError: string | null;
  diagnostics: PluginSourceDiagnostic[];
  subscribedEntries: Array<PublicIndexEntrySummary | Record<string, unknown>>;
  createdAt: string;
  updatedAt: string;
}

export interface BuilderSourcesOverviewView {
  connections: GitConnectionView[];
  publicSources: PublicPluginSourceView[];
  canManage?: boolean;
  pollIntervalSeconds?: number;
}

export interface ScanGitConnectionResultView {
  connectionId: string;
  scannedCount: number;
  candidateCount: number;
  repos: GitConnectionRepoView[];
}

export interface SyncPublicSourceResultView {
  slug: string;
  sourceKind: PublicSourceKind;
  commitSha: string;
  pluginCount: number;
  importedCount: number;
  skippedCount: number;
  diagnostics: PluginSourceDiagnostic[];
  warnings: string[];
}

export interface CreatedPublicPluginSourceView {
  source: PublicPluginSourceView;
  syncResult: SyncPublicSourceResultView | null;
}

export interface TeamSidebarDefaultItem {
  slug: string;
  visible: boolean;
  order: number;
}

export interface GitConnectionView {
  id: string;
  name: string;
  provider: GitProvider;
  authMethod: GitAuthMethod;
  baseUrl: string;
  allowPrivateNetwork: boolean;
  tokenHint: string;
  appId: string | null;
  installationId: string | null;
  webhookUrl: string;
  webhookSecretHint: string;
  enabled: boolean;
  pollIntervalSeconds: number;
  verifiedAccount: string | null;
  verifiedAt: string | null;
  lastError: string | null;
  repos: GitConnectionRepoView[];
  createdAt: string;
  updatedAt: string;
}

export interface CreatedGitConnectionView {
  connection: GitConnectionView;
  webhookUrl: string;
  webhookSecret: string;
}

export interface RotatedWebhookSecretView {
  connectionId?: string;
  webhookUrl: string;
  webhookSecret: string;
  webhookSecretHint: string;
}

export interface VerifyGitConnectionResultView {
  ok: boolean;
  account: string | null;
  apiHint: string | null;
  errorCode?:
    | "SSRF_BLOCKED"
    | "REDIRECT_DETECTED"
    | "NON_JSON_RESPONSE"
    | "UNAUTHORIZED"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "NETWORK_ERROR";
  errorMessage?: string;
}

export interface RemoteGitRepositoryItem {
  repoFullName: string;
  cloneUrl: string;
  webUrl: string;
  defaultBranch: string;
  isPrivate: boolean;
  description: string | null;
  updatedAt: string | null;
  alreadyTracked: boolean;
}

export interface BrowseGitReposView {
  items: RemoteGitRepositoryItem[];
  hasMore: boolean;
}

export interface SyncGitRepoResultView {
  repoId: string;
  repoFullName: string;
  commitSha: string;
  summary: GitRepoSyncSummary;
  warnings: string[];
}

// ============================================================================
// 통합 플러그인 카탈로그 & 에이전트 N:M 연결 타입 (ADR-0014)
// ============================================================================

export type PluginCategory = "dev" | "collab" | "general";
export type PluginCapability = "ui" | "mcp" | "a2ui" | "skill";
export type PluginInstallStatus =
  | "not_installed"
  | "installed"
  | "pending_install"
  | "pending_reapproval";
export type PluginPermissionMode = "read_only" | "ask_write" | "auto_allow";
export type PluginTab = "browse" | "installed";
export type PluginSourceFilter = "all" | CatalogSourceOrigin;
export type PluginCategoryFilter = "all" | PluginCategory;
export type PluginCapabilityFilter = "all" | PluginCapability;

export interface PluginListParams {
  tab?: PluginTab;
  q?: string;
  category?: PluginCategoryFilter;
  capability?: PluginCapabilityFilter;
  source?: PluginSourceFilter;
}

export type PluginSkillDeliveryHint = "skill" | "agents_routed";
export type PluginMcpTransport = "http" | "sse";

export interface CachedMcpToolSummary {
  name: string;
  description: string;
  tokenEstimate: number;
}

export interface PluginSkillSummary {
  slug: string;
  title: string;
  description: string;
  runtime: CatalogRuntime;
  requires?: string[];
  deliveryHint: PluginSkillDeliveryHint;
  descriptionTokenEstimate: number;
  bodyTokenEstimate: number;
  fileCount: number;
}

export interface PluginSkillDetail extends PluginSkillSummary {
  pluginSlug: string;
  pluginCanonicalKey: string;
  contentBody: string;
  contentHash: string;
  files: CatalogSkillFileSummary[];
  updatedAt: string;
}

export interface PluginMcpServerSummary {
  serverKey: string;
  title: string;
  transport: PluginMcpTransport;
  mcpUrl: string;
  headers: Record<string, string>;
  cachedToolCount: number;
  cachedToolsTokenEstimate: number;
  cachedTools: CachedMcpToolSummary[];
  toolsSyncedAt: string | null;
}

export interface RefreshPluginMcpToolsView {
  slug: string;
  itemType: CatalogItemType;
  canonicalKey: string;
  mcpServers: PluginMcpServerSummary[];
  totalToolCount: number;
  totalToolsTokenEstimate: number;
  warnings: Array<{ serverKey: string; reason: string }>;
  refreshedAt: string;
}

export interface PluginSummaryView {
  id: string;
  slug: string;
  itemType: CatalogItemType;
  canonicalKey: string;
  title: string;
  description: string;
  category: PluginCategory;
  isFeatured: boolean;
  sourceOrigin: CatalogSourceOrigin;
  version: string;
  iconUrl: string | null;
  homepageUrl: string | null;
  tags: string[];
  capabilities: PluginCapability[];
  contextTokenEstimate: number | null;
  memberCount?: number;
  skills?: PluginSkillSummary[];
  mcpServers?: PluginMcpServerSummary[];
  agentConnectable?: boolean;
  preloadTokenEstimate?: number;
  skillCount?: number;
  mcpToolCount?: number;
  installed: boolean;
  installStatus: PluginInstallStatus;
  hasUi: boolean;
  hasSkill: boolean;
  hasMcp: boolean;
  launchUrl: string | null;
  adminUrl: string | null;
  mcpUrl: string | null;
  authMode: AppAuthMode | null;
  sourceRepoId?: string | null;
  sourcePath?: string | null;
  sourceCommitSha?: string | null;
  sourceLastSyncedAt?: string | null;
  sourceDiagnostics?: PluginSourceDiagnostic[];
  sourceRepoFullName?: string | null;
  sourceWebUrl?: string | null;
  sourceBranch?: string | null;
  sourceConnectionId?: string | null;
  sourcePublicSlug?: string | null;
  sourceDisconnected: boolean;
  sourceDisconnectedReason: string | null;
  teamSidebarVisible?: boolean;
  teamSidebarOrder?: number;
  sidebarHiddenByUser?: boolean | null;
  sidebarPositionByUser?: number | null;
  effectiveSidebarVisible?: boolean;
  effectiveSidebarOrder?: number;
  favorited: boolean;
  updatedAt: string;
}

export interface PluginSidebarPrefItem {
  slug: string;
  hidden?: boolean | null;
  position?: number | null;
}

export interface PluginSyncResultView {
  slug: string;
  sourceKind?: "git_repo" | "public_source";
  commitSha?: string | null;
  syncedAt?: string | null;
  diagnostics?: PluginSourceDiagnostic[];
  summary?: Partial<GitRepoSyncSummary>;
  warnings?: string[];
}

export interface PluginConnectionSummary {
  connected: boolean;
  label: string;
  detail: string | null;
}

export interface PluginConnectedAgentSummary {
  agentId: string;
  name: string;
  handle: string | null;
  description: string;
  avatarShape: string;
  avatarColor: string;
  avatarStyle: "3d" | "2d" | "pixel";
  avatarUrl: string | null;
  avatarDominantColor: string | null;
  enabled: boolean;
  permissionMode: PluginPermissionMode;
  updatedAt: string | null;
}

export interface PluginCreatorSummary {
  userId: string;
  displayName: string;
  email: string;
  handle: string | null;
  role: UserRole;
  title: string;
  avatarMember: string | null;
  avatarStyle: "3d" | "2d" | "pixel";
  avatarBgColor: string | null;
  avatarUrl: string | null;
  avatarDominantColor: string | null;
  presenceStatus: PresenceStatus | null;
  statusMessage: string | null;
}

export interface PluginAccountSummary {
  authMode: AppAuthMode | null;
  oauthClientId: string | null;
  requestedScopes: OAuthScope[];
  connected: boolean;
  label: string;
  detail: string | null;
}

export interface PluginSkillFilesView {
  slug: string;
  itemType: CatalogItemType;
  contentBody: string | null;
  files: CatalogSkillFileSummary[];
}

export interface UpdatePluginPayload {
  itemType?: CatalogItemType;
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
  allowedOrigins?: string[];
  mcpUrl?: string | null;
  authMode?: AppAuthMode;
  redirectUris?: string[];
  requestedScopes?: OAuthScope[];
  browserPermissions?: AppBrowserPermission[];
  allowedRoleIds?: string[];
  capabilities?: AppCapability[];
  contentBody?: string | null;
  files?: IncomingSkillFileInput[];
}

export interface UpsertPluginSkillFilePayload {
  itemType?: CatalogItemType;
  relPath: string;
  content?: string;
  contentBase64?: string;
  mimeType?: string;
  isBinary?: boolean;
  executable?: boolean;
}

export interface PluginDetailView extends PluginSummaryView {
  visibility: CatalogVisibility;
  runtime: CatalogRuntime;
  status: OntologyStatus;
  screenshots: string[];
  contentBody: string | null;
  sourcePath: string | null;
  allowedOrigins: string[];
  oauthClientId: string | null;
  requestedScopes: OAuthScope[];
  browserPermissions: AppBrowserPermission[];
  allowedRoleIds: string[];
  hasAccount: boolean;
  hasPermissions: boolean;
  connectedAgents: PluginConnectedAgentSummary[];
  creator: PluginCreatorSummary | null;
  accountSummary: PluginAccountSummary;
  pendingManifest: PendingAppManifestUpdate | null;
  refs: Array<{ targetEntityKey: string; refField: string }>;
  files: CatalogSkillFileSummary[];
  bundleMembers: CatalogItemSummary[];
  connectionSummary: PluginConnectionSummary;
  createdAt: string;
}

export interface PluginListView {
  featured: PluginSummaryView | null;
  items: PluginSummaryView[];
  pendingApprovalCount: number;
  counts: {
    all: number;
    installed: number;
  };
}

export interface InstallPluginResultView {
  plugin: PluginDetailView;
  oauthCredentials: {
    clientId: string;
    clientSecret: string;
  } | null;
}

export type UpdatePluginResultView = InstallPluginResultView;

export interface PluginIneligibleSkill {
  slug: string;
  title: string;
  requires: string[];
  missing: string[];
}

export interface PluginAgentBindingView {
  agentId: string;
  name: string;
  handle: string | null;
  description: string;
  avatarShape: string;
  avatarColor: string;
  avatarStyle: "3d" | "2d" | "pixel";
  avatarUrl: string | null;
  avatarDominantColor: string | null;
  enabled: boolean;
  permissionMode: PluginPermissionMode;
  agentCapabilities?: string[];
  eligibleSkillCount?: number;
  totalSkillCount?: number;
  ineligibleSkills?: PluginIneligibleSkill[];
  updatedAt: string | null;
}

export interface PluginAgentBindingsView {
  pluginSlug: string;
  canonicalKey: string;
  itemType: CatalogItemType;
  canManage: boolean;
  agentConnectable?: boolean;
  hasSkill?: boolean;
  hasMcp?: boolean;
  agents: PluginAgentBindingView[];
}

// ============================================================================
// 에이전틱 빌더 연결 테스트 · 디버거 타입
// ============================================================================

export interface BuilderPluginToolView {
  name: string;
  rawName: string;
  description: string;
  isWrite: boolean;
  inputJsonSchema: Record<string, unknown>;
  sampleArgs: Record<string, unknown>;
}

export interface BuilderPluginToolsView {
  pluginSlug: string;
  canonicalKey: string;
  itemType: CatalogItemType | "core";
  title: string;
  transport: "core" | "http" | "sse" | "none";
  endpointUrl: string | null;
  connected: boolean;
  canExecuteWrite: boolean;
  warnings: string[];
  tools: BuilderPluginToolView[];
}

export interface BuilderToolTestResultView {
  ok: boolean;
  statusCode: number;
  statusText: string;
  latencyMs: number;
  pluginSlug: string;
  toolName: string;
  isWrite: boolean;
  output: unknown;
  error: string | null;
  executedAt: string;
}

// ============================================================================
// 통합 캘린더 타입 (ADR-0015)
// ============================================================================

export type CalendarScopeType = "workspace" | "team" | "personal" | "external" | "holiday";
export type CalendarColorToken = "primary" | "info" | "warning" | "success" | "danger" | "neutral";
export type CalendarAttendeeStatus = "accepted" | "declined" | "tentative" | "needs_action";
export type CalendarEventVisibility = "default" | "public" | "private";

export interface CalendarView {
  id: string;
  layerKey: string;
  scopeType: CalendarScopeType;
  name: string;
  description: string;
  colorToken: CalendarColorToken;
  ownerUserId: string | null;
  teamId: string | null;
  sourceAppSlug: string | null;
  isDefault: boolean;
  isReadOnly: boolean;
  visible: boolean;
  canWrite: boolean;
  createdAt: string;
}

export interface CalendarEventAttendeeView {
  userId: string;
  displayName: string;
  email: string;
  status: CalendarAttendeeStatus;
}

export interface CalendarEventOccurrenceView {
  occurrenceId: string;
  eventId: string;
  calendarId: string;
  calendarName: string;
  scopeType: CalendarScopeType;
  colorToken: CalendarColorToken;
  title: string;
  description: string;
  location: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timezone: string;
  rrule: string | null;
  isRecurring: boolean;
  visibility: CalendarEventVisibility;
  sourceAppSlug: string | null;
  externalId: string | null;
  deepLinkPath: string | null;
  isReadOnly: boolean;
  canEdit: boolean;
  createdBy: string | null;
  attendees: CalendarEventAttendeeView[];
  targetUserIds: string[];
  overlayUserId: string | null;
  overlayUserName: string | null;
}

export interface CalendarIcsImportResultView {
  importedCount: number;
  skippedCount: number;
  errors: string[];
}
