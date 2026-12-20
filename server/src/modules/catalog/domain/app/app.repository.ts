import type { CatalogItem } from "../item/catalog-item";
import type { AppInstallScope, AppInstallation } from "./app-installation";
import type { AppManifest } from "./app-manifest";

export interface AppCatalogRecord {
  item: CatalogItem;
  manifest: AppManifest;
}

export interface AppRepository {
  findAppBySlug(slug: string): Promise<AppCatalogRecord | null>;
  listAllApps(): Promise<AppCatalogRecord[]>;
  saveManifest(manifest: AppManifest): Promise<void>;
  listInstallationsForUser(userId: string): Promise<AppInstallation[]>;
  listOrgInstallations(): Promise<AppInstallation[]>;
  findInstallation(params: {
    catalogItemId: string;
    scope: AppInstallScope;
    userId: string | null;
  }): Promise<AppInstallation | null>;
  saveInstallation(installation: AppInstallation): Promise<void>;
  deleteInstallation(params: {
    catalogItemId: string;
    scope: AppInstallScope;
    userId: string | null;
  }): Promise<boolean>;
}

export const APP_REPOSITORY_TOKEN = Symbol("APP_REPOSITORY");
