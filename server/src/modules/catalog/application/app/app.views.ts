import type { OAuthScope } from "../../../identity";
import type {
  CatalogSkillFileSummary,
  CatalogSourceOrigin,
  CatalogVisibility,
} from "../../catalog.facade";
import type { AppInstallScope } from "../../domain/app/app-installation";
import type {
  AppApprovalStatus,
  AppAuthMode,
  AppBrowserPermission,
  AppCapability,
  PendingAppManifestUpdate,
} from "../../domain/app/app-manifest";
import type { PluginDiagnostic } from "../../domain/git-connection/plugin-diagnostic";

export interface AppSummaryView {
  id: string;
  slug: string;
  canonicalKey: string;
  title: string;
  description: string;
  visibility: CatalogVisibility;
  sourceOrigin: CatalogSourceOrigin;
  version: string;
  iconUrl: string | null;
  homepageUrl: string | null;
  tags: string[];
  launchUrl: string;
  adminUrl: string | null;
  mcpUrl: string | null;
  authMode: AppAuthMode;
  capabilities: AppCapability[];
  approvalStatus: AppApprovalStatus;
  pendingManifest: PendingAppManifestUpdate | null;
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
  requestedScopes: OAuthScope[];
  browserPermissions: AppBrowserPermission[];
  allowedRoleIds: string[];
  /** @deprecated allowedRoleIds 별칭입니다. */
  allowedGroupIds: string[];
  installedScopes: AppInstallScope[];
  pinned: boolean;
  favorited: boolean;
  favoritePosition: number | null;
  updatedAt: string;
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

export interface FavoriteAppItemView {
  slug: string;
  title: string;
  iconUrl: string | null;
  launchUrl: string;
  authMode: AppAuthMode;
  capabilities: AppCapability[];
  position: number;
}
