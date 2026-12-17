import { Inject, Injectable } from "@nestjs/common";
import { and, eq, isNull } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { feedPosts, feedReactions } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { FeedPost } from "../domain/feed-post";
import type { FeedPostRepository } from "../domain/feed-post.repository";
import type { FeedReactionEmoji } from "../feed.facade";

@Injectable()
export class DrizzleFeedPostRepository implements FeedPostRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findById(id: string): Promise<FeedPost | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(feedPosts)
      .where(and(eq(feedPosts.id, id), isNull(feedPosts.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? FeedPost.reconstitute(row) : null;
  }

  async save(post: FeedPost): Promise<void> {
    const media = post.media.map((item) => ({ ...item }));
    const linkPreviews = post.linkPreviews.map((item) => ({ ...item }));
    const entityRefs = [...post.entityRefs];
    const tags = [...post.tags];

    await this.tx
      .current()
      .insert(feedPosts)
      .values({
        id: post.id,
        authorType: post.authorType,
        authorUserId: post.authorUserId,
        authorName: post.authorName,
        authorHandle: post.authorHandle,
        authorAvatarStyle: post.authorAvatarStyle,
        authorBadge: post.authorBadge,
        postKind: post.postKind,
        visibility: post.visibility,
        projectId: post.projectId,
        title: post.title,
        body: post.body,
        media,
        linkPreviews,
        entityRefs,
        tags,
        pinned: post.pinned,
        createdAt: post.createdAt,
        updatedAt: post.updatedAt,
        deletedAt: post.deletedAt,
      })
      .onConflictDoUpdate({
        target: feedPosts.id,
        set: {
          title: post.title,
          body: post.body,
          media,
          linkPreviews,
          entityRefs,
          tags,
          pinned: post.pinned,
          updatedAt: post.updatedAt,
          deletedAt: post.deletedAt,
        },
      });
  }

  async toggleReaction(
    postId: string,
    userId: string,
    emoji: FeedReactionEmoji,
  ): Promise<boolean> {
    const existing = await this.tx
      .current()
      .select({ postId: feedReactions.postId })
      .from(feedReactions)
      .where(
        and(
          eq(feedReactions.postId, postId),
          eq(feedReactions.userId, userId),
          eq(feedReactions.emoji, emoji),
        ),
      )
      .limit(1);

    if (existing.length > 0) {
      await this.tx
        .current()
        .delete(feedReactions)
        .where(
          and(
            eq(feedReactions.postId, postId),
            eq(feedReactions.userId, userId),
            eq(feedReactions.emoji, emoji),
          ),
        );
      return false;
    }

    await this.tx
      .current()
      .insert(feedReactions)
      .values({
        postId,
        userId,
        emoji,
      })
      .onConflictDoNothing();
    return true;
  }
}
