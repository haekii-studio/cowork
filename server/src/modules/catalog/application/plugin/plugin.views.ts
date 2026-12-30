import type { OAuthScope } from "../../../identity";
import type { OntologyStatus } from "../../../ontology";
import type {
  CatalogItemSummary,
  CatalogItemType,
  CatalogRuntime,
  CatalogSkillFileSummary,
  CatalogSourceOrigin,
  CatalogVisibility,
  PluginCapability,
  PluginCategory,
  PluginConnectedAgentSummary,
  PluginCreatorSummary,
  PluginInstallStatus,
  PluginMcpServerSummary,
  PluginSkillSummary,
} from "../../catalog.facade";
import type {
  AppAuthMode,
  AppBrowserPermission,
  PendingAppManifestUpdate,
} from "../../domain/app/app-manifest";
import type { PluginDiagnostic } from "../../domain/git-connection/plugin-diagnostic";

export interface PluginConnectionSummaryView {
  connected: boolean;
  label: string;
  detail: string | null;
}

export interface PluginAccountSummaryView {
  authMode: AppAuthMode | null;
  oauthClientId: string | null;
  requestedScopes: OAuthScope[];
  connected: boolean;
  label: string;
  detail: string | null;
}

export interface PluginBundleMemberView extends CatalogItemSummary {
  hasSkillFiles: boolean;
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
  memberCount: number;
  skills: PluginSkillSummary[];
  mcpServers: PluginMcpServerSummary[];
  agentConnectable: boolean;
  preloadTokenEstimate: number;
  skillCount: number;
  mcpToolCount: number;
  installed: boolean;
  installStatus: PluginInstallStatus;
  hasUi: boolean;
  hasSkill: boolean;
  hasMcp: boolean;
  launchUrl: string | null;
  adminUrl: string | null;
  mcpUrl: string | null;
  authMode: AppAuthMode | null;
  sourceRepoId: string | null;
  sourcePath: string | null;
  sourceDisconnected: boolean;
  sourceDisconnectedReason: string | null;
  sourceCommitSha: string | null;
  sourceLastSyncedAt: string | null;
  sourceDiagnostics: PluginDiagnostic[];
  sourceRepoFullName: string | null;
  sourceWebUrl: string | null;
  sourceBranch: string | null;
  sourceConnectionId: string | null;
  sourcePublicSlug: string | null;
  teamSidebarVisible: boolean;
  teamSidebarOrder: number;
  sidebarHiddenByUser: boolean | null;
  sidebarPositionByUser: number | null;
  effectiveSidebarVisible: boolean;
  effectiveSidebarOrder: number;
  favorited: boolean;
  updatedAt: string;
}

export interface PluginSidebarDefaultView {
  slug: string;
  teamSidebarVisible: boolean;
  teamSidebarOrder: number;
}

export interface PluginSidebarMutationResultView {
  updatedCount: number;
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

export interface PluginDetailView extends PluginSummaryView {
  visibility: CatalogVisibility;
  runtime: CatalogRuntime;
  status: OntologyStatus;
  screenshots: string[];
  contentBody: string | null;
  allowedOrigins: string[];
  oauthClientId: string | null;
  requestedScopes: OAuthScope[];
  browserPermissions: AppBrowserPermission[];
  allowedRoleIds: string[];
  pendingManifest: PendingAppManifestUpdate | null;
  hasAccount: boolean;
  hasPermissions: boolean;
  refs: Array<{ targetEntityKey: string; refField: string }>;
  files: CatalogSkillFileSummary[];
  bundleMembers: PluginBundleMemberView[];
  connectedAgents: PluginConnectedAgentSummary[];
  creator: PluginCreatorSummary | null;
  accountSummary: PluginAccountSummaryView;
  connectionSummary: PluginConnectionSummaryView;
  createdAt: string;
}

export interface InstalledPluginResultView {
  plugin: PluginDetailView;
  oauthCredentials: {
    clientId: string;
    clientSecret: string;
  } | null;
}

export interface PluginSkillFilesView {
  slug: string;
  itemType: CatalogItemType;
  contentBody: string | null;
  files: CatalogSkillFileSummary[];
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
