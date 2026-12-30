import type { CatalogItem } from "../item/catalog-item";
import type { AppInstallScope, AppInstallation } from "./app-installation";
import type { AppManifest } from "./app-manifest";

export interface AppCatalogRecord {
  item: CatalogItem;
  manifest: AppManifest;
}

export interface UserAppFavoriteRecord {
  catalogItemId: string;
  position: number;
}

export interface UserPluginSidebarPrefRecord {
  userId: string;
  catalogItemId: string;
  hidden: boolean | null;
  position: number | null;
  updatedAt: Date;
}

export interface AppRepository {
  findAppBySlug(slug: string): Promise<AppCatalogRecord | null>;
  listAllApps(): Promise<AppCatalogRecord[]>;
  listAppsBySourceRepoId(sourceRepoId: string): Promise<AppCatalogRecord[]>;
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
  listFavoritesForUser(userId: string): Promise<UserAppFavoriteRecord[]>;
  addFavorite(userId: string, catalogItemId: string, now: Date): Promise<void>;
  removeFavorite(userId: string, catalogItemId: string): Promise<boolean>;
  reorderFavorites(userId: string, catalogItemIds: ReadonlyArray<string>): Promise<void>;
  listSidebarPrefsForUser(userId: string): Promise<UserPluginSidebarPrefRecord[]>;
  upsertSidebarPrefs(
    userId: string,
    prefs: ReadonlyArray<{
      catalogItemId: string;
      hidden?: boolean | null;
      position?: number | null;
    }>,
    now: Date,
  ): Promise<void>;
  deleteSidebarPref(userId: string, catalogItemId: string): Promise<boolean>;
  deleteAllSidebarPrefs(userId: string): Promise<void>;
}

export const APP_REPOSITORY_TOKEN = Symbol("APP_REPOSITORY");
