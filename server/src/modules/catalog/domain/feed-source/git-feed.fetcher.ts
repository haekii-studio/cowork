export interface FetchedSkillBundle {
  slug: string;
  rawSkillMd: string;
  files: Array<{ relPath: string; content: string }>;
}

export interface GitFeedFetchResult {
  commitSha: string;
  skills: FetchedSkillBundle[];
}

export interface GitFeedFetcher {
  fetchSkills(params: {
    sourceSlug: string;
    repoUrl: string;
    gitRef: string;
    paths: ReadonlyArray<string>;
  }): Promise<GitFeedFetchResult>;
}

export const GIT_FEED_FETCHER_TOKEN = Symbol("GIT_FEED_FETCHER");
