import { Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import {
  catalogBundleMembers,
  catalogItemRevisions,
  catalogItems,
  catalogProposals,
  catalogSkillFiles,
  projectContextBindings,
  projects,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type {
  CatalogProposalDetailView,
  CatalogProposalSummaryView,
  CatalogRevisionView,
  ContextDeliveryQuery,
  DeliverableCatalogCandidate,
  ProjectContextBindingView,
} from "../application/delivery/context-delivery.query";
import type { CatalogProposalStatus } from "../catalog.facade";
import {
  evaluateDriftStatus,
  type ContextRevisionFile,
} from "../domain/delivery/context-delivery.policy";

@Injectable()
export class DrizzleContextDeliveryQuery implements ContextDeliveryQuery {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async listRevisions(catalogItemId: string): Promise<CatalogRevisionView[]> {
    // 기존 DB 스키마를 변경하지 않고 생성 시각 오름차순 기준 1-based 리비전 번호를 계산합니다.
    const rows = await this.tx
      .current()
      .select({
        id: catalogItemRevisions.id,
        catalogItemId: catalogItemRevisions.catalogItemId,
        revisionNo: sql<number>`row_number() over (order by ${catalogItemRevisions.createdAt} asc, ${catalogItemRevisions.id} asc)::int`,
        version: catalogItemRevisions.version,
        contentHash: catalogItemRevisions.contentHash,
        contentBody: catalogItemRevisions.contentBody,
        filesJson: catalogItemRevisions.filesJson,
        changelog: catalogItemRevisions.changelog,
        createdBy: catalogItemRevisions.createdBy,
        createdAt: catalogItemRevisions.createdAt,
      })
      .from(catalogItemRevisions)
      .where(eq(catalogItemRevisions.catalogItemId, catalogItemId))
      .orderBy(desc(catalogItemRevisions.createdAt), desc(catalogItemRevisions.id))
      .limit(50);

    return rows.map((row) => ({
      id: row.id,
      catalogItemId: row.catalogItemId,
      revisionNo: Number(row.revisionNo),
      version: row.version,
      contentHash: row.contentHash,
      contentBody: row.contentBody,
      files: row.filesJson,
      changelog: row.changelog,
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async findLatestRevision(catalogItemId: string): Promise<CatalogRevisionView | null> {
    const rows = await this.tx
      .current()
      .select({
        id: catalogItemRevisions.id,
        catalogItemId: catalogItemRevisions.catalogItemId,
        revisionNo: sql<number>`row_number() over (order by ${catalogItemRevisions.createdAt} asc, ${catalogItemRevisions.id} asc)::int`,
        version: catalogItemRevisions.version,
        contentHash: catalogItemRevisions.contentHash,
        contentBody: catalogItemRevisions.contentBody,
        filesJson: catalogItemRevisions.filesJson,
        changelog: catalogItemRevisions.changelog,
        createdBy: catalogItemRevisions.createdBy,
        createdAt: catalogItemRevisions.createdAt,
      })
      .from(catalogItemRevisions)
      .where(eq(catalogItemRevisions.catalogItemId, catalogItemId))
      .orderBy(desc(catalogItemRevisions.createdAt), desc(catalogItemRevisions.id))
      .limit(1);

    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      catalogItemId: row.catalogItemId,
      revisionNo: Number(row.revisionNo),
      version: row.version,
      contentHash: row.contentHash,
      contentBody: row.contentBody,
      files: row.filesJson,
      changelog: row.changelog,
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listProjectBindings(projectId: string): Promise<ProjectContextBindingView[]> {
    const rows = await this.tx
      .current()
      .select({
        id: projectContextBindings.id,
        projectId: projectContextBindings.projectId,
        catalogItemId: projectContextBindings.catalogItemId,
        targetPath: projectContextBindings.targetPath,
        lockedVersion: projectContextBindings.lockedVersion,
        baseHash: projectContextBindings.baseHash,
        lastObservedHash: projectContextBindings.lastObservedHash,
        mode: projectContextBindings.mode,
        frozenReason: projectContextBindings.frozenReason,
        lastSyncedAt: projectContextBindings.lastSyncedAt,
        lastCheckedAt: projectContextBindings.lastCheckedAt,
        updatedAt: projectContextBindings.updatedAt,
        canonicalKey: catalogItems.canonicalKey,
        itemType: catalogItems.itemType,
        slug: catalogItems.slug,
        title: catalogItems.title,
        latestVersion: catalogItems.version,
      })
      .from(projectContextBindings)
      .innerJoin(catalogItems, eq(projectContextBindings.catalogItemId, catalogItems.id))
      .where(
        and(eq(projectContextBindings.projectId, projectId), isNull(catalogItems.deletedAt)),
      )
      .orderBy(asc(catalogItems.itemType), asc(catalogItems.slug));

    return rows.map((row) => ({
      id: row.id,
      projectId: row.projectId,
      catalogItemId: row.catalogItemId,
      canonicalKey: row.canonicalKey,
      itemType: row.itemType,
      slug: row.slug,
      title: row.title,
      targetPath: row.targetPath,
      lockedVersion: row.lockedVersion,
      latestVersion: row.latestVersion,
      baseHash: row.baseHash,
      lastObservedHash: row.lastObservedHash,
      mode: row.mode,
      frozenReason: row.frozenReason,
      driftStatus: evaluateDriftStatus({
        mode: row.mode,
        lockedVersion: row.lockedVersion,
        latestVersion: row.latestVersion,
        baseHash: row.baseHash,
        observedHash: row.lastObservedHash,
      }),
      lastSyncedAt: row.lastSyncedAt.toISOString(),
      lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : null,
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async listProposals(status?: CatalogProposalStatus): Promise<CatalogProposalSummaryView[]> {
    // 제안 목록에 출처 프로젝트 식별자(slug/name)를 함께 표시하기 위해 읽기 전용 Query에서 projects를 최소 컬럼만 LEFT JOIN한다.
    const rows = await this.tx
      .current()
      .select({
        id: catalogProposals.id,
        targetItemId: catalogProposals.targetItemId,
        canonicalKey: catalogItems.canonicalKey,
        itemType: catalogItems.itemType,
        slug: catalogItems.slug,
        itemTitle: catalogItems.title,
        currentVersion: catalogItems.version,
        sourceProjectId: catalogProposals.sourceProjectId,
        sourceProjectSlug: projects.slug,
        sourceProjectName: projects.name,
        baseVersion: catalogProposals.baseVersion,
        summary: catalogProposals.summary,
        status: catalogProposals.status,
        publishedVersion: catalogProposals.publishedVersion,
        reviewNote: catalogProposals.reviewNote,
        proposedBy: catalogProposals.proposedBy,
        reviewedBy: catalogProposals.reviewedBy,
        reviewedAt: catalogProposals.reviewedAt,
        createdAt: catalogProposals.createdAt,
      })
      .from(catalogProposals)
      .innerJoin(catalogItems, eq(catalogProposals.targetItemId, catalogItems.id))
      .leftJoin(projects, eq(catalogProposals.sourceProjectId, projects.id))
      .where(status ? eq(catalogProposals.status, status) : undefined)
      .orderBy(desc(catalogProposals.createdAt))
      .limit(100);

    return rows.map((row) => ({
      id: row.id,
      targetItemId: row.targetItemId,
      canonicalKey: row.canonicalKey,
      itemType: row.itemType,
      slug: row.slug,
      itemTitle: row.itemTitle,
      currentVersion: row.currentVersion,
      sourceProjectId: row.sourceProjectId,
      sourceProjectSlug: row.sourceProjectSlug ?? null,
      sourceProjectName: row.sourceProjectName ?? null,
      baseVersion: row.baseVersion,
      summary: row.summary,
      status: row.status,
      publishedVersion: row.publishedVersion,
      reviewNote: row.reviewNote,
      proposedBy: row.proposedBy,
      reviewedBy: row.reviewedBy,
      reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async getProposalDetail(proposalId: string): Promise<CatalogProposalDetailView | null> {
    const rows = await this.tx
      .current()
      .select({
        id: catalogProposals.id,
        targetItemId: catalogProposals.targetItemId,
        canonicalKey: catalogItems.canonicalKey,
        itemType: catalogItems.itemType,
        slug: catalogItems.slug,
        itemTitle: catalogItems.title,
        currentVersion: catalogItems.version,
        currentContentBody: catalogItems.contentBody,
        sourceProjectId: catalogProposals.sourceProjectId,
        sourceProjectSlug: projects.slug,
        sourceProjectName: projects.name,
        baseVersion: catalogProposals.baseVersion,
        proposedContentBody: catalogProposals.proposedContentBody,
        proposedFilesJson: catalogProposals.proposedFilesJson,
        summary: catalogProposals.summary,
        status: catalogProposals.status,
        publishedVersion: catalogProposals.publishedVersion,
        reviewNote: catalogProposals.reviewNote,
        proposedBy: catalogProposals.proposedBy,
        reviewedBy: catalogProposals.reviewedBy,
        reviewedAt: catalogProposals.reviewedAt,
        createdAt: catalogProposals.createdAt,
      })
      .from(catalogProposals)
      .innerJoin(catalogItems, eq(catalogProposals.targetItemId, catalogItems.id))
      .leftJoin(projects, eq(catalogProposals.sourceProjectId, projects.id))
      .where(eq(catalogProposals.id, proposalId))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    const currentFiles = await this.listSkillFilesByItemId(row.targetItemId);
    return {
      id: row.id,
      targetItemId: row.targetItemId,
      canonicalKey: row.canonicalKey,
      itemType: row.itemType,
      slug: row.slug,
      itemTitle: row.itemTitle,
      currentVersion: row.currentVersion,
      sourceProjectId: row.sourceProjectId,
      sourceProjectSlug: row.sourceProjectSlug ?? null,
      sourceProjectName: row.sourceProjectName ?? null,
      baseVersion: row.baseVersion,
      summary: row.summary,
      status: row.status,
      publishedVersion: row.publishedVersion,
      reviewNote: row.reviewNote,
      proposedBy: row.proposedBy,
      reviewedBy: row.reviewedBy,
      reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      currentContentBody: row.currentContentBody,
      currentFiles,
      proposedContentBody: row.proposedContentBody,
      proposedFiles: row.proposedFilesJson,
    };
  }

  async listDeliverableCandidates(): Promise<DeliverableCatalogCandidate[]> {
    const rows = await this.tx
      .current()
      .select({
        id: catalogItems.id,
        itemType: catalogItems.itemType,
        runtime: catalogItems.runtime,
        slug: catalogItems.slug,
        canonicalKey: catalogItems.canonicalKey,
        title: catalogItems.title,
        description: catalogItems.description,
        version: catalogItems.version,
        tier: catalogItems.tier,
        tags: catalogItems.tags,
        activation: catalogItems.activation,
      })
      .from(catalogItems)
      .where(
        and(
          isNull(catalogItems.deletedAt),
          eq(catalogItems.status, "verified"),
          inArray(catalogItems.itemType, ["guide", "skill", "bundle"]),
          inArray(catalogItems.runtime, ["workspace", "universal"]),
        ),
      )
      .orderBy(asc(catalogItems.itemType), asc(catalogItems.slug));

    return rows.map((row) => ({
      id: row.id,
      itemType: row.itemType,
      runtime: row.runtime,
      slug: row.slug,
      canonicalKey: row.canonicalKey,
      title: row.title,
      description: row.description,
      version: row.version,
      tier: row.tier,
      tags: row.tags,
      activation: row.activation,
    }));
  }

  async listSkillFilesByItemId(catalogItemId: string): Promise<ContextRevisionFile[]> {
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
        executable: catalogSkillFiles.executable,
      })
      .from(catalogSkillFiles)
      .where(eq(catalogSkillFiles.catalogItemId, catalogItemId))
      .orderBy(asc(catalogSkillFiles.relPath));

    return rows.map((r) => ({
      relPath: r.relPath,
      contentHash: r.contentHash,
      blobSha256: r.blobSha256 ?? undefined,
      mimeType: r.mimeType,
      sizeBytes: r.sizeBytes,
      isBinary: r.isBinary,
      executable: r.executable,
      content: r.blobSha256 ? undefined : r.content,
    }));
  }

  async listBundleMemberKeys(bundleItemId: string): Promise<string[]> {
    const rows = await this.tx
      .current()
      .select({
        canonicalKey: catalogItems.canonicalKey,
      })
      .from(catalogBundleMembers)
      .innerJoin(catalogItems, eq(catalogBundleMembers.memberItemId, catalogItems.id))
      .where(
        and(eq(catalogBundleMembers.bundleItemId, bundleItemId), isNull(catalogItems.deletedAt)),
      );

    return rows.map((r) => r.canonicalKey);
  }
}
