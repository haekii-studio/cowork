import type { FeedSource } from "./feed-source";

export interface FeedSourceRepository {
  findById(id: string): Promise<FeedSource | null>;
  findBySlug(slug: string): Promise<FeedSource | null>;
  listAll(): Promise<FeedSource[]>;
  listAllEnabled(): Promise<FeedSource[]>;
  save(source: FeedSource): Promise<void>;
}

export const FEED_SOURCE_REPOSITORY_TOKEN = Symbol("FEED_SOURCE_REPOSITORY");
