import { Inject, Injectable } from "@nestjs/common";
import { and, eq, isNull } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { feedSources } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { FeedSource } from "../domain/feed-source/feed-source";
import type { FeedSourceRepository } from "../domain/feed-source/feed-source.repository";

@Injectable()
export class DrizzleFeedSourceRepository implements FeedSourceRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findBySlug(slug: string): Promise<FeedSource | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(feedSources)
      .where(and(eq(feedSources.slug, slug.trim().toLowerCase()), isNull(feedSources.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? FeedSource.reconstitute(row) : null;
  }

  async save(source: FeedSource): Promise<void> {
    const paths = [...source.paths];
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
        enabled: source.enabled,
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
          enabled: source.enabled,
          lastSyncedCommit: source.lastSyncedCommit,
          lastSyncedAt: source.lastSyncedAt,
          lastSyncStatus: source.lastSyncStatus,
          lastSyncError: source.lastSyncError,
          updatedAt: source.updatedAt,
          deletedAt: source.deletedAt,
        },
      });
  }
}
