import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import {
  catalogBundleMembers,
  catalogEntityRefs,
  catalogItems,
  catalogSkillFiles,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { CatalogItem } from "../domain/item/catalog-item";
import type {
  CatalogItemRepository,
  EntityRefInput,
  SkillFileInput,
} from "../domain/item/catalog-item.repository";
import type { PluginDiagnostic } from "../domain/git-connection/plugin-diagnostic";

@Injectable()
export class DrizzleCatalogItemRepository implements CatalogItemRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findByCanonicalKey(canonicalKey: string): Promise<CatalogItem | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(catalogItems)
      .where(and(eq(catalogItems.canonicalKey, canonicalKey), isNull(catalogItems.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? DrizzleCatalogItemRepository.toDomain(row) : null;
  }

  async findById(id: string): Promise<CatalogItem | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(catalogItems)
      .where(and(eq(catalogItems.id, id), isNull(catalogItems.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? DrizzleCatalogItemRepository.toDomain(row) : null;
  }

  async findIdMapByCanonicalKeys(keys: ReadonlyArray<string>): Promise<Map<string, string>> {
    const unique = [...new Set(keys.filter(Boolean))];
    if (unique.length === 0) return new Map();

    const rows = await this.tx
      .current()
      .select({ id: catalogItems.id, canonicalKey: catalogItems.canonicalKey })
      .from(catalogItems)
      .where(and(inArray(catalogItems.canonicalKey, unique), isNull(catalogItems.deletedAt)));

    const map = new Map<string, string>();
    for (const row of rows) {
      map.set(row.canonicalKey, row.id);
    }
    return map;
  }

  async listAllActive(): Promise<CatalogItem[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(catalogItems)
      .where(isNull(catalogItems.deletedAt))
      .orderBy(asc(catalogItems.title), asc(catalogItems.canonicalKey));
    return rows.map((row) => DrizzleCatalogItemRepository.toDomain(row));
  }

  async listActiveBySlug(slug: string): Promise<CatalogItem[]> {
    const normalizedSlug = slug.trim().toLowerCase();
    const rows = await this.tx
      .current()
      .select()
      .from(catalogItems)
      .where(and(eq(catalogItems.slug, normalizedSlug), isNull(catalogItems.deletedAt)));
    return rows.map((row) => DrizzleCatalogItemRepository.toDomain(row));
  }

  async listBySourceRepoId(sourceRepoId: string): Promise<CatalogItem[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(catalogItems)
      .where(and(eq(catalogItems.sourceRepoId, sourceRepoId), isNull(catalogItems.deletedAt)));
    return rows.map((row) => DrizzleCatalogItemRepository.toDomain(row));
  }

  async save(item: CatalogItem): Promise<void> {
    const screenshots = [...item.screenshots];
    const tags = [...item.tags];
    const activation = structuredClone(item.activation) as Record<string, unknown>;
    const spec = structuredClone(item.spec) as Record<string, unknown>;
    const sourceDiagnosticsJson = item.sourceDiagnostics.map((d) => ({
      ...d,
    })) as Array<Record<string, unknown>>;

    await this.tx
      .current()
      .insert(catalogItems)
      .values({
        id: item.id,
        itemType: item.itemType,
        slug: item.slug,
        canonicalKey: item.canonicalKey,
        title: item.title,
        description: item.description,
        visibility: item.visibility,
        origin: item.origin,
        feedSourceId: item.feedSourceId,
        sourceRepoId: item.sourceRepoId,
        sourcePath: item.sourcePath,
        sourceCommitSha: item.sourceCommitSha,
        sourceLastSyncedAt: item.sourceLastSyncedAt,
        sourceDiagnosticsJson,
        sourceOrigin: item.sourceOrigin,
        pluginCategory: item.pluginCategory,
        isFeatured: item.isFeatured,
        contextTokenEstimate: item.contextTokenEstimate,
        audience: item.audience,
        runtime: item.runtime,
        autonomy: item.autonomy,
        tier: item.tier,
        status: item.status,
        version: item.version,
        iconUrl: item.iconUrl,
        homepageUrl: item.homepageUrl,
        screenshots,
        activation,
        tags,
        spec,
        contentBody: item.contentBody,
        contentHash: item.contentHash,
        searchText: item.searchText,
        createdBy: item.createdBy,
        updatedBy: item.updatedBy,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        deletedAt: item.deletedAt,
      })
      .onConflictDoUpdate({
        target: catalogItems.id,
        set: {
          title: item.title,
          description: item.description,
          visibility: item.visibility,
          origin: item.origin,
          feedSourceId: item.feedSourceId,
          sourceRepoId: item.sourceRepoId,
          sourcePath: item.sourcePath,
          sourceCommitSha: item.sourceCommitSha,
          sourceLastSyncedAt: item.sourceLastSyncedAt,
          sourceDiagnosticsJson,
          sourceOrigin: item.sourceOrigin,
          pluginCategory: item.pluginCategory,
          isFeatured: item.isFeatured,
          contextTokenEstimate: item.contextTokenEstimate,
          audience: item.audience,
          runtime: item.runtime,
          autonomy: item.autonomy,
          tier: item.tier,
          status: item.status,
          version: item.version,
          iconUrl: item.iconUrl,
          homepageUrl: item.homepageUrl,
          screenshots,
          activation,
          tags,
          spec,
          contentBody: item.contentBody,
          contentHash: item.contentHash,
          searchText: item.searchText,
          updatedBy: item.updatedBy,
          updatedAt: item.updatedAt,
          deletedAt: item.deletedAt,
        },
      });
  }

  async replaceSkillFiles(
    catalogItemId: string,
    files: ReadonlyArray<SkillFileInput>,
    now: Date,
  ): Promise<void> {
    await this.tx
      .current()
      .delete(catalogSkillFiles)
      .where(eq(catalogSkillFiles.catalogItemId, catalogItemId));

    if (files.length === 0) return;

    await this.tx.current().insert(catalogSkillFiles).values(
      files.map((f) => ({
        id: crypto.randomUUID(),
        catalogItemId,
        relPath: f.relPath,
        content: f.content,
        contentHash: f.contentHash,
        blobSha256: f.blobSha256,
        mimeType: f.mimeType,
        sizeBytes: f.sizeBytes,
        isBinary: f.isBinary,
        executable: f.executable,
        lineCount: f.lineCount,
        updatedAt: now,
      })),
    );
  }

  async upsertSkillFile(catalogItemId: string, file: SkillFileInput, now: Date): Promise<void> {
    await this.tx
      .current()
      .insert(catalogSkillFiles)
      .values({
        id: crypto.randomUUID(),
        catalogItemId,
        relPath: file.relPath,
        content: file.content,
        contentHash: file.contentHash,
        blobSha256: file.blobSha256,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        isBinary: file.isBinary,
        executable: file.executable,
        lineCount: file.lineCount,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [catalogSkillFiles.catalogItemId, catalogSkillFiles.relPath],
        set: {
          content: file.content,
          contentHash: file.contentHash,
          blobSha256: file.blobSha256,
          mimeType: file.mimeType,
          sizeBytes: file.sizeBytes,
          isBinary: file.isBinary,
          executable: file.executable,
          lineCount: file.lineCount,
          updatedAt: now,
        },
      });
  }

  async deleteSkillFile(catalogItemId: string, relPath: string): Promise<boolean> {
    const deleted = await this.tx
      .current()
      .delete(catalogSkillFiles)
      .where(
        and(
          eq(catalogSkillFiles.catalogItemId, catalogItemId),
          eq(catalogSkillFiles.relPath, relPath),
        ),
      )
      .returning({ id: catalogSkillFiles.id });
    return deleted.length > 0;
  }

  async replaceEntityRefs(
    catalogItemId: string,
    refs: ReadonlyArray<EntityRefInput>,
    now: Date,
  ): Promise<void> {
    await this.tx
      .current()
      .delete(catalogEntityRefs)
      .where(eq(catalogEntityRefs.catalogItemId, catalogItemId));

    if (refs.length === 0) return;

    await this.tx
      .current()
      .insert(catalogEntityRefs)
      .values(
        refs.map((r) => ({
          id: crypto.randomUUID(),
          catalogItemId,
          targetEntityKey: r.targetEntityKey,
          refField: r.refField,
          createdAt: now,
        })),
      )
      .onConflictDoNothing();
  }

  async replaceBundleMembers(
    bundleItemId: string,
    memberItemIds: ReadonlyArray<string>,
  ): Promise<void> {
    await this.tx
      .current()
      .delete(catalogBundleMembers)
      .where(eq(catalogBundleMembers.bundleItemId, bundleItemId));

    if (memberItemIds.length === 0) return;

    await this.tx
      .current()
      .insert(catalogBundleMembers)
      .values(memberItemIds.map((memberItemId) => ({ bundleItemId, memberItemId })))
      .onConflictDoNothing();
  }

  static toDomain(row: typeof catalogItems.$inferSelect): CatalogItem {
    return CatalogItem.reconstitute({
      ...row,
      sourceCommitSha: row.sourceCommitSha ?? null,
      sourceLastSyncedAt: row.sourceLastSyncedAt ?? null,
      sourceDiagnostics: Array.isArray(row.sourceDiagnosticsJson)
        ? (row.sourceDiagnosticsJson as unknown as PluginDiagnostic[])
        : [],
    });
  }
}
