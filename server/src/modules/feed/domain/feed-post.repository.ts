import type { FeedReactionEmoji } from "../feed.facade";
import type { FeedPost } from "./feed-post";

export interface FeedPostRepository {
  findById(id: string): Promise<FeedPost | null>;
  save(post: FeedPost): Promise<void>;
  toggleReaction(postId: string, userId: string, emoji: FeedReactionEmoji): Promise<boolean>;
}

export const FEED_POST_REPOSITORY = Symbol("FEED_POST_REPOSITORY");
