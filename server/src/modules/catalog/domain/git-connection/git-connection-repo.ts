import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";

export class GitConnectionRepo {
  readonly id!: string;
  readonly connectionId!: string;
  readonly repoFullName!: string;
  readonly cloneUrl!: string;
  readonly webUrl!: string;
  readonly defaultBranch!: string;
  readonly isPrivate!: boolean;
  readonly enabled!: boolean;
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

    return new GitConnectionRepo({
      id: params.id,
      connectionId: params.connectionId,
      repoFullName,
      cloneUrl,
      webUrl: webUrl || cloneUrl.replace(/\.git$/i, ""),
      defaultBranch: params.defaultBranch?.trim() || "main",
      isPrivate: params.isPrivate ?? true,
      enabled: params.enabled ?? true,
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

  updateSettings(patch: { defaultBranch?: string; enabled?: boolean }, now: Date): void {
    this.assign({
      defaultBranch: patch.defaultBranch?.trim() || this.defaultBranch,
      enabled: patch.enabled !== undefined ? patch.enabled : this.enabled,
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
      summary: GitRepoSyncSummary;
    },
    now: Date,
  ): void {
    this.assign({
      lastSyncedCommit: params.commitSha,
      lastEtag: params.etag !== undefined ? params.etag : this.lastEtag,
      lastSyncedAt: now,
      lastSyncStatus: "success",
      lastSyncError: null,
      lastSyncSummary: Object.freeze({ ...params.summary }),
      updatedAt: now,
    });
  }

  markSyncFailed(errorMessage: string, now: Date): void {
    this.assign({
      lastSyncStatus: "failed",
      lastSyncError: errorMessage.trim().slice(0, 1000),
      updatedAt: now,
    });
  }

  private assign(patch: Partial<EntityData<GitConnectionRepo>>): void {
    Object.assign(this, patch);
  }
}

export type GitRepoSyncStatus = "idle" | "syncing" | "success" | "failed";

export interface GitRepoSyncSummary {
  skills: number;
  guides: number;
  apps: number;
  appsPendingInstall: number;
  appsPendingReapproval: number;
  ontology: number;
}
