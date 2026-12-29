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
import { GitConnectionController } from "./application/git-connection/git-connection.controller";
import { GitConnectionService } from "./application/git-connection/git-connection.service";
import { GitWebhookController } from "./application/git-connection/git-webhook.controller";
import { CatalogItemController } from "./application/item/catalog-item.controller";
import { CatalogItemService } from "./application/item/catalog-item.service";
import { WellKnownSkillsController } from "./application/item/well-known-skills.controller";
import { CatalogMediaController } from "./application/media/catalog-media.controller";
import { CatalogMediaService } from "./application/media/catalog-media.service";
import { PluginController } from "./application/plugin/plugin.controller";
import { PluginService } from "./application/plugin/plugin.service";
import { CATALOG_FACADE_TOKEN, PLUGIN_AGENT_REGISTRY_TOKEN } from "./catalog.facade";
import { PluginAgentRegistry } from "./plugin-agent.registry";
import { APP_REPOSITORY_TOKEN } from "./domain/app/app.repository";
import { CONTEXT_DELIVERY_REPOSITORY_TOKEN } from "./domain/delivery/context-delivery.repository";
import { FEED_SOURCE_REPOSITORY_TOKEN } from "./domain/feed-source/feed-source.repository";
import { GIT_FEED_FETCHER_TOKEN } from "./domain/feed-source/git-feed.fetcher";
import { GIT_CONNECTION_REPOSITORY_TOKEN } from "./domain/git-connection/git-connection.repository";
import { GIT_HOST_CLIENT_TOKEN } from "./domain/git-connection/git-host.client.port";
import { CATALOG_ITEM_REPOSITORY_TOKEN } from "./domain/item/catalog-item.repository";
import { ARTIFACT_BLOB_STORAGE_TOKEN } from "./domain/storage/artifact-blob-storage.port";
import { CATALOG_MEDIA_STORAGE_TOKEN } from "./domain/storage/catalog-media-storage.port";
import { DrizzleAppRepository } from "./infrastructure/drizzle-app.repository";
import { DrizzleCatalogItemRepository } from "./infrastructure/drizzle-catalog-item.repository";
import { DrizzleCatalogQuery } from "./infrastructure/drizzle-catalog.query";
import { DrizzleContextDeliveryQuery } from "./infrastructure/drizzle-context-delivery.query";
import { DrizzleContextDeliveryRepository } from "./infrastructure/drizzle-context-delivery.repository";
import { DrizzleFeedSourceRepository } from "./infrastructure/drizzle-feed-source.repository";
import { DrizzleGitConnectionRepository } from "./infrastructure/drizzle-git-connection.repository";
import { GitFeedFetcherImpl } from "./infrastructure/git-feed.fetcher.impl";
import { GitHostClientImpl } from "./infrastructure/git-host.client.impl";
import { GitPollRunner } from "./infrastructure/git-poll.runner";
import { LocalCasBlobStorage } from "./infrastructure/local-cas-blob.storage";
import { LocalCatalogMediaStorage } from "./infrastructure/local-catalog-media.storage";

@Module({
  imports: [OntologyModule],
  controllers: [
    AppController,
    CatalogItemController,
    CatalogMediaController,
    ContextDeliveryController,
    FeedSourceController,
    GitConnectionController,
    GitWebhookController,
    PluginController,
    WellKnownSkillsController,
  ],
  providers: [
    { provide: CATALOG_ITEM_REPOSITORY_TOKEN, useClass: DrizzleCatalogItemRepository },
    { provide: APP_REPOSITORY_TOKEN, useClass: DrizzleAppRepository },
    { provide: CONTEXT_DELIVERY_REPOSITORY_TOKEN, useClass: DrizzleContextDeliveryRepository },
    { provide: FEED_SOURCE_REPOSITORY_TOKEN, useClass: DrizzleFeedSourceRepository },
    { provide: GIT_CONNECTION_REPOSITORY_TOKEN, useClass: DrizzleGitConnectionRepository },
    { provide: CATALOG_QUERY_TOKEN, useClass: DrizzleCatalogQuery },
    { provide: CONTEXT_DELIVERY_QUERY_TOKEN, useClass: DrizzleContextDeliveryQuery },
    { provide: GIT_FEED_FETCHER_TOKEN, useClass: GitFeedFetcherImpl },
    { provide: GIT_HOST_CLIENT_TOKEN, useClass: GitHostClientImpl },
    { provide: ARTIFACT_BLOB_STORAGE_TOKEN, useClass: LocalCasBlobStorage },
    { provide: CATALOG_MEDIA_STORAGE_TOKEN, useClass: LocalCatalogMediaStorage },
    AppService,
    CatalogItemService,
    CatalogMediaService,
    ContextDeliveryService,
    FeedSourceService,
    GitConnectionService,
    GitPollRunner,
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
  ) {}

  onModuleInit(): void {
    this.impactRegistry.register(this.impactContributor);
  }
}
