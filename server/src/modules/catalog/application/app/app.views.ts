import type { OAuthScope } from "../../../identity";
import type { CatalogVisibility } from "../../catalog.facade";
import type { AppInstallScope } from "../../domain/app/app-installation";
import type { AppAuthMode } from "../../domain/app/app-manifest";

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
