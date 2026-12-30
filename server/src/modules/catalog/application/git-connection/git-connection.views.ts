import type { FeedSourceKind, SyncStatus } from "../../domain/feed-source/feed-source";
import type { GitAuthMethod, GitProvider } from "../../domain/git-connection/git-connection";
import type {
  GitRepoActivationState,
  GitRepoSyncStatus,
  GitRepoSyncSummary,
} from "../../domain/git-connection/git-connection-repo";
import type { GitVerifyResult } from "../../domain/git-connection/git-host.client.port";
import type {
  DetectedManifestEntry,
  PluginDiagnostic,
} from "../../domain/git-connection/plugin-diagnostic";

export interface GitConnectionRepoView {
  id: string;
  connectionId: string;
  repoFullName: string;
  cloneUrl: string;
  webUrl: string;
  defaultBranch: string;
  isPrivate: boolean;
  enabled: boolean;
  activationState: GitRepoActivationState;
  pluginCount: number;
  detectedManifests: DetectedManifestEntry[];
  diagnostics: PluginDiagnostic[];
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

export interface PublicPluginSourceView {
  id: string;
  slug: string;
  name: string;
  repoUrl: string;
  gitRef: string;
  sourceKind: FeedSourceKind;
  enabled: boolean;
  pollIntervalSeconds: number;
  lastEtag: string | null;
  lastSyncedCommit: string | null;
  lastSyncedAt: string | null;
  lastSyncStatus: SyncStatus;
  lastSyncError: string | null;
  diagnostics: PluginDiagnostic[];
  subscribedEntries: Array<Record<string, unknown>>;
  createdAt: string;
  updatedAt: string;
}

export interface BuilderSourcesOverviewView {
  connections: GitConnectionView[];
  publicSources: PublicPluginSourceView[];
}

export interface CreatedGitConnectionView {
  connection: GitConnectionView;
  webhookUrl: string;
  webhookSecret: string;
}

export interface RotatedWebhookSecretView {
  webhookUrl: string;
  webhookSecret: string;
  webhookSecretHint: string;
}

export type VerifyGitConnectionResultView = GitVerifyResult;

export interface ScanGitConnectionResultView {
  connectionId: string;
  scannedCount: number;
  candidateCount: number;
  repos: GitConnectionRepoView[];
}

export interface SyncGitRepoResultView {
  repoId: string;
  repoFullName: string;
  commitSha: string;
  pluginCount: number;
  summary: GitRepoSyncSummary;
  diagnostics: PluginDiagnostic[];
  warnings: string[];
}

export interface SyncPublicSourceResultView {
  slug: string;
  sourceKind: FeedSourceKind;
  commitSha: string;
  pluginCount: number;
  importedCount: number;
  skippedCount: number;
  diagnostics: PluginDiagnostic[];
  warnings: string[];
}

export interface CreatedPublicPluginSourceView {
  source: PublicPluginSourceView;
  syncResult: SyncPublicSourceResultView | null;
}

export interface SyncPluginResultView {
  slug: string;
  sourceKind: "git_repo" | "public_source";
  commitSha: string;
  diagnostics: PluginDiagnostic[];
  warnings: string[];
}

export interface WebhookHandleResultView {
  accepted: boolean;
  repoFullName: string | null;
  synced: boolean;
  message: string;
}
