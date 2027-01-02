import type { CursorSlice } from "../../shared/persistence/cursor";
import type { AuthPrincipal } from "../identity";
import type { OntologyStatus } from "../ontology";

export type CatalogItemType = "guide" | "skill" | "mcp" | "bundle" | "app";
export type PluginCategory = "dev" | "collab" | "general";
export type PluginCapability = "ui" | "mcp" | "a2ui" | "skill";
export type PluginInstallStatus =
  | "not_installed"
  | "installed"
  | "pending_install"
  | "pending_reapproval";
export type CatalogVisibility = "public" | "org_private";
export type CatalogOrigin = "local" | "synced";
export type CatalogSourceOrigin = "official" | "org" | "external";
export type CatalogAudience = "dev" | "ops" | "docs" | "all";
export type CatalogRuntime = "workspace" | "assistant" | "universal";
export type SkillAutonomy = "advisory" | "draft" | "execute";
export type SkillTier = "core" | "domain" | "product";
export type ContextBindingMode = "tracked" | "frozen";
export type ContextDriftStatus = "up_to_date" | "outdated" | "drifted" | "frozen";
export type CatalogProposalStatus = "pending" | "approved" | "rejected";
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
  requires: string[];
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

export interface PluginMcpToolsCacheSnapshot {
  toolCount: number;
  toolsTokenEstimate: number;
  tools: CachedMcpToolSummary[];
  syncedAt: Date;
}

export interface CatalogItemSummary {
  id: string;
  itemType: CatalogItemType;
  slug: string;
  canonicalKey: string;
  title: string;
  description: string;
  visibility: CatalogVisibility;
  origin: CatalogOrigin;
  sourceOrigin: CatalogSourceOrigin;
  sourceRepoId: string | null;
  sourcePath: string | null;
  audience: CatalogAudience;
  runtime: CatalogRuntime;
  autonomy: SkillAutonomy | null;
  tier: SkillTier | null;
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

export interface CatalogSkillFileDetail extends CatalogSkillFileSummary {
  content: string | null;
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

export interface CatalogSearchParams {
  q?: string;
  itemType?: CatalogItemType;
  visibility?: CatalogVisibility;
  audience?: CatalogAudience;
  runtime?: CatalogRuntime;
  compatibleWith?: "workspace" | "assistant";
  status?: OntologyStatus;
  tags?: string[];
  projectId?: string;
  allowedProjectIds?: ReadonlyArray<string> | null;
  cursor?: string;
  size?: number;
}

export interface ContextRecommendationItem {
  canonicalKey: string;
  itemType: CatalogItemType;
  runtime: CatalogRuntime;
  slug: string;
  title: string;
  description: string;
  version: string;
  targetPath: string;
  tags: string[];
  reason: string;
  score: number;
}

export interface ContextSymlinkGuide {
  canonicalSourceDir: string;
  agentSkillDirs: string[];
  gitignoreEntries: string[];
  instructions: string[];
}

export interface PulledContextItem {
  canonicalKey: string;
  itemType: "guide" | "skill";
  deliveryHint?: PluginSkillDeliveryHint;
  slug: string;
  title: string;
  description: string;
  version: string;
  targetPath: string;
  baseHash: string;
  files: Array<{
    path: string;
    content?: string;
    contentBase64?: string;
    downloadUrl?: string;
    sha256: string;
    mimeType: string;
    sizeBytes: number;
    isBinary: boolean;
    executable: boolean;
  }>;
}

export interface PullContextResult {
  projectSlug: string;
  items: PulledContextItem[];
  agentsManagedBlock: string;
  lockFilePath: ".agents/context.lock.json";
  lockEntries: Record<
    string,
    {
      delivery: "guide" | "skill";
      deliveryHint?: PluginSkillDeliveryHint;
      targetPath: string;
      version: string;
      baseHash: string;
      mode: ContextBindingMode;
      syncedAt: string;
    }
  >;
  migrationWarnings?: string[];
  symlinkGuide?: ContextSymlinkGuide;
}

export interface DriftCheckItemResult {
  canonicalKey: string;
  itemType: CatalogItemType;
  title: string;
  targetPath: string;
  status: ContextDriftStatus;
  mode: ContextBindingMode;
  frozenReason: string | null;
  lockedVersion: string;
  latestVersion: string;
  baseHash: string;
  observedHash: string | null;
  latestHash: string | null;
  changelog: string | null;
  suggestedActions: string[];
  migrationWarning?: string | null;
  migratedTargetPath?: string | null;
}

export interface FreezeContextResult {
  canonicalKey: string;
  mode: ContextBindingMode;
  frozenReason: string | null;
  driftStatus: ContextDriftStatus;
}

export interface CreatedProposalResult {
  id: string;
  canonicalKey: string;
  baseVersion: string;
  summary: string;
  status: CatalogProposalStatus;
  createdAt: string;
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
  permissionMode: "read_only" | "ask_write" | "auto_allow";
  updatedAt: string | null;
}

export interface PluginCreatorSummary {
  userId: string;
  displayName: string;
  email: string;
  handle: string | null;
  role: "owner" | "admin" | "member";
  title: string;
  avatarMember: string | null;
  avatarStyle: "3d" | "2d" | "pixel";
  avatarBgColor: string | null;
  avatarUrl: string | null;
  avatarDominantColor: string | null;
  presenceStatus: "online" | "away" | "dnd" | "offline" | null;
  statusMessage: string | null;
}

export interface ResolvedPluginInfo {
  id: string;
  slug: string;
  itemType: CatalogItemType;
  canonicalKey: string;
  title: string;
  description?: string;
  launchUrl?: string | null;
  homepageUrl?: string | null;
  mcpUrl: string | null;
  mcpTransport?: "http" | "sse" | null;
  mcpHeaders?: Record<string, string>;
  capabilities?: PluginCapability[];
  hasSkill?: boolean;
  contentBody?: string | null;
  skillFileCount?: number;
  skills?: PluginSkillSummary[];
  mcpServers?: PluginMcpServerSummary[];
  agentConnectable?: boolean;
  installed: boolean;
}

export interface CatalogFacade {
  resolvePluginBySlug(
    slug: string,
    itemType?: CatalogItemType,
  ): Promise<ResolvedPluginInfo | null>;
  searchCatalog(
    params: CatalogSearchParams,
    principal: AuthPrincipal,
  ): Promise<CursorSlice<CatalogItemSummary>>;
  getSkillDetail(slug: string, principal: AuthPrincipal): Promise<CatalogItemDetail | null>;
  getSkillFile(
    slug: string,
    relPath: string,
    principal: AuthPrincipal,
    itemType?: CatalogItemType,
  ): Promise<CatalogSkillFileDetail | null>;
  getPluginSkillDetail(
    pluginSlug: string,
    skillSlug: string,
    principal: AuthPrincipal,
  ): Promise<PluginSkillDetail | null>;
  getPluginSkillFile(
    pluginSlug: string,
    skillSlug: string,
    relPath: string,
    principal: AuthPrincipal,
  ): Promise<CatalogSkillFileDetail | null>;
  updatePluginMcpToolsCache(
    pluginItemId: string,
    serverKey: string,
    snapshot: PluginMcpToolsCacheSnapshot,
  ): Promise<PluginMcpServerSummary | null>;
  getMcpByKey(canonicalKey: string, principal: AuthPrincipal): Promise<CatalogItemDetail | null>;
  listApprovedMcps(principal: AuthPrincipal): Promise<CatalogItemDetail[]>;
  listBundles(principal: AuthPrincipal): Promise<CatalogItemSummary[]>;
  recommendContext(
    signals: {
      stacks?: string[];
      files?: string[];
      keywords?: string[];
      existingKeys?: string[];
    },
    principal: AuthPrincipal,
  ): Promise<{ recommendations: ContextRecommendationItem[] }>;
  pullContext(
    params: {
      projectId: string;
      projectSlug: string;
      canonicalKeys: string[];
    },
    principal: AuthPrincipal,
  ): Promise<PullContextResult>;
  checkDrift(
    params: {
      projectId: string;
      items: Array<{
        canonicalKey: string;
        version: string;
        baseHash: string;
        observedHash?: string | null;
        mode?: ContextBindingMode;
        targetPath?: string;
      }>;
    },
    principal: AuthPrincipal,
  ): Promise<{
    checkedAt: string;
    summary: Record<ContextDriftStatus, number>;
    items: DriftCheckItemResult[];
  }>;
  freezeContext(
    params: {
      projectId: string;
      canonicalKey: string;
      reason?: string;
      unfreeze?: boolean;
    },
    principal: AuthPrincipal,
  ): Promise<FreezeContextResult>;
  proposeUpstream(
    params: {
      projectId: string;
      canonicalKey: string;
      baseVersion: string;
      contentBody?: string | null;
      files?: Array<{
        relPath: string;
        content?: string;
        contentBase64?: string;
        mimeType?: string;
        isBinary?: boolean;
        executable?: boolean;
      }>;
      summary: string;
    },
    principal: AuthPrincipal,
  ): Promise<CreatedProposalResult>;
}

export const CATALOG_FACADE_TOKEN = Symbol("CATALOG_FACADE");
export const PLUGIN_AGENT_REGISTRY_TOKEN = Symbol("PLUGIN_AGENT_REGISTRY");
