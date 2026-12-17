import { Inject, Injectable } from "@nestjs/common";
import type { CursorSlice } from "../../../shared/persistence/cursor";
import type { AuthPrincipal } from "../../identity";
import type {
  CatalogFacade,
  CatalogItemDetail,
  CatalogItemSummary,
  CatalogSearchParams,
  CatalogSkillFileDetail,
} from "../catalog.facade";
import { CatalogItem } from "../domain/item/catalog-item";
import { CatalogItemService } from "./item/catalog-item.service";

@Injectable()
export class CatalogFacadeImpl implements CatalogFacade {
  constructor(@Inject(CatalogItemService) private readonly itemService: CatalogItemService) {}

  searchCatalog(
    params: CatalogSearchParams,
    _principal: AuthPrincipal,
  ): Promise<CursorSlice<CatalogItemSummary>> {
    return this.itemService.search(params);
  }

  getSkillDetail(slug: string, _principal: AuthPrincipal): Promise<CatalogItemDetail | null> {
    const key = slug.startsWith("skill.") ? slug : CatalogItem.buildCanonicalKey("skill", slug);
    return this.itemService.findDetailByCanonicalKey(key);
  }

  getSkillFile(
    slug: string,
    relPath: string,
    _principal: AuthPrincipal,
  ): Promise<CatalogSkillFileDetail | null> {
    return this.itemService.findSkillFileOrNull(slug, relPath);
  }

  getMcpByKey(canonicalKey: string, _principal: AuthPrincipal): Promise<CatalogItemDetail | null> {
    const key = canonicalKey.startsWith("mcp.")
      ? canonicalKey
      : CatalogItem.buildCanonicalKey("mcp", canonicalKey);
    return this.itemService.findDetailByCanonicalKey(key);
  }

  listApprovedMcps(_principal: AuthPrincipal): Promise<CatalogItemDetail[]> {
    return this.itemService.listApprovedMcps();
  }

  listBundles(_principal: AuthPrincipal): Promise<CatalogItemSummary[]> {
    return this.itemService.listBundles();
  }
}
