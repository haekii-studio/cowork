import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity";
import { FeedController } from "./application/feed.controller";
import { FeedFacadeImpl } from "./application/feed.facade.impl";
import { FEED_QUERY } from "./application/feed.query";
import { FeedService } from "./application/feed.service";
import { FEED_POST_REPOSITORY } from "./domain/feed-post.repository";
import { LINK_PREVIEW_FETCHER } from "./domain/link-preview.fetcher";
import { MEDIA_STORAGE_PORT } from "./domain/media-storage.port";
import { FEED_FACADE_TOKEN } from "./feed.facade";
import { DrizzleFeedPostRepository } from "./infrastructure/drizzle-feed-post.repository";
import { DrizzleFeedQuery } from "./infrastructure/drizzle-feed.query";
import { HttpLinkPreviewFetcher } from "./infrastructure/http-link-preview.fetcher";
import { LocalMediaStorage } from "./infrastructure/local-media.storage";

@Module({
  imports: [IdentityModule],
  controllers: [FeedController],
  providers: [
    { provide: FEED_POST_REPOSITORY, useClass: DrizzleFeedPostRepository },
    { provide: FEED_QUERY, useClass: DrizzleFeedQuery },
    { provide: LINK_PREVIEW_FETCHER, useClass: HttpLinkPreviewFetcher },
    { provide: MEDIA_STORAGE_PORT, useClass: LocalMediaStorage },
    FeedService,
    { provide: FEED_FACADE_TOKEN, useClass: FeedFacadeImpl },
  ],
  exports: [FEED_FACADE_TOKEN],
})
export class FeedModule {}
