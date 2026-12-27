import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { BusinessException } from "../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../shared/error/error-code";
import { buildCursorSlice, decodeCursor, type CursorSlice } from "../../../shared/persistence/cursor";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { escapeLikePattern } from "../../../shared/persistence/escape-like";
import { feedPosts, feedReactions, projects } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { FeedListCriteria, FeedQuery } from "../application/feed.query";
import type { FeedPostView, FeedReactionSummaryView } from "../application/feed.views";
import type { FeedReactionEmoji } from "../feed.facade";

@Injectable()
export class DrizzleFeedQuery implements FeedQuery {
  private static readonly SORT_KEY = "pinned_created_desc";
  private static readonly REACTION_ORDER: ReadonlyArray<FeedReactionEmoji> = [
    "thumbs_up",
    "heart",
    "sparkles",
    "rocket",
    "eyes",
  ];

  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async list(criteria: FeedListCriteria): Promise<CursorSlice<FeedPostView>> {
    const size = Math.min(Math.max(1, criteria.size), 50);
    const conditions: SQL[] = [isNull(feedPosts.deletedAt)];

    if (!criteria.viewerIsAdmin) {
      if (criteria.allowedProjectIds.length > 0) {
        conditions.push(
          or(
            eq(feedPosts.visibility, "org"),
            and(
              eq(feedPosts.visibility, "project"),
              inArray(feedPosts.projectId, [...criteria.allowedProjectIds]),
            ),
          )!,
        );
      } else {
        conditions.push(eq(feedPosts.visibility, "org"));
      }
    }

    if (criteria.kind) {
      conditions.push(eq(feedPosts.postKind, criteria.kind));
    }
    if (criteria.visibility) {
      conditions.push(eq(feedPosts.visibility, criteria.visibility));
    }
    if (criteria.projectId) {
      if (!criteria.viewerIsAdmin && !criteria.allowedProjectIds.includes(criteria.projectId)) {
        return { items: [], nextCursor: null };
      }
      conditions.push(eq(feedPosts.projectId, criteria.projectId));
    }
    if (criteria.q && criteria.q.trim().length > 0) {
      const pattern = `%${escapeLikePattern(criteria.q.trim())}%`;
      conditions.push(
        or(
          sql`${feedPosts.title} ILIKE ${pattern} ESCAPE '\\'`,
          sql`${feedPosts.body} ILIKE ${pattern} ESCAPE '\\'`,
          sql`${feedPosts.authorName} ILIKE ${pattern} ESCAPE '\\'`,
        )!,
      );
    }
    if (criteria.cursor) {
      const decoded = decodeCursor(criteria.cursor, DrizzleFeedQuery.SORT_KEY);
      const parsed = DrizzleFeedQuery.parseCursorKey(decoded.key);
      conditions.push(
        sql`(${feedPosts.pinned}, ${feedPosts.createdAt}, ${feedPosts.id}) < (${parsed.pinned}, ${parsed.createdAtIso}::timestamptz, ${decoded.id}::uuid)`,
      );
    }

    const rows = await this.tx
      .current()
      .select({
        post: feedPosts,
        projectSlug: projects.slug,
        projectName: projects.name,
      })
      .from(feedPosts)
      .leftJoin(projects, and(eq(feedPosts.projectId, projects.id), isNull(projects.deletedAt)))
      .where(and(...conditions))
      .orderBy(desc(feedPosts.pinned), desc(feedPosts.createdAt), desc(feedPosts.id))
      .limit(size + 1);

    const postIds = rows.map((row) => row.post.id);
    const reactionMap = await this.loadReactionMap(postIds, criteria.viewerUserId);

    const views = rows.map((row) =>
      DrizzleFeedQuery.toView(
        row,
        reactionMap.get(row.post.id) ?? [],
        criteria.viewerUserId,
        criteria.viewerIsAdmin,
      ),
    );

    return buildCursorSlice(views, size, DrizzleFeedQuery.SORT_KEY, (item) => ({
      key: `${item.pinned ? "1" : "0"}|${item.createdAt}`,
      id: item.id,
    }));
  }

  async getPostViewById(params: {
    postId: string;
    viewerUserId: string;
    viewerIsAdmin: boolean;
  }): Promise<FeedPostView | null> {
    const rows = await this.tx
      .current()
      .select({
        post: feedPosts,
        projectSlug: projects.slug,
        projectName: projects.name,
      })
      .from(feedPosts)
      .leftJoin(projects, and(eq(feedPosts.projectId, projects.id), isNull(projects.deletedAt)))
      .where(and(eq(feedPosts.id, params.postId), isNull(feedPosts.deletedAt)))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    const reactions = await this.listReactionsForPost(row.post.id, params.viewerUserId);
    return DrizzleFeedQuery.toView(row, reactions, params.viewerUserId, params.viewerIsAdmin);
  }

  async listReactionsForPost(
    postId: string,
    viewerUserId: string,
  ): Promise<FeedReactionSummaryView[]> {
    const reactionMap = await this.loadReactionMap([postId], viewerUserId);
    return reactionMap.get(postId) ?? [];
  }

  private async loadReactionMap(
    postIds: ReadonlyArray<string>,
    viewerUserId: string,
  ): Promise<Map<string, FeedReactionSummaryView[]>> {
    const result = new Map<string, FeedReactionSummaryView[]>();
    if (postIds.length === 0) return result;

    const rows = await this.tx
      .current()
      .select({
        postId: feedReactions.postId,
        userId: feedReactions.userId,
        emoji: feedReactions.emoji,
      })
      .from(feedReactions)
      .where(inArray(feedReactions.postId, [...postIds]));

    const countsByPost = new Map<
      string,
      Map<FeedReactionEmoji, { count: number; reactedByMe: boolean }>
    >();

    for (const row of rows) {
      let emojiMap = countsByPost.get(row.postId);
      if (!emojiMap) {
        emojiMap = new Map();
        countsByPost.set(row.postId, emojiMap);
      }
      const entry = emojiMap.get(row.emoji) ?? { count: 0, reactedByMe: false };
      entry.count += 1;
      if (row.userId === viewerUserId) {
        entry.reactedByMe = true;
      }
      emojiMap.set(row.emoji, entry);
    }

    for (const [postId, emojiMap] of countsByPost.entries()) {
      const summary: FeedReactionSummaryView[] = [];
      for (const emoji of DrizzleFeedQuery.REACTION_ORDER) {
        const entry = emojiMap.get(emoji);
        if (entry && entry.count > 0) {
          summary.push({
            emoji,
            count: entry.count,
            reactedByMe: entry.reactedByMe,
          });
        }
      }
      result.set(postId, summary);
    }

    return result;
  }

  private static parseCursorKey(key: string): { pinned: boolean; createdAtIso: string } {
    const sep = key.indexOf("|");
    if (sep <= 0) {
      throw new BusinessException(CommonErrorCode.INVALID_REQUEST, "올바르지 않은 피드 커서입니다.");
    }
    const pinPart = key.slice(0, sep);
    const isoPart = key.slice(sep + 1);
    if ((pinPart !== "0" && pinPart !== "1") || Number.isNaN(Date.parse(isoPart))) {
      throw new BusinessException(CommonErrorCode.INVALID_REQUEST, "올바르지 않은 피드 커서입니다.");
    }
    return { pinned: pinPart === "1", createdAtIso: isoPart };
  }

  private static toView(
    row: JoinedFeedPostRow,
    reactions: FeedReactionSummaryView[],
    viewerUserId: string,
    viewerIsAdmin: boolean,
  ): FeedPostView {
    const post = row.post;
    const isAuthor = post.authorUserId !== null && post.authorUserId === viewerUserId;
    return {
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
      projectSlug: row.projectSlug,
      projectName: row.projectName,
      title: post.title,
      body: post.body,
      media: post.media,
      linkPreviews: post.linkPreviews,
      entityRefs: post.entityRefs,
      tags: post.tags,
      pinned: post.pinned,
      reactions,
      canDelete: viewerIsAdmin || isAuthor,
      canPin: viewerIsAdmin,
      createdAt: post.createdAt.toISOString(),
      updatedAt: post.updatedAt.toISOString(),
    };
  }
}

interface JoinedFeedPostRow {
  post: typeof feedPosts.$inferSelect;
  projectSlug: string | null;
  projectName: string | null;
}
