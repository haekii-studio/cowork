import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, isNull } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { feedSources } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { FeedSource } from "../domain/feed-source/feed-source";
import type { FeedSourceRepository } from "../domain/feed-source/feed-source.repository";
import type { PluginDiagnostic } from "../domain/git-connection/plugin-diagnostic";

@Injectable()
export class DrizzleFeedSourceRepository implements FeedSourceRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findById(id: string): Promise<FeedSource | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(feedSources)
      .where(and(eq(feedSources.id, id), isNull(feedSources.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? DrizzleFeedSourceRepository.toDomain(row) : null;
  }

  async findBySlug(slug: string): Promise<FeedSource | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(feedSources)
      .where(and(eq(feedSources.slug, slug.trim().toLowerCase()), isNull(feedSources.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? DrizzleFeedSourceRepository.toDomain(row) : null;
  }

  async listAll(): Promise<FeedSource[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(feedSources)
      .where(isNull(feedSources.deletedAt))
      .orderBy(asc(feedSources.slug));
    return rows.map((row) => DrizzleFeedSourceRepository.toDomain(row));
  }

  async listAllEnabled(): Promise<FeedSource[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(feedSources)
      .where(and(isNull(feedSources.deletedAt), eq(feedSources.enabled, true)))
      .orderBy(asc(feedSources.slug));
    return rows.map((row) => DrizzleFeedSourceRepository.toDomain(row));
  }

  async save(source: FeedSource): Promise<void> {
    const paths = [...source.paths];
    const diagnosticsJson = source.diagnostics.map((d) => ({
      ...d,
    })) as Array<Record<string, unknown>>;
    const subscribedEntriesJson = source.subscribedEntries.map((entry) =>
      structuredClone(entry),
    ) as Array<Record<string, unknown>>;

    await this.tx
      .current()
      .insert(feedSources)
      .values({
        id: source.id,
        slug: source.slug,
        name: source.name,
        repoUrl: source.repoUrl,
        gitRef: source.gitRef,
        paths,
        productEntityKey: source.productEntityKey,
        visibility: source.visibility,
        sourceKind: source.sourceKind,
        enabled: source.enabled,
        lastEtag: source.lastEtag,
        pollIntervalSeconds: source.pollIntervalSeconds,
        diagnosticsJson,
        subscribedEntriesJson,
        lastSyncedCommit: source.lastSyncedCommit,
        lastSyncedAt: source.lastSyncedAt,
        lastSyncStatus: source.lastSyncStatus,
        lastSyncError: source.lastSyncError,
        createdAt: source.createdAt,
        updatedAt: source.updatedAt,
        deletedAt: source.deletedAt,
      })
      .onConflictDoUpdate({
        target: feedSources.id,
        set: {
          name: source.name,
          repoUrl: source.repoUrl,
          gitRef: source.gitRef,
          paths,
          productEntityKey: source.productEntityKey,
          visibility: source.visibility,
          sourceKind: source.sourceKind,
          enabled: source.enabled,
          lastEtag: source.lastEtag,
          pollIntervalSeconds: source.pollIntervalSeconds,
          diagnosticsJson,
          subscribedEntriesJson,
          lastSyncedCommit: source.lastSyncedCommit,
          lastSyncedAt: source.lastSyncedAt,
          lastSyncStatus: source.lastSyncStatus,
          lastSyncError: source.lastSyncError,
          updatedAt: source.updatedAt,
          deletedAt: source.deletedAt,
        },
      });
  }

  private static toDomain(row: typeof feedSources.$inferSelect): FeedSource {
    return FeedSource.reconstitute({
      ...row,
      sourceKind: row.sourceKind ?? "repo",
      lastEtag: row.lastEtag ?? null,
      pollIntervalSeconds: Number(row.pollIntervalSeconds ?? 300),
      diagnostics: Array.isArray(row.diagnosticsJson)
        ? (row.diagnosticsJson as unknown as PluginDiagnostic[])
        : [],
      subscribedEntries: Array.isArray(row.subscribedEntriesJson)
        ? (row.subscribedEntriesJson as Array<Record<string, unknown>>)
        : [],
    });
  }
}
