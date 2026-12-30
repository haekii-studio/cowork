import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { gitConnectionRepos, gitConnections } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { GitConnection } from "../domain/git-connection/git-connection";
import {
  GitConnectionRepo,
  type GitRepoSyncSummary,
} from "../domain/git-connection/git-connection-repo";
import type { GitConnectionRepository } from "../domain/git-connection/git-connection.repository";
import type {
  DetectedManifestEntry,
  PluginDiagnostic,
} from "../domain/git-connection/plugin-diagnostic";

@Injectable()
export class DrizzleGitConnectionRepository implements GitConnectionRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findById(id: string): Promise<GitConnection | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(gitConnections)
      .where(and(eq(gitConnections.id, id), isNull(gitConnections.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? GitConnection.reconstitute(row) : null;
  }

  async listAll(): Promise<GitConnection[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(gitConnections)
      .where(isNull(gitConnections.deletedAt))
      .orderBy(asc(gitConnections.createdAt));
    return rows.map((row) => GitConnection.reconstitute(row));
  }

  async save(connection: GitConnection): Promise<void> {
    await this.tx
      .current()
      .insert(gitConnections)
      .values({
        id: connection.id,
        name: connection.name,
        provider: connection.provider,
        authMethod: connection.authMethod,
        baseUrl: connection.baseUrl,
        allowPrivateNetwork: connection.allowPrivateNetwork,
        tokenEncrypted: connection.tokenEncrypted,
        tokenHint: connection.tokenHint,
        appId: connection.appId,
        installationId: connection.installationId,
        webhookSecretEncrypted: connection.webhookSecretEncrypted,
        webhookSecretHint: connection.webhookSecretHint,
        enabled: connection.enabled,
        pollIntervalSeconds: connection.pollIntervalSeconds,
        verifiedAccount: connection.verifiedAccount,
        verifiedAt: connection.verifiedAt,
        lastError: connection.lastError,
        createdBy: connection.createdBy,
        createdAt: connection.createdAt,
        updatedAt: connection.updatedAt,
        deletedAt: connection.deletedAt,
      })
      .onConflictDoUpdate({
        target: gitConnections.id,
        set: {
          name: connection.name,
          authMethod: connection.authMethod,
          baseUrl: connection.baseUrl,
          allowPrivateNetwork: connection.allowPrivateNetwork,
          tokenEncrypted: connection.tokenEncrypted,
          tokenHint: connection.tokenHint,
          appId: connection.appId,
          installationId: connection.installationId,
          webhookSecretEncrypted: connection.webhookSecretEncrypted,
          webhookSecretHint: connection.webhookSecretHint,
          enabled: connection.enabled,
          pollIntervalSeconds: connection.pollIntervalSeconds,
          verifiedAccount: connection.verifiedAccount,
          verifiedAt: connection.verifiedAt,
          lastError: connection.lastError,
          updatedAt: connection.updatedAt,
          deletedAt: connection.deletedAt,
        },
      });
  }

  async listReposByConnectionId(connectionId: string): Promise<GitConnectionRepo[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(gitConnectionRepos)
      .where(eq(gitConnectionRepos.connectionId, connectionId))
      .orderBy(asc(gitConnectionRepos.repoFullName));
    return rows.map((row) => DrizzleGitConnectionRepository.toRepo(row));
  }

  async listAllEnabledRepos(): Promise<
    Array<{ connection: GitConnection; repo: GitConnectionRepo }>
  > {
    const rows = await this.tx
      .current()
      .select({
        connection: gitConnections,
        repo: gitConnectionRepos,
      })
      .from(gitConnectionRepos)
      .innerJoin(gitConnections, eq(gitConnectionRepos.connectionId, gitConnections.id))
      .where(
        and(
          isNull(gitConnections.deletedAt),
          eq(gitConnections.enabled, true),
          eq(gitConnectionRepos.enabled, true),
          eq(gitConnectionRepos.activationState, "active"),
        ),
      )
      .orderBy(asc(gitConnectionRepos.updatedAt));

    return rows.map((row) => ({
      connection: GitConnection.reconstitute(row.connection),
      repo: DrizzleGitConnectionRepository.toRepo(row.repo),
    }));
  }

  async findRepoById(repoId: string): Promise<GitConnectionRepo | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(gitConnectionRepos)
      .where(eq(gitConnectionRepos.id, repoId))
      .limit(1);
    const row = rows[0];
    return row ? DrizzleGitConnectionRepository.toRepo(row) : null;
  }

  async findRepoByFullName(
    connectionId: string,
    repoFullName: string,
  ): Promise<GitConnectionRepo | null> {
    const normalized = repoFullName.trim().toLowerCase();
    const rows = await this.tx
      .current()
      .select()
      .from(gitConnectionRepos)
      .where(
        and(
          eq(gitConnectionRepos.connectionId, connectionId),
          sql`lower(${gitConnectionRepos.repoFullName}) = ${normalized}`,
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? DrizzleGitConnectionRepository.toRepo(row) : null;
  }

  async saveRepo(repo: GitConnectionRepo): Promise<void> {
    const summaryRecord: Record<string, unknown> = { ...repo.lastSyncSummary };
    const detectedManifestsJson = repo.detectedManifests.map((m) => ({
      ...m,
    })) as Array<Record<string, unknown>>;
    const diagnosticsJson = repo.diagnostics.map((d) => ({
      ...d,
    })) as Array<Record<string, unknown>>;

    await this.tx
      .current()
      .insert(gitConnectionRepos)
      .values({
        id: repo.id,
        connectionId: repo.connectionId,
        repoFullName: repo.repoFullName,
        cloneUrl: repo.cloneUrl,
        webUrl: repo.webUrl,
        defaultBranch: repo.defaultBranch,
        isPrivate: repo.isPrivate,
        enabled: repo.enabled,
        activationState: repo.activationState,
        pluginCount: repo.pluginCount,
        detectedManifestsJson,
        diagnosticsJson,
        lastEtag: repo.lastEtag,
        lastSyncedCommit: repo.lastSyncedCommit,
        lastSyncedAt: repo.lastSyncedAt,
        lastSyncStatus: repo.lastSyncStatus,
        lastSyncError: repo.lastSyncError,
        lastSyncSummary: summaryRecord,
        createdAt: repo.createdAt,
        updatedAt: repo.updatedAt,
      })
      .onConflictDoUpdate({
        target: gitConnectionRepos.id,
        set: {
          cloneUrl: repo.cloneUrl,
          webUrl: repo.webUrl,
          defaultBranch: repo.defaultBranch,
          isPrivate: repo.isPrivate,
          enabled: repo.enabled,
          activationState: repo.activationState,
          pluginCount: repo.pluginCount,
          detectedManifestsJson,
          diagnosticsJson,
          lastEtag: repo.lastEtag,
          lastSyncedCommit: repo.lastSyncedCommit,
          lastSyncedAt: repo.lastSyncedAt,
          lastSyncStatus: repo.lastSyncStatus,
          lastSyncError: repo.lastSyncError,
          lastSyncSummary: summaryRecord,
          updatedAt: repo.updatedAt,
        },
      });
  }

  async deleteRepo(repoId: string): Promise<boolean> {
    const deleted = await this.tx
      .current()
      .delete(gitConnectionRepos)
      .where(eq(gitConnectionRepos.id, repoId))
      .returning({ id: gitConnectionRepos.id });
    return deleted.length > 0;
  }

  private static toRepo(row: typeof gitConnectionRepos.$inferSelect): GitConnectionRepo {
    const raw = (row.lastSyncSummary ?? {}) as Partial<GitRepoSyncSummary>;
    return GitConnectionRepo.reconstitute({
      id: row.id,
      connectionId: row.connectionId,
      repoFullName: row.repoFullName,
      cloneUrl: row.cloneUrl,
      webUrl: row.webUrl,
      defaultBranch: row.defaultBranch,
      isPrivate: row.isPrivate,
      enabled: row.enabled,
      activationState: row.activationState ?? (row.enabled ? "active" : "disabled"),
      pluginCount: Number(row.pluginCount ?? 0),
      detectedManifests: Array.isArray(row.detectedManifestsJson)
        ? (row.detectedManifestsJson as unknown as DetectedManifestEntry[])
        : [],
      diagnostics: Array.isArray(row.diagnosticsJson)
        ? (row.diagnosticsJson as unknown as PluginDiagnostic[])
        : [],
      lastEtag: row.lastEtag,
      lastSyncedCommit: row.lastSyncedCommit,
      lastSyncedAt: row.lastSyncedAt,
      lastSyncStatus: row.lastSyncStatus,
      lastSyncError: row.lastSyncError,
      lastSyncSummary: {
        skills: Number(raw.skills ?? 0),
        guides: Number(raw.guides ?? 0),
        apps: Number(raw.apps ?? 0),
        appsPendingInstall: Number(raw.appsPendingInstall ?? 0),
        appsPendingReapproval: Number(raw.appsPendingReapproval ?? 0),
        ontology: Number(raw.ontology ?? 0),
      },
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
