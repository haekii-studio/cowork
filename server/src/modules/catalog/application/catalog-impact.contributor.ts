import { Inject, Injectable } from "@nestjs/common";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { ExternalImpactAsset, ExternalImpactContributor } from "../../ontology";
import { CATALOG_QUERY_TOKEN, type CatalogQuery } from "./catalog.query";

/**
 * ontology 컨텍스트의 ExternalImpactContributor SPI 구현체입니다.
 * 레이어 1 변경 시 참조 중인 스킬·MCP·피드소스 및 이들을 포함한 번들까지 연쇄 반환합니다.
 */
@Injectable()
export class CatalogImpactContributor implements ExternalImpactContributor {
  constructor(
    @Inject(CATALOG_QUERY_TOKEN) private readonly catalogQuery: CatalogQuery,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
  ) {}

  findImpactedAssets(layer1Keys: ReadonlyArray<string>): Promise<ExternalImpactAsset[]> {
    return this.tx.inReadTx(() => this.catalogQuery.findImpactedAssetsByLayer1Keys(layer1Keys));
  }
}
