import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { DetectedManifestEntry, PluginDiagnostic } from "./plugin-diagnostic";

export class GitConnectionRepo {
  readonly id!: string;
  readonly connectionId!: string;
  readonly repoFullName!: string;
  readonly cloneUrl!: string;
  readonly webUrl!: string;
  readonly defaultBranch!: string;
  readonly isPrivate!: boolean;
  readonly enabled!: boolean;
  readonly activationState!: GitRepoActivationState;
  readonly pluginCount!: number;
  readonly detectedManifests!: ReadonlyArray<DetectedManifestEntry>;
  readonly diagnostics!: ReadonlyArray<PluginDiagnostic>;
  readonly lastEtag!: string | null;
  readonly lastSyncedCommit!: string | null;
  readonly lastSyncedAt!: Date | null;
  readonly lastSyncStatus!: GitRepoSyncStatus;
  readonly lastSyncError!: string | null;
  readonly lastSyncSummary!: Readonly<GitRepoSyncSummary>;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;

  private constructor(data: EntityData<GitConnectionRepo>) {
    Object.assign(this, {
      ...data,
      detectedManifests: Object.freeze(data.detectedManifests.map((m) => Object.freeze({ ...m }))),
      diagnostics: Object.freeze(data.diagnostics.map((d) => Object.freeze({ ...d }))),
      lastSyncSummary: Object.freeze({ ...data.lastSyncSummary }),
    });
  }

  static create(params: {
    id: string;
    connectionId: string;
    repoFullName: string;
    cloneUrl: string;
    webUrl: string;
    defaultBranch?: string;
    isPrivate?: boolean;
    enabled?: boolean;
    activationState?: GitRepoActivationState;
    pluginCount?: number;
    detectedManifests?: ReadonlyArray<DetectedManifestEntry>;
    diagnostics?: ReadonlyArray<PluginDiagnostic>;
    now: Date;
  }): GitConnectionRepo {
    const repoFullName = params.repoFullName.trim().replace(/^\/+|\/+$/g, "");
    if (!repoFullName || !repoFullName.includes("/")) {
      throw new DomainRuleViolation("저장소 이름은 'owner/repo' 형식이어야 합니다.");
    }
    const cloneUrl = params.cloneUrl.trim();
    const webUrl = params.webUrl.trim();
    if (!cloneUrl.startsWith("http://") && !cloneUrl.startsWith("https://")) {
      throw new DomainRuleViolation("저장소 cloneUrl은 http:// 또는 https:// 형식이어야 합니다.");
    }

    const activationState: GitRepoActivationState =
      params.activationState ?? (params.enabled === false ? "disabled" : "active");

    return new GitConnectionRepo({
      id: params.id,
      connectionId: params.connectionId,
      repoFullName,
      cloneUrl,
      webUrl: webUrl || cloneUrl.replace(/\.git$/i, ""),
      defaultBranch: params.defaultBranch?.trim() || "main",
      isPrivate: params.isPrivate ?? true,
      enabled: activationState === "active",
      activationState,
      pluginCount: Math.max(0, Math.floor(params.pluginCount ?? 0)),
      detectedManifests: params.detectedManifests ?? [],
      diagnostics: params.diagnostics ?? [],
      lastEtag: null,
      lastSyncedCommit: null,
      lastSyncedAt: null,
      lastSyncStatus: "idle",
      lastSyncError: null,
      lastSyncSummary: {
        skills: 0,
        guides: 0,
        apps: 0,
        appsPendingInstall: 0,
        appsPendingReapproval: 0,
        ontology: 0,
      },
      createdAt: params.now,
      updatedAt: params.now,
    });
  }

  static reconstitute(data: EntityData<GitConnectionRepo>): GitConnectionRepo {
    return new GitConnectionRepo(data);
  }

  updateSettings(
    patch: {
      defaultBranch?: string;
      enabled?: boolean;
      activationState?: GitRepoActivationState;
    },
    now: Date,
  ): void {
    const nextState: GitRepoActivationState =
      patch.activationState !== undefined
        ? patch.activationState
        : patch.enabled !== undefined
          ? patch.enabled
            ? "active"
            : "disabled"
          : this.activationState;

    this.assign({
      defaultBranch: patch.defaultBranch?.trim() || this.defaultBranch,
      activationState: nextState,
      enabled: nextState === "active",
      updatedAt: now,
    });
  }

  updateScanMetadata(
    params: {
      defaultBranch?: string;
      isPrivate?: boolean;
      cloneUrl?: string;
      webUrl?: string;
      pluginCount?: number;
      detectedManifests?: ReadonlyArray<DetectedManifestEntry>;
      diagnostics?: ReadonlyArray<PluginDiagnostic>;
    },
    now: Date,
  ): void {
    this.assign({
      defaultBranch: params.defaultBranch?.trim() || this.defaultBranch,
      isPrivate: params.isPrivate !== undefined ? params.isPrivate : this.isPrivate,
      cloneUrl: params.cloneUrl?.trim() || this.cloneUrl,
      webUrl: params.webUrl?.trim() || this.webUrl,
      pluginCount:
        params.pluginCount !== undefined
          ? Math.max(0, Math.floor(params.pluginCount))
          : this.pluginCount,
      detectedManifests:
        params.detectedManifests !== undefined
          ? Object.freeze(params.detectedManifests.map((m) => Object.freeze({ ...m })))
          : this.detectedManifests,
      diagnostics:
        params.diagnostics !== undefined
          ? Object.freeze(params.diagnostics.map((d) => Object.freeze({ ...d })))
          : this.diagnostics,
      updatedAt: now,
    });
  }

  markSyncStarted(now: Date): void {
    this.assign({
      lastSyncStatus: "syncing",
      lastSyncError: null,
      updatedAt: now,
    });
  }

  markSyncSuccess(
    params: {
      commitSha: string;
      etag?: string | null;
      pluginCount?: number;
      detectedManifests?: ReadonlyArray<DetectedManifestEntry>;
      diagnostics?: ReadonlyArray<PluginDiagnostic>;
      summary: GitRepoSyncSummary;
    },
    now: Date,
  ): void {
    this.assign({
      lastSyncedCommit: params.commitSha,
      lastEtag: params.etag !== undefined ? params.etag : this.lastEtag,
      pluginCount:
        params.pluginCount !== undefined
          ? Math.max(0, Math.floor(params.pluginCount))
          : this.pluginCount,
      detectedManifests:
        params.detectedManifests !== undefined
          ? Object.freeze(params.detectedManifests.map((m) => Object.freeze({ ...m })))
          : this.detectedManifests,
      diagnostics:
        params.diagnostics !== undefined
          ? Object.freeze(params.diagnostics.map((d) => Object.freeze({ ...d })))
          : this.diagnostics,
      lastSyncedAt: now,
      lastSyncStatus: "success",
      lastSyncError: null,
      lastSyncSummary: Object.freeze({ ...params.summary }),
      updatedAt: now,
    });
  }

  markSyncFailed(
    errorMessage: string,
    now: Date,
    diagnostics?: ReadonlyArray<PluginDiagnostic>,
  ): void {
    this.assign({
      lastSyncStatus: "failed",
      lastSyncError: errorMessage.trim().slice(0, 1000),
      ...(diagnostics !== undefined
        ? { diagnostics: Object.freeze(diagnostics.map((d) => Object.freeze({ ...d }))) }
        : {}),
      updatedAt: now,
    });
  }

  private assign(patch: Partial<EntityData<GitConnectionRepo>>): void {
    Object.assign(this, patch);
  }
}

export type GitRepoActivationState = "candidate" | "active" | "disabled";
export type GitRepoSyncStatus = "idle" | "syncing" | "success" | "failed";

export interface GitRepoSyncSummary {
  skills: number;
  guides: number;
  apps: number;
  appsPendingInstall: number;
  appsPendingReapproval: number;
  ontology: number;
}
