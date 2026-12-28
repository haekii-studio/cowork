import { Inject, Injectable } from "@nestjs/common";
import type { CursorSlice } from "../../../shared/persistence/cursor";
import type { AuthPrincipal } from "../../identity";
import type {
  CatalogFacade,
  CatalogItemDetail,
  CatalogItemSummary,
  CatalogItemType,
  CatalogSearchParams,
  CatalogSkillFileDetail,
  ContextBindingMode,
  ContextDriftStatus,
  ContextRecommendationItem,
  CreatedProposalResult,
  DriftCheckItemResult,
  FreezeContextResult,
  PullContextResult,
  ResolvedPluginInfo,
} from "../catalog.facade";
import { CatalogItem } from "../domain/item/catalog-item";
import { ContextDeliveryService } from "./delivery/context-delivery.service";
import { CatalogItemService } from "./item/catalog-item.service";
import { PluginService } from "./plugin/plugin.service";

@Injectable()
export class CatalogFacadeImpl implements CatalogFacade {
  constructor(
    @Inject(CatalogItemService) private readonly itemService: CatalogItemService,
    @Inject(ContextDeliveryService) private readonly deliveryService: ContextDeliveryService,
    @Inject(PluginService) private readonly pluginService: PluginService,
  ) {}

  resolvePluginBySlug(
    slug: string,
    itemType?: CatalogItemType,
  ): Promise<ResolvedPluginInfo | null> {
    return this.pluginService.resolvePluginBySlug(slug, itemType);
  }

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

  recommendContext(
    signals: {
      stacks?: string[];
      files?: string[];
      keywords?: string[];
      existingKeys?: string[];
    },
    _principal: AuthPrincipal,
  ): Promise<{ recommendations: ContextRecommendationItem[] }> {
    return this.deliveryService.recommendContext(signals);
  }

  pullContext(
    params: {
      projectId: string;
      projectSlug: string;
      canonicalKeys: string[];
    },
    principal: AuthPrincipal,
  ): Promise<PullContextResult> {
    return this.deliveryService.pullContext({
      ...params,
      principal,
    });
  }

  checkDrift(
    params: {
      projectId: string;
      items: Array<{
        canonicalKey: string;
        version: string;
        baseHash: string;
        observedHash?: string | null;
        mode?: ContextBindingMode;
        targetPath?: string;
      }>;
    },
    _principal: AuthPrincipal,
  ): Promise<{
    checkedAt: string;
    summary: Record<ContextDriftStatus, number>;
    items: DriftCheckItemResult[];
  }> {
    return this.deliveryService.checkDrift(params);
  }

  freezeContext(
    params: {
      projectId: string;
      canonicalKey: string;
      reason?: string;
      unfreeze?: boolean;
    },
    _principal: AuthPrincipal,
  ): Promise<FreezeContextResult> {
    return this.deliveryService.freezeContext(params);
  }

  proposeUpstream(
    params: {
      projectId: string;
      canonicalKey: string;
      baseVersion: string;
      contentBody?: string | null;
      files?: Array<{
        relPath: string;
        content?: string;
        contentBase64?: string;
        mimeType?: string;
        isBinary?: boolean;
        executable?: boolean;
      }>;
      summary: string;
    },
    principal: AuthPrincipal,
  ): Promise<CreatedProposalResult> {
    return this.deliveryService.createProposal(
      {
        canonicalKey: params.canonicalKey,
        sourceProjectId: params.projectId,
        baseVersion: params.baseVersion,
        proposedContentBody: params.contentBody ?? null,
        proposedFiles: params.files,
        summary: params.summary,
      },
      principal.userId,
    );
  }
}
