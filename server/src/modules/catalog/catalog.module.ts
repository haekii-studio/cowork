import { Inject, Module, type OnModuleInit } from "@nestjs/common";
import {
  EXTERNAL_IMPACT_REGISTRY_TOKEN,
  type ExternalImpactRegistry,
  OntologyModule,
} from "../ontology";
import { AppController } from "./application/app/app.controller";
import { AppService } from "./application/app/app.service";
import { CatalogFacadeImpl } from "./application/catalog.facade.impl";
import { CatalogImpactContributor } from "./application/catalog-impact.contributor";
import { CATALOG_QUERY_TOKEN } from "./application/catalog.query";
import { ContextDeliveryController } from "./application/delivery/context-delivery.controller";
import { CONTEXT_DELIVERY_QUERY_TOKEN } from "./application/delivery/context-delivery.query";
import { ContextDeliveryService } from "./application/delivery/context-delivery.service";
import { FeedSourceController } from "./application/feed-source/feed-source.controller";
import { FeedSourceService } from "./application/feed-source/feed-source.service";
import { CatalogItemController } from "./application/item/catalog-item.controller";
import { CatalogItemService } from "./application/item/catalog-item.service";
import { WellKnownSkillsController } from "./application/item/well-known-skills.controller";
import { CatalogMediaController } from "./application/media/catalog-media.controller";
import { CatalogMediaService } from "./application/media/catalog-media.service";
import { OfficialCatalogController } from "./application/official-catalog/official-catalog.controller";
import { OfficialCatalogService } from "./application/official-catalog/official-catalog.service";
import { PluginController } from "./application/plugin/plugin.controller";
import { PluginService } from "./application/plugin/plugin.service";
import { CATALOG_FACADE_TOKEN, PLUGIN_AGENT_REGISTRY_TOKEN } from "./catalog.facade";
import { PluginAgentRegistry } from "./plugin-agent.registry";
import { APP_REPOSITORY_TOKEN } from "./domain/app/app.repository";
import { CONTEXT_DELIVERY_REPOSITORY_TOKEN } from "./domain/delivery/context-delivery.repository";
import { FEED_SOURCE_REPOSITORY_TOKEN } from "./domain/feed-source/feed-source.repository";
import { GIT_FEED_FETCHER_TOKEN } from "./domain/feed-source/git-feed.fetcher";
import { CATALOG_ITEM_REPOSITORY_TOKEN } from "./domain/item/catalog-item.repository";
import { PLUGIN_PACKAGE_REPOSITORY_TOKEN } from "./domain/item/plugin-package.repository";
import { REMOTE_MCP_INSPECTOR_TOKEN } from "./domain/item/remote-mcp-inspector.port";
import { OFFICIAL_CATALOG_CLIENT_TOKEN } from "./domain/official-catalog/official-catalog.client.port";
import { ARTIFACT_BLOB_STORAGE_TOKEN } from "./domain/storage/artifact-blob-storage.port";
import { CATALOG_MEDIA_STORAGE_TOKEN } from "./domain/storage/catalog-media-storage.port";
import { DrizzleAppRepository } from "./infrastructure/drizzle-app.repository";
import { DrizzleCatalogItemRepository } from "./infrastructure/drizzle-catalog-item.repository";
import { DrizzleCatalogQuery } from "./infrastructure/drizzle-catalog.query";
import { DrizzlePluginPackageRepository } from "./infrastructure/drizzle-plugin-package.repository";
import { AiSdkRemoteMcpInspector } from "./infrastructure/ai-sdk-remote-mcp.inspector";
import { DrizzleContextDeliveryQuery } from "./infrastructure/drizzle-context-delivery.query";
import { DrizzleContextDeliveryRepository } from "./infrastructure/drizzle-context-delivery.repository";
import { DrizzleFeedSourceRepository } from "./infrastructure/drizzle-feed-source.repository";
import { GitFeedFetcherImpl } from "./infrastructure/git-feed.fetcher.impl";
import { HttpOfficialCatalogClient } from "./infrastructure/http-official-catalog.client";
import { LocalCasBlobStorage } from "./infrastructure/local-cas-blob.storage";
import { LocalCatalogMediaStorage } from "./infrastructure/local-catalog-media.storage";

/**
 * ADR-0016에 따라 코어 `git_connections` API · 웹훅 · 폴링 런타임 등록을 제거했습니다.
 * 기존 `git_connections` · `git_connection_repos` 테이블 정의는 롤백 안전을 위해 다음 릴리스까지 유지합니다.
 */
@Module({
  imports: [OntologyModule],
  controllers: [
    AppController,
    CatalogItemController,
    CatalogMediaController,
    ContextDeliveryController,
    FeedSourceController,
    OfficialCatalogController,
    PluginController,
    WellKnownSkillsController,
  ],
  providers: [
    { provide: CATALOG_ITEM_REPOSITORY_TOKEN, useClass: DrizzleCatalogItemRepository },
    { provide: PLUGIN_PACKAGE_REPOSITORY_TOKEN, useClass: DrizzlePluginPackageRepository },
    { provide: REMOTE_MCP_INSPECTOR_TOKEN, useClass: AiSdkRemoteMcpInspector },
    { provide: APP_REPOSITORY_TOKEN, useClass: DrizzleAppRepository },
    { provide: CONTEXT_DELIVERY_REPOSITORY_TOKEN, useClass: DrizzleContextDeliveryRepository },
    { provide: FEED_SOURCE_REPOSITORY_TOKEN, useClass: DrizzleFeedSourceRepository },
    { provide: CATALOG_QUERY_TOKEN, useClass: DrizzleCatalogQuery },
    { provide: CONTEXT_DELIVERY_QUERY_TOKEN, useClass: DrizzleContextDeliveryQuery },
    { provide: GIT_FEED_FETCHER_TOKEN, useClass: GitFeedFetcherImpl },
    { provide: OFFICIAL_CATALOG_CLIENT_TOKEN, useClass: HttpOfficialCatalogClient },
    { provide: ARTIFACT_BLOB_STORAGE_TOKEN, useClass: LocalCasBlobStorage },
    { provide: CATALOG_MEDIA_STORAGE_TOKEN, useClass: LocalCatalogMediaStorage },
    AppService,
    CatalogItemService,
    CatalogMediaService,
    ContextDeliveryService,
    FeedSourceService,
    OfficialCatalogService,
    PluginService,
    CatalogImpactContributor,
    { provide: PLUGIN_AGENT_REGISTRY_TOKEN, useClass: PluginAgentRegistry },
    { provide: CATALOG_FACADE_TOKEN, useClass: CatalogFacadeImpl },
  ],
  exports: [CATALOG_FACADE_TOKEN, PLUGIN_AGENT_REGISTRY_TOKEN],
})
export class CatalogModule implements OnModuleInit {
  constructor(
    @Inject(EXTERNAL_IMPACT_REGISTRY_TOKEN)
    private readonly impactRegistry: ExternalImpactRegistry,
    @Inject(CatalogImpactContributor)
    private readonly impactContributor: CatalogImpactContributor,
    @Inject(OfficialCatalogService)
    private readonly officialCatalogService: OfficialCatalogService,
  ) {}

  onModuleInit(): void {
    this.impactRegistry.register(this.impactContributor);
    void this.officialCatalogService.refreshSilently();
  }
}
