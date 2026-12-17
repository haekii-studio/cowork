import type { FeedLinkPreview } from "../feed.facade";

export interface LinkPreviewFetcher {
  fetch(url: string): Promise<FeedLinkPreview>;
}

export const LINK_PREVIEW_FETCHER = Symbol("LINK_PREVIEW_FETCHER");
