import type { FeedSource } from "./feed-source";

export interface FeedSourceRepository {
  findBySlug(slug: string): Promise<FeedSource | null>;
  save(source: FeedSource): Promise<void>;
}

export const FEED_SOURCE_REPOSITORY_TOKEN = Symbol("FEED_SOURCE_REPOSITORY");
