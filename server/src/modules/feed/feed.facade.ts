export type FeedAuthorType = "user" | "agent" | "system";
export type FeedAvatarStyle = "aura" | "pastel" | "tile";
export type FeedPostKind = "post" | "agent_report" | "announcement" | "approval_notice";
export type FeedVisibility = "org" | "project" | "admin_only";
export type FeedReactionEmoji = "thumbs_up" | "heart" | "sparkles" | "rocket" | "eyes";

export interface FeedMediaAttachment {
  url: string;
  alt: string;
  mimeType?: string;
}

export interface FeedLinkPreview {
  url: string;
  title: string;
  description: string;
  imageUrl: string | null;
  siteName: string | null;
  hostname: string;
}

export interface PublishSystemPostCommand {
  authorType: "agent" | "system";
  authorName: string;
  authorHandle: string;
  authorAvatarStyle?: FeedAvatarStyle;
  authorBadge?: string | null;
  postKind: FeedPostKind;
  visibility: FeedVisibility;
  projectId?: string | null;
  title: string;
  body: string;
  media?: FeedMediaAttachment[];
  linkPreviews?: FeedLinkPreview[];
  entityRefs?: string[];
  tags?: string[];
  pinned?: boolean;
}

export interface FeedFacade {
  publishSystemPost(command: PublishSystemPostCommand): Promise<{ id: string }>;
}

export const FEED_FACADE_TOKEN = Symbol("FEED_FACADE");
