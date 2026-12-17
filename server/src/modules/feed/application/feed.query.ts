import type { CursorSlice } from "../../../shared/persistence/cursor";
import type { FeedPostKind, FeedVisibility } from "../feed.facade";
import type { FeedPostView, FeedReactionSummaryView } from "./feed.views";

export interface FeedListCriteria {
  viewerUserId: string;
  viewerIsAdmin: boolean;
  allowedProjectIds: ReadonlyArray<string>;
  q?: string;
  kind?: FeedPostKind;
  visibility?: FeedVisibility;
  projectId?: string;
  cursor?: string;
  size: number;
}

export interface FeedQuery {
  list(criteria: FeedListCriteria): Promise<CursorSlice<FeedPostView>>;
  getPostViewById(params: {
    postId: string;
    viewerUserId: string;
    viewerIsAdmin: boolean;
  }): Promise<FeedPostView | null>;
  listReactionsForPost(postId: string, viewerUserId: string): Promise<FeedReactionSummaryView[]>;
}

export const FEED_QUERY = Symbol("FEED_QUERY");
