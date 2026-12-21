import type { GitAuthMethod, GitProvider } from "../../domain/git-connection/git-connection";
import type {
  GitRepoSyncStatus,
  GitRepoSyncSummary,
} from "../../domain/git-connection/git-connection-repo";
import type {
  GitVerifyResult,
  RemoteGitRepositoryItem,
} from "../../domain/git-connection/git-host.client.port";

export interface GitConnectionRepoView {
  id: string;
  connectionId: string;
  repoFullName: string;
  cloneUrl: string;
  webUrl: string;
  defaultBranch: string;
  isPrivate: boolean;
  enabled: boolean;
  lastSyncedCommit: string | null;
  lastSyncedAt: string | null;
  lastSyncStatus: GitRepoSyncStatus;
  lastSyncError: string | null;
  lastSyncSummary: GitRepoSyncSummary;
  createdAt: string;
  updatedAt: string;
}

export interface GitConnectionView {
  id: string;
  name: string;
  provider: GitProvider;
  authMethod: GitAuthMethod;
  baseUrl: string;
  allowPrivateNetwork: boolean;
  tokenHint: string;
  appId: string | null;
  installationId: string | null;
  webhookUrl: string;
  webhookSecretHint: string;
  enabled: boolean;
  pollIntervalSeconds: number;
  verifiedAccount: string | null;
  verifiedAt: string | null;
  lastError: string | null;
  repos: GitConnectionRepoView[];
  createdAt: string;
  updatedAt: string;
}

export interface CreatedGitConnectionView {
  connection: GitConnectionView;
  webhookSecret: string;
}

export interface RotatedWebhookSecretView {
  connectionId: string;
  webhookUrl: string;
  webhookSecret: string;
  webhookSecretHint: string;
}

export type VerifyGitConnectionResultView = GitVerifyResult;

export interface BrowseGitReposView {
  items: Array<RemoteGitRepositoryItem & { alreadyTracked: boolean }>;
  hasMore: boolean;
}

export interface SyncGitRepoResultView {
  repoId: string;
  repoFullName: string;
  commitSha: string;
  summary: GitRepoSyncSummary;
  warnings: string[];
}

export interface WebhookHandleResultView {
  accepted: boolean;
  repoFullName: string | null;
  synced: boolean;
  message: string;
}
