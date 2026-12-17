import type { CatalogItemDetail, CatalogVisibility } from "../catalog.facade";
import type { SyncStatus } from "../domain/feed-source/feed-source";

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
  lastSyncStatus: SyncStatus;
  lastSyncError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertCatalogItemView {
  item: CatalogItemDetail;
  warnings: string[];
}

export interface SyncFeedResultView {
  sourceSlug: string;
  commitSha: string;
  importedCount: number;
  skippedCount: number;
  warnings: string[];
}

export interface WellKnownSkillsIndexView {
  schemaVersion: string;
  skills: Array<{
    name: string;
    description: string;
    version: string;
    url: string;
  }>;
}
