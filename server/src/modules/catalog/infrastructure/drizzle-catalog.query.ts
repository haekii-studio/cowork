import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { buildCursorSlice, decodeCursor, type CursorSlice } from "../../../shared/persistence/cursor";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { escapeLikePattern } from "../../../shared/persistence/escape-like";
import {
  catalogBundleMembers,
  catalogEntityRefs,
  catalogItems,
  catalogSkillFiles,
  feedSources,
  projectContextBindings,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { ExternalImpactAsset } from "../../ontology";
import type {
  CatalogItemDetail,
  CatalogItemSummary,
  CatalogItemType,
  CatalogSearchParams,
  CatalogSkillFileDetail,
} from "../catalog.facade";
import { CatalogItem } from "../domain/item/catalog-item";
import {
  ARTIFACT_BLOB_STORAGE_TOKEN,
  type ArtifactBlobStoragePort,
} from "../domain/storage/artifact-blob-storage.port";
import type { CatalogQuery, RawSkillFileResult } from "../application/catalog.query";
import type { FeedSourceView } from "../application/catalog.views";

@Injectable()
export class DrizzleCatalogQuery implements CatalogQuery {
  private static readonly SORT_KEY = "canonical_key_asc";

  constructor(
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(ARTIFACT_BLOB_STORAGE_TOKEN) private readonly blobStorage: ArtifactBlobStoragePort,
  ) {}

  async search(
    params: CatalogSearchParams,
    options?: { publicOnly?: boolean },
  ): Promise<CursorSlice<CatalogItemSummary>> {
    const size = Math.min(Math.max(1, params.size ?? 24), 100);
    const conditions = [isNull(catalogItems.deletedAt)];

    if (options?.publicOnly) {
      conditions.push(eq(catalogItems.visibility, "public"));
    } else if (params.visibility) {
      conditions.push(eq(catalogItems.visibility, params.visibility));
    }

    const scopedProjectIds = params.projectId
      ? [params.projectId]
      : params.allowedProjectIds !== undefined && params.allowedProjectIds !== null
        ? params.allowedProjectIds
        : null;
    if (scopedProjectIds !== null) {
      conditions.push(DrizzleCatalogQuery.buildProjectAccessCondition(scopedProjectIds));
    }

    if (params.itemType) {
      conditions.push(eq(catalogItems.itemType, params.itemType));
    }
    if (params.audience) {
      conditions.push(eq(catalogItems.audience, params.audience));
    }
    if (params.runtime) {
      conditions.push(eq(catalogItems.runtime, params.runtime));
    }
    if (params.compatibleWith) {
      conditions.push(inArray(catalogItems.runtime, [params.compatibleWith, "universal"]));
    }
    if (params.status) {
      conditions.push(eq(catalogItems.status, params.status));
    }
    if (params.tags && params.tags.length > 0) {
      conditions.push(sql`${catalogItems.tags} && ${params.tags}`);
    }
    if (params.q && params.q.trim().length > 0) {
      const pattern = `%${escapeLikePattern(params.q.trim())}%`;
      conditions.push(
        or(
          sql`${catalogItems.canonicalKey} ILIKE ${pattern} ESCAPE '\\'`,
          sql`${catalogItems.title} ILIKE ${pattern} ESCAPE '\\'`,
          sql`${catalogItems.description} ILIKE ${pattern} ESCAPE '\\'`,
          sql`${catalogItems.searchText} ILIKE ${pattern} ESCAPE '\\'`,
        )!,
      );
    }
    if (params.cursor) {
      const decoded = decodeCursor(params.cursor, DrizzleCatalogQuery.SORT_KEY);
      conditions.push(
        or(
          gt(catalogItems.canonicalKey, decoded.key),
          and(eq(catalogItems.canonicalKey, decoded.key), gt(catalogItems.id, decoded.id)),
        )!,
      );
    }

    const rows = await this.tx
      .current()
      .select()
      .from(catalogItems)
      .where(and(...conditions))
      .orderBy(asc(catalogItems.canonicalKey), asc(catalogItems.id))
      .limit(size + 1);

    const summaries = rows.map(this.toSummary);
    return buildCursorSlice(summaries, size, DrizzleCatalogQuery.SORT_KEY, (item) => ({
      key: item.canonicalKey,
      id: item.id,
    }));
  }

  async findDetailByCanonicalKey(
    canonicalKey: string,
    options?: { publicOnly?: boolean },
  ): Promise<CatalogItemDetail | null> {
    const conditions = [
      eq(catalogItems.canonicalKey, canonicalKey),
      isNull(catalogItems.deletedAt),
    ];
    if (options?.publicOnly) {
      conditions.push(eq(catalogItems.visibility, "public"));
    }

    const rows = await this.tx
      .current()
      .select()
      .from(catalogItems)
      .where(and(...conditions))
      .limit(1);
    const row = rows[0];
    if (!row) return null;

    const [refsRows, filesRows, memberRows] = await Promise.all([
      this.tx
        .current()
        .select({
          targetEntityKey: catalogEntityRefs.targetEntityKey,
          refField: catalogEntityRefs.refField,
        })
        .from(catalogEntityRefs)
        .where(eq(catalogEntityRefs.catalogItemId, row.id))
        .orderBy(asc(catalogEntityRefs.targetEntityKey)),
      this.tx
        .current()
        .select({
          relPath: catalogSkillFiles.relPath,
          contentHash: catalogSkillFiles.contentHash,
          blobSha256: catalogSkillFiles.blobSha256,
          mimeType: catalogSkillFiles.mimeType,
          sizeBytes: catalogSkillFiles.sizeBytes,
          isBinary: catalogSkillFiles.isBinary,
          executable: catalogSkillFiles.executable,
          lineCount: catalogSkillFiles.lineCount,
          updatedAt: catalogSkillFiles.updatedAt,
        })
        .from(catalogSkillFiles)
        .where(eq(catalogSkillFiles.catalogItemId, row.id))
        .orderBy(asc(catalogSkillFiles.relPath)),
      row.itemType === "bundle"
        ? this.tx
            .current()
            .select({ item: catalogItems })
            .from(catalogBundleMembers)
            .innerJoin(catalogItems, eq(catalogBundleMembers.memberItemId, catalogItems.id))
            .where(
              and(
                eq(catalogBundleMembers.bundleItemId, row.id),
                isNull(catalogItems.deletedAt),
              ),
            )
            .orderBy(asc(catalogItems.canonicalKey))
        : Promise.resolve([]),
    ]);

    return {
      ...this.toSummary(row),
      feedSourceId: row.feedSourceId,
      screenshots: row.screenshots,
      activation: row.activation,
      spec: row.spec,
      contentBody: row.contentBody,
      refs: refsRows,
      files: filesRows.map((f) => ({
        relPath: f.relPath,
        contentHash: f.contentHash,
        blobSha256: f.blobSha256,
        mimeType: f.mimeType,
        sizeBytes: f.sizeBytes,
        isBinary: f.isBinary,
        executable: f.executable,
        lineCount: f.lineCount,
        downloadUrl: DrizzleCatalogQuery.buildRawDownloadUrl(row.slug, f.relPath, row.itemType),
        updatedAt: f.updatedAt.toISOString(),
      })),
      bundleMembers: memberRows.map((m) => this.toSummary(m.item)),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async findSkillFile(
    slug: string,
    relPath: string,
    options?: { publicOnly?: boolean; itemType?: CatalogItemType },
  ): Promise<CatalogSkillFileDetail | null> {
    const normalizedPath = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
    const keyCondition = DrizzleCatalogQuery.buildSkillOwnerCondition(slug, options?.itemType);

    const conditions = [
      keyCondition,
      isNull(catalogItems.deletedAt),
      eq(catalogSkillFiles.relPath, normalizedPath),
    ];
    if (options?.publicOnly) {
      conditions.push(eq(catalogItems.visibility, "public"));
    }

    const rows = await this.tx
      .current()
      .select({
        slug: catalogItems.slug,
        itemType: catalogItems.itemType,
        relPath: catalogSkillFiles.relPath,
        content: catalogSkillFiles.content,
        contentHash: catalogSkillFiles.contentHash,
        blobSha256: catalogSkillFiles.blobSha256,
        mimeType: catalogSkillFiles.mimeType,
        sizeBytes: catalogSkillFiles.sizeBytes,
        isBinary: catalogSkillFiles.isBinary,
        executable: catalogSkillFiles.executable,
        lineCount: catalogSkillFiles.lineCount,
        updatedAt: catalogSkillFiles.updatedAt,
      })
      .from(catalogSkillFiles)
      .innerJoin(catalogItems, eq(catalogSkillFiles.catalogItemId, catalogItems.id))
      .where(and(...conditions))
      .orderBy(sql`CASE WHEN ${catalogItems.itemType} = 'app' THEN 0 ELSE 1 END`)
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    let textContent: string | null = null;
    if (!row.isBinary) {
      if (row.blobSha256) {
        const blob = await this.blobStorage.getBlob(row.blobSha256);
        textContent = blob ? blob.toString("utf8") : row.content;
      } else {
        textContent = row.content;
      }
    }

    return {
      relPath: row.relPath,
      content: textContent,
      contentHash: row.contentHash,
      blobSha256: row.blobSha256,
      mimeType: row.mimeType,
      sizeBytes:
        row.sizeBytes > 0 ? row.sizeBytes : Buffer.byteLength(textContent ?? row.content, "utf8"),
      isBinary: row.isBinary,
      executable: row.executable,
      lineCount: row.lineCount,
      downloadUrl: DrizzleCatalogQuery.buildRawDownloadUrl(row.slug, row.relPath, row.itemType),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async findSkillFileRaw(
    slug: string,
    relPath: string,
    options?: { publicOnly?: boolean; itemType?: CatalogItemType },
  ): Promise<RawSkillFileResult | null> {
    const normalizedPath = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
    const keyCondition = DrizzleCatalogQuery.buildSkillOwnerCondition(slug, options?.itemType);

    const conditions = [
      keyCondition,
      isNull(catalogItems.deletedAt),
      eq(catalogSkillFiles.relPath, normalizedPath),
    ];
    if (options?.publicOnly) {
      conditions.push(eq(catalogItems.visibility, "public"));
    }

    const rows = await this.tx
      .current()
      .select({
        relPath: catalogSkillFiles.relPath,
        content: catalogSkillFiles.content,
        contentHash: catalogSkillFiles.contentHash,
        blobSha256: catalogSkillFiles.blobSha256,
        mimeType: catalogSkillFiles.mimeType,
        sizeBytes: catalogSkillFiles.sizeBytes,
        isBinary: catalogSkillFiles.isBinary,
      })
      .from(catalogSkillFiles)
      .innerJoin(catalogItems, eq(catalogSkillFiles.catalogItemId, catalogItems.id))
      .where(and(...conditions))
      .orderBy(sql`CASE WHEN ${catalogItems.itemType} = 'app' THEN 0 ELSE 1 END`)
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    let buffer: Buffer;
    if (row.blobSha256) {
      const loaded = await this.blobStorage.getBlob(row.blobSha256);
      if (loaded) {
        buffer = loaded;
      } else if (!row.isBinary && row.content.length > 0) {
        buffer = Buffer.from(row.content, "utf8");
      } else {
        return null;
      }
    } else {
      buffer = Buffer.from(row.content, "utf8");
    }

    return {
      relPath: row.relPath,
      mimeType: row.mimeType,
      sizeBytes: buffer.length,
      isBinary: row.isBinary,
      contentHash: row.contentHash,
      buffer,
    };
  }

  async listItemIdsWithSkillFiles(): Promise<string[]> {
    const rows = await this.tx
      .current()
      .selectDistinct({ catalogItemId: catalogSkillFiles.catalogItemId })
      .from(catalogSkillFiles);
    return rows.map((r) => r.catalogItemId);
  }

  async listActiveBundleMemberships(): Promise<
    Array<{ bundleItemId: string; memberItemId: string }>
  > {
    // 소프트 삭제된 번들이 하위 스킬·가이드를 목록에서 영구히 숨기지 않도록 활성 번들·구성품만 집계합니다.
    const bundleItem = alias(catalogItems, "bundle_item");
    const memberItem = alias(catalogItems, "member_item");
    return this.tx
      .current()
      .select({
        bundleItemId: catalogBundleMembers.bundleItemId,
        memberItemId: catalogBundleMembers.memberItemId,
      })
      .from(catalogBundleMembers)
      .innerJoin(
        bundleItem,
        and(
          eq(catalogBundleMembers.bundleItemId, bundleItem.id),
          eq(bundleItem.itemType, "bundle"),
          isNull(bundleItem.deletedAt),
        ),
      )
      .innerJoin(
        memberItem,
        and(eq(catalogBundleMembers.memberItemId, memberItem.id), isNull(memberItem.deletedAt)),
      );
  }

  async listApprovedMcps(options?: { publicOnly?: boolean }): Promise<CatalogItemDetail[]> {
    const conditions = [
      eq(catalogItems.itemType, "mcp"),
      eq(catalogItems.status, "verified"),
      isNull(catalogItems.deletedAt),
    ];
    if (options?.publicOnly) {
      conditions.push(eq(catalogItems.visibility, "public"));
    }

    const rows = await this.tx
      .current()
      .select()
      .from(catalogItems)
      .where(and(...conditions))
      .orderBy(asc(catalogItems.canonicalKey));

    const itemIds = rows.map((r) => r.id);
    const refsRows =
      itemIds.length > 0
        ? await this.tx
            .current()
            .select()
            .from(catalogEntityRefs)
            .where(inArray(catalogEntityRefs.catalogItemId, itemIds))
        : [];

    const refsByItem = new Map<string, Array<{ targetEntityKey: string; refField: string }>>();
    for (const ref of refsRows) {
      const list = refsByItem.get(ref.catalogItemId) ?? [];
      list.push({ targetEntityKey: ref.targetEntityKey, refField: ref.refField });
      refsByItem.set(ref.catalogItemId, list);
    }

    return rows.map((row) => ({
      ...this.toSummary(row),
      feedSourceId: row.feedSourceId,
      screenshots: row.screenshots,
      activation: row.activation,
      spec: row.spec,
      contentBody: row.contentBody,
      refs: refsByItem.get(row.id) ?? [],
      files: [],
      bundleMembers: [],
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async listBundles(options?: { publicOnly?: boolean }): Promise<CatalogItemSummary[]> {
    const conditions = [
      eq(catalogItems.itemType, "bundle"),
      isNull(catalogItems.deletedAt),
    ];
    if (options?.publicOnly) {
      conditions.push(eq(catalogItems.visibility, "public"));
    }

    const rows = await this.tx
      .current()
      .select()
      .from(catalogItems)
      .where(and(...conditions))
      .orderBy(asc(catalogItems.canonicalKey));

    return rows.map(this.toSummary);
  }

  async listSkillDescriptions(): Promise<Array<{ slug: string; description: string }>> {
    return this.tx
      .current()
      .select({ slug: catalogItems.slug, description: catalogItems.description })
      .from(catalogItems)
      .where(and(eq(catalogItems.itemType, "skill"), isNull(catalogItems.deletedAt)));
  }

  async listPublicVerifiedSkills(): Promise<CatalogItemSummary[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(catalogItems)
      .where(
        and(
          eq(catalogItems.itemType, "skill"),
          eq(catalogItems.visibility, "public"),
          eq(catalogItems.status, "verified"),
          isNull(catalogItems.deletedAt),
        ),
      )
      .orderBy(asc(catalogItems.slug));
    return rows.map(this.toSummary);
  }

  async listFeedSources(): Promise<FeedSourceView[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(feedSources)
      .where(isNull(feedSources.deletedAt))
      .orderBy(asc(feedSources.slug));
    return rows.map(this.toFeedView);
  }

  async findFeedSourceBySlug(slug: string): Promise<FeedSourceView | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(feedSources)
      .where(and(eq(feedSources.slug, slug.trim().toLowerCase()), isNull(feedSources.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? this.toFeedView(row) : null;
  }

  async findImpactedAssetsByLayer1Keys(
    layer1Keys: ReadonlyArray<string>,
  ): Promise<ExternalImpactAsset[]> {
    const uniqueKeys = [...new Set(layer1Keys.filter(Boolean))];
    if (uniqueKeys.length === 0) return [];

    // 1. 레이어 1을 직접 참조하는 스킬·MCP·번들
    const directRefs = await this.tx
      .current()
      .select({
        itemId: catalogItems.id,
        itemType: catalogItems.itemType,
        canonicalKey: catalogItems.canonicalKey,
        title: catalogItems.title,
        targetEntityKey: catalogEntityRefs.targetEntityKey,
        refField: catalogEntityRefs.refField,
      })
      .from(catalogEntityRefs)
      .innerJoin(catalogItems, eq(catalogEntityRefs.catalogItemId, catalogItems.id))
      .where(
        and(
          inArray(catalogEntityRefs.targetEntityKey, uniqueKeys),
          isNull(catalogItems.deletedAt),
        ),
      );

    // 2. 레이어 1 제품(product.*)을 참조하는 피드 소스
    const feedRows = await this.tx
      .current()
      .select({
        slug: feedSources.slug,
        name: feedSources.name,
        productEntityKey: feedSources.productEntityKey,
      })
      .from(feedSources)
      .where(
        and(
          inArray(feedSources.productEntityKey, uniqueKeys),
          isNull(feedSources.deletedAt),
        ),
      );

    const assets: ExternalImpactAsset[] = [];
    const seen = new Set<string>();

    for (const ref of directRefs) {
      const dedupe = `${ref.canonicalKey}|${ref.targetEntityKey}|${ref.refField}`;
      if (!seen.has(dedupe)) {
        seen.add(dedupe);
        assets.push({
          assetType: ref.itemType,
          canonicalKey: ref.canonicalKey,
          title: ref.title,
          refField: ref.refField,
          viaEntityKey: ref.targetEntityKey,
          depth: 1,
        });
      }
    }

    for (const feed of feedRows) {
      if (!feed.productEntityKey) continue;
      assets.push({
        assetType: "feed_source",
        canonicalKey: `source.${feed.slug}`,
        title: feed.name,
        refField: "product_entity_key",
        viaEntityKey: feed.productEntityKey,
        depth: 1,
      });
    }

    // 3. 영향받는 스킬/MCP를 포함하는 번들 연쇄 추적
    const impactedItemIds = [...new Set(directRefs.map((r) => r.itemId))];
    if (impactedItemIds.length > 0) {
      const bundleRows = await this.tx
        .current()
        .select({
          canonicalKey: catalogItems.canonicalKey,
          title: catalogItems.title,
          memberId: catalogBundleMembers.memberItemId,
        })
        .from(catalogBundleMembers)
        .innerJoin(catalogItems, eq(catalogBundleMembers.bundleItemId, catalogItems.id))
        .where(
          and(
            inArray(catalogBundleMembers.memberItemId, impactedItemIds),
            isNull(catalogItems.deletedAt),
          ),
        );

      const memberToKey = new Map(directRefs.map((r) => [r.itemId, r.canonicalKey]));
      for (const b of bundleRows) {
        const via = memberToKey.get(b.memberId) ?? "member";
        const dedupe = `${b.canonicalKey}|${via}`;
        if (!seen.has(dedupe)) {
          seen.add(dedupe);
          assets.push({
            assetType: "bundle",
            canonicalKey: b.canonicalKey,
            title: b.title,
            refField: "bundle_members",
            viaEntityKey: via,
            depth: 2,
          });
        }
      }
    }

    return assets.sort((a, b) => a.depth - b.depth || a.canonicalKey.localeCompare(b.canonicalKey));
  }

  private toSummary(row: typeof catalogItems.$inferSelect): CatalogItemSummary {
    return {
      id: row.id,
      itemType: row.itemType,
      slug: row.slug,
      canonicalKey: row.canonicalKey,
      title: row.title,
      description: row.description,
      visibility: row.visibility,
      origin: row.origin,
      sourceOrigin: row.sourceOrigin,
      sourceRepoId: row.sourceRepoId,
      sourcePath: row.sourcePath,
      audience: row.audience,
      runtime: row.runtime,
      autonomy: row.autonomy,
      tier: row.tier,
      status: row.status,
      version: row.version,
      iconUrl: row.iconUrl,
      homepageUrl: row.homepageUrl,
      screenshots: row.screenshots,
      tags: row.tags,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toFeedView(row: typeof feedSources.$inferSelect): FeedSourceView {
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      repoUrl: row.repoUrl,
      gitRef: row.gitRef,
      paths: row.paths,
      productEntityKey: row.productEntityKey,
      visibility: row.visibility,
      enabled: row.enabled,
      lastSyncedCommit: row.lastSyncedCommit,
      lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
      lastSyncStatus: row.lastSyncStatus,
      lastSyncError: row.lastSyncError,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private static buildProjectAccessCondition(scopedProjectIds: ReadonlyArray<string>) {
    // 특정 프로젝트에 채택된 비공개 자산은 타 프로젝트 토큰·조회 범위로 노출되지 않도록 격리합니다.
    if (scopedProjectIds.length === 0) {
      return eq(catalogItems.visibility, "public");
    }
    return or(
      eq(catalogItems.visibility, "public"),
      sql`NOT EXISTS (SELECT 1 FROM ${projectContextBindings} WHERE ${projectContextBindings.catalogItemId} = ${catalogItems.id})`,
      sql`EXISTS (SELECT 1 FROM ${projectContextBindings} WHERE ${projectContextBindings.catalogItemId} = ${catalogItems.id} AND ${inArray(projectContextBindings.projectId, [...scopedProjectIds])})`,
    )!;
  }

  private static buildSkillOwnerCondition(rawSlug: string, itemType?: CatalogItemType) {
    const trimmed = rawSlug.trim().toLowerCase();
    const normalized = trimmed.startsWith("rule.") ? `guide.${trimmed.slice(5)}` : trimmed;
    if (itemType) {
      const cleanSlug = normalized.replace(/^(app|skill|guide)\./, "");
      return eq(catalogItems.canonicalKey, CatalogItem.buildCanonicalKey(itemType, cleanSlug));
    }
    if (
      normalized.startsWith("app.") ||
      normalized.startsWith("skill.") ||
      normalized.startsWith("guide.")
    ) {
      return eq(catalogItems.canonicalKey, normalized);
    }
    return inArray(catalogItems.canonicalKey, [
      CatalogItem.buildCanonicalKey("app", normalized),
      CatalogItem.buildCanonicalKey("skill", normalized),
    ]);
  }

  private static buildRawDownloadUrl(
    slug: string,
    relPath: string,
    itemType?: CatalogItemType,
  ): string {
    const base = `/api/v1/catalog/skills/${encodeURIComponent(slug)}/file/raw?path=${encodeURIComponent(relPath)}`;
    return itemType === "app" ? `${base}&itemType=app` : base;
  }
}
