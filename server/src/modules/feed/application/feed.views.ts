import type {
  FeedAuthorType,
  FeedAvatarStyle,
  FeedLinkPreview,
  FeedMediaAttachment,
  FeedPostKind,
  FeedReactionEmoji,
  FeedVisibility,
} from "../feed.facade";

export interface FeedReactionSummaryView {
  emoji: FeedReactionEmoji;
  count: number;
  reactedByMe: boolean;
}

export interface FeedPostView {
  id: string;
  authorType: FeedAuthorType;
  authorUserId: string | null;
  authorName: string;
  authorHandle: string;
  authorAvatarStyle: FeedAvatarStyle;
  authorBadge: string | null;
  postKind: FeedPostKind;
  visibility: FeedVisibility;
  projectId: string | null;
  projectSlug: string | null;
  projectName: string | null;
  title: string;
  body: string;
  media: FeedMediaAttachment[];
  linkPreviews: FeedLinkPreview[];
  entityRefs: string[];
  tags: string[];
  pinned: boolean;
  reactions: FeedReactionSummaryView[];
  canDelete: boolean;
  canPin: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UploadedMediaView {
  filename: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
}
