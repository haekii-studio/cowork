import { Inject, Module, type OnModuleInit } from "@nestjs/common";
import {
  EXTERNAL_IMPACT_REGISTRY_TOKEN,
  type ExternalImpactRegistry,
  OntologyModule,
} from "../ontology";
import { CatalogFacadeImpl } from "./application/catalog.facade.impl";
import { CatalogImpactContributor } from "./application/catalog-impact.contributor";
import { CATALOG_QUERY_TOKEN } from "./application/catalog.query";
import { FeedSourceController } from "./application/feed-source/feed-source.controller";
import { FeedSourceService } from "./application/feed-source/feed-source.service";
import { CatalogItemController } from "./application/item/catalog-item.controller";
import { CatalogItemService } from "./application/item/catalog-item.service";
import { WellKnownSkillsController } from "./application/item/well-known-skills.controller";
import { CATALOG_FACADE_TOKEN } from "./catalog.facade";
import { FEED_SOURCE_REPOSITORY_TOKEN } from "./domain/feed-source/feed-source.repository";
import { GIT_FEED_FETCHER_TOKEN } from "./domain/feed-source/git-feed.fetcher";
import { CATALOG_ITEM_REPOSITORY_TOKEN } from "./domain/item/catalog-item.repository";
import { DrizzleCatalogItemRepository } from "./infrastructure/drizzle-catalog-item.repository";
import { DrizzleCatalogQuery } from "./infrastructure/drizzle-catalog.query";
import { DrizzleFeedSourceRepository } from "./infrastructure/drizzle-feed-source.repository";
import { GitFeedFetcherImpl } from "./infrastructure/git-feed.fetcher.impl";

@Module({
  imports: [OntologyModule],
  controllers: [CatalogItemController, FeedSourceController, WellKnownSkillsController],
  providers: [
    { provide: CATALOG_ITEM_REPOSITORY_TOKEN, useClass: DrizzleCatalogItemRepository },
    { provide: FEED_SOURCE_REPOSITORY_TOKEN, useClass: DrizzleFeedSourceRepository },
    { provide: CATALOG_QUERY_TOKEN, useClass: DrizzleCatalogQuery },
    { provide: GIT_FEED_FETCHER_TOKEN, useClass: GitFeedFetcherImpl },
    CatalogItemService,
    FeedSourceService,
    CatalogImpactContributor,
    { provide: CATALOG_FACADE_TOKEN, useClass: CatalogFacadeImpl },
  ],
  exports: [CATALOG_FACADE_TOKEN],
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
