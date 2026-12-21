import type { GitAuthMethod, GitProvider } from "./git-connection";

export interface GitConnectionAuthParams {
  provider: GitProvider;
  authMethod: GitAuthMethod;
  baseUrl: string;
  token: string;
  allowPrivateNetwork: boolean;
}

export interface GitVerifyResult {
  ok: boolean;
  account: string | null;
  apiHint: string | null;
  errorCode?:
    | "SSRF_BLOCKED"
    | "REDIRECT_DETECTED"
    | "NON_JSON_RESPONSE"
    | "UNAUTHORIZED"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "NETWORK_ERROR";
  errorMessage?: string;
}

export interface RemoteGitRepositoryItem {
  repoFullName: string;
  cloneUrl: string;
  webUrl: string;
  defaultBranch: string;
  isPrivate: boolean;
  description: string | null;
  updatedAt: string | null;
}

export interface BrowseRemoteReposResult {
  items: RemoteGitRepositoryItem[];
  hasMore: boolean;
}

export interface RemoteHeadCheckResult {
  unchanged: boolean;
  commitSha: string | null;
  etag: string | null;
}

export interface DiscoveredSkillAsset {
  slug: string;
  sourcePath: string;
  rawSkillMd: string;
  files: Array<{
    relPath: string;
    buffer: Buffer;
    executable: boolean;
  }>;
}

export interface DiscoveredGuideAsset {
  slug: string;
  sourcePath: string;
  rawMarkdown: string;
}

export interface DiscoveredAppAsset {
  sourcePath: string;
  rawJson: string;
}

export interface DiscoveredOntologyFile {
  filename: string;
  content: string;
}

export interface FetchedGitRepoAssets {
  commitSha: string;
  skills: DiscoveredSkillAsset[];
  guides: DiscoveredGuideAsset[];
  apps: DiscoveredAppAsset[];
  ontologyFiles: DiscoveredOntologyFile[];
}

export interface GitHostClientPort {
  verifyConnection(params: GitConnectionAuthParams): Promise<GitVerifyResult>;
  listRepositories(
    params: GitConnectionAuthParams & { query?: string; page?: number; perPage?: number },
  ): Promise<BrowseRemoteReposResult>;
  checkLatestCommit(
    params: GitConnectionAuthParams & {
      repoFullName: string;
      branch: string;
      lastEtag: string | null;
    },
  ): Promise<RemoteHeadCheckResult>;
  fetchRepositoryAssets(
    params: GitConnectionAuthParams & {
      repoFullName: string;
      cloneUrl: string;
      branch: string;
    },
  ): Promise<FetchedGitRepoAssets>;
}

export const GIT_HOST_CLIENT_TOKEN = Symbol("GIT_HOST_CLIENT");
