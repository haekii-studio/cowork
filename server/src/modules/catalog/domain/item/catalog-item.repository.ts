import type { CatalogItem } from "./catalog-item";

export interface SkillFileInput {
  relPath: string;
  content: string;
  contentHash: string;
  blobSha256: string | null;
  mimeType: string;
  sizeBytes: number;
  isBinary: boolean;
  executable: boolean;
  lineCount: number;
}

export interface EntityRefInput {
  targetEntityKey: string;
  refField: string;
}

export interface CatalogItemRepository {
  findByCanonicalKey(canonicalKey: string): Promise<CatalogItem | null>;
  findById(id: string): Promise<CatalogItem | null>;
  findIdMapByCanonicalKeys(keys: ReadonlyArray<string>): Promise<Map<string, string>>;
  listAllActive(): Promise<CatalogItem[]>;
  listActiveBySlug(slug: string): Promise<CatalogItem[]>;
  listBySourceRepoId(sourceRepoId: string): Promise<CatalogItem[]>;
  save(item: CatalogItem): Promise<void>;
  replaceSkillFiles(
    catalogItemId: string,
    files: ReadonlyArray<SkillFileInput>,
    now: Date,
  ): Promise<void>;
  upsertSkillFile(catalogItemId: string, file: SkillFileInput, now: Date): Promise<void>;
  deleteSkillFile(catalogItemId: string, relPath: string): Promise<boolean>;
  replaceEntityRefs(
    catalogItemId: string,
    refs: ReadonlyArray<EntityRefInput>,
    now: Date,
  ): Promise<void>;
  replaceBundleMembers(
    bundleItemId: string,
    memberItemIds: ReadonlyArray<string>,
  ): Promise<void>;
}

export const CATALOG_ITEM_REPOSITORY_TOKEN = Symbol("CATALOG_ITEM_REPOSITORY");
