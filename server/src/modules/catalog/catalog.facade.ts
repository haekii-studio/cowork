import type { CursorSlice } from "../../shared/persistence/cursor";
import type { AuthPrincipal } from "../identity";
import type { OntologyStatus } from "../ontology";

export type CatalogItemType = "skill" | "mcp" | "bundle";
export type CatalogVisibility = "public" | "org_private";
export type CatalogOrigin = "local" | "synced";
export type CatalogAudience = "dev" | "ops" | "docs" | "all";
export type SkillAutonomy = "advisory" | "draft" | "execute";
export type SkillTier = "core" | "domain" | "product";

export interface CatalogItemSummary {
  id: string;
  itemType: CatalogItemType;
  slug: string;
  canonicalKey: string;
  title: string;
  description: string;
  visibility: CatalogVisibility;
  origin: CatalogOrigin;
  audience: CatalogAudience;
  autonomy: SkillAutonomy | null;
  tier: SkillTier | null;
  status: OntologyStatus;
  version: string;
  iconUrl: string | null;
  homepageUrl: string | null;
  tags: string[];
  updatedAt: string;
}

export interface CatalogSkillFileSummary {
  relPath: string;
  lineCount: number;
  updatedAt: string;
}

export interface CatalogSkillFileDetail extends CatalogSkillFileSummary {
  content: string;
  contentHash: string;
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
  status?: OntologyStatus;
  tags?: string[];
  cursor?: string;
  size?: number;
}

export interface CatalogFacade {
  searchCatalog(
    params: CatalogSearchParams,
    principal: AuthPrincipal,
  ): Promise<CursorSlice<CatalogItemSummary>>;
  getSkillDetail(slug: string, principal: AuthPrincipal): Promise<CatalogItemDetail | null>;
  getSkillFile(
    slug: string,
    relPath: string,
    principal: AuthPrincipal,
  ): Promise<CatalogSkillFileDetail | null>;
  getMcpByKey(canonicalKey: string, principal: AuthPrincipal): Promise<CatalogItemDetail | null>;
  listApprovedMcps(principal: AuthPrincipal): Promise<CatalogItemDetail[]>;
  listBundles(principal: AuthPrincipal): Promise<CatalogItemSummary[]>;
}

export const CATALOG_FACADE_TOKEN = Symbol("CATALOG_FACADE");
