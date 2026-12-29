import type { CursorSlice } from "../../../shared/persistence/cursor";
import type { ExternalImpactAsset } from "../../ontology";
import type {
  CatalogItemDetail,
  CatalogItemSummary,
  CatalogItemType,
  CatalogSearchParams,
  CatalogSkillFileDetail,
} from "../catalog.facade";
import type { FeedSourceView } from "./catalog.views";

export interface RawSkillFileResult {
  relPath: string;
  mimeType: string;
  sizeBytes: number;
  isBinary: boolean;
  contentHash: string;
  buffer: Buffer;
}

export interface CatalogQuery {
  search(
    params: CatalogSearchParams,
    options?: { publicOnly?: boolean },
  ): Promise<CursorSlice<CatalogItemSummary>>;
  findDetailByCanonicalKey(
    canonicalKey: string,
    options?: { publicOnly?: boolean },
  ): Promise<CatalogItemDetail | null>;
  findSkillFile(
    slug: string,
    relPath: string,
    options?: { publicOnly?: boolean; itemType?: CatalogItemType },
  ): Promise<CatalogSkillFileDetail | null>;
  findSkillFileRaw(
    slug: string,
    relPath: string,
    options?: { publicOnly?: boolean; itemType?: CatalogItemType },
  ): Promise<RawSkillFileResult | null>;
  listItemIdsWithSkillFiles(): Promise<string[]>;
  listActiveBundleMemberships(): Promise<Array<{ bundleItemId: string; memberItemId: string }>>;
  listApprovedMcps(options?: { publicOnly?: boolean }): Promise<CatalogItemDetail[]>;
  listBundles(options?: { publicOnly?: boolean }): Promise<CatalogItemSummary[]>;
  listSkillDescriptions(): Promise<Array<{ slug: string; description: string }>>;
  listPublicVerifiedSkills(): Promise<CatalogItemSummary[]>;
  listFeedSources(): Promise<FeedSourceView[]>;
  findFeedSourceBySlug(slug: string): Promise<FeedSourceView | null>;
  findImpactedAssetsByLayer1Keys(
    layer1Keys: ReadonlyArray<string>,
  ): Promise<ExternalImpactAsset[]>;
}

export const CATALOG_QUERY_TOKEN = Symbol("CATALOG_QUERY");
