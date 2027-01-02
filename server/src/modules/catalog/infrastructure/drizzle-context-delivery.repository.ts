import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, ne } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import {
  catalogItemRevisions,
  catalogProposals,
  projectContextBindings,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { CatalogItemRevision } from "../domain/delivery/catalog-item-revision";
import { CatalogProposal } from "../domain/delivery/catalog-proposal";
import type { ContextDeliveryRepository } from "../domain/delivery/context-delivery.repository";
import { ProjectContextBinding } from "../domain/delivery/project-context-binding";

@Injectable()
export class DrizzleContextDeliveryRepository implements ContextDeliveryRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async saveRevision(revision: CatalogItemRevision): Promise<void> {
    await this.tx
      .current()
      .insert(catalogItemRevisions)
      .values({
        id: revision.id,
        catalogItemId: revision.catalogItemId,
        version: revision.version,
        contentHash: revision.contentHash,
        contentBody: revision.contentBody,
        filesJson: [...revision.filesJson],
        changelog: revision.changelog,
        createdBy: revision.createdBy,
        createdAt: revision.createdAt,
      })
      .onConflictDoUpdate({
        target: [catalogItemRevisions.catalogItemId, catalogItemRevisions.version],
        set: {
          contentHash: revision.contentHash,
          contentBody: revision.contentBody,
          filesJson: [...revision.filesJson],
          changelog: revision.changelog,
          createdBy: revision.createdBy,
        },
      });
  }

  async findRevision(catalogItemId: string, version: string): Promise<CatalogItemRevision | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(catalogItemRevisions)
      .where(
        and(
          eq(catalogItemRevisions.catalogItemId, catalogItemId),
          eq(catalogItemRevisions.version, version),
        ),
      )
      .limit(1);

    const row = rows[0];
    if (!row) return null;
    return CatalogItemRevision.reconstitute({
      id: row.id,
      catalogItemId: row.catalogItemId,
      version: row.version,
      contentHash: row.contentHash,
      contentBody: row.contentBody,
      filesJson: row.filesJson,
      changelog: row.changelog,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
    });
  }

  async findRevisionByNo(
    catalogItemId: string,
    revisionNo: number,
  ): Promise<CatalogItemRevision | null> {
    if (!Number.isInteger(revisionNo) || revisionNo < 1) {
      return null;
    }
    const rows = await this.tx
      .current()
      .select()
      .from(catalogItemRevisions)
      .where(eq(catalogItemRevisions.catalogItemId, catalogItemId))
      .orderBy(asc(catalogItemRevisions.createdAt), asc(catalogItemRevisions.id))
      .offset(revisionNo - 1)
      .limit(1);

    const row = rows[0];
    if (!row) return null;
    return CatalogItemRevision.reconstitute({
      id: row.id,
      catalogItemId: row.catalogItemId,
      version: row.version,
      contentHash: row.contentHash,
      contentBody: row.contentBody,
      filesJson: row.filesJson,
      changelog: row.changelog,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
    });
  }

  async findRevisionNoByVersion(
    catalogItemId: string,
    version: string,
  ): Promise<number | null> {
    const rows = await this.tx
      .current()
      .select({ version: catalogItemRevisions.version })
      .from(catalogItemRevisions)
      .where(eq(catalogItemRevisions.catalogItemId, catalogItemId))
      .orderBy(asc(catalogItemRevisions.createdAt), asc(catalogItemRevisions.id));

    const idx = rows.findIndex((row) => row.version === version);
    return idx >= 0 ? idx + 1 : null;
  }

  async listRevisionVersions(catalogItemId: string): Promise<string[]> {
    const rows = await this.tx
      .current()
      .select({ version: catalogItemRevisions.version })
      .from(catalogItemRevisions)
      .where(eq(catalogItemRevisions.catalogItemId, catalogItemId));

    return rows.map((row) => row.version);
  }

  async findBinding(
    projectId: string,
    catalogItemId: string,
  ): Promise<ProjectContextBinding | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(projectContextBindings)
      .where(
        and(
          eq(projectContextBindings.projectId, projectId),
          eq(projectContextBindings.catalogItemId, catalogItemId),
        ),
      )
      .limit(1);

    const row = rows[0];
    if (!row) return null;
    return ProjectContextBinding.reconstitute({
      id: row.id,
      projectId: row.projectId,
      catalogItemId: row.catalogItemId,
      targetPath: row.targetPath,
      lockedVersion: row.lockedVersion,
      baseHash: row.baseHash,
      lastObservedHash: row.lastObservedHash,
      mode: row.mode,
      frozenReason: row.frozenReason,
      driftStatus: row.driftStatus,
      lastSyncedAt: row.lastSyncedAt,
      lastCheckedAt: row.lastCheckedAt,
      updatedAt: row.updatedAt,
    });
  }

  async saveBinding(binding: ProjectContextBinding): Promise<void> {
    await this.tx
      .current()
      .insert(projectContextBindings)
      .values({
        id: binding.id,
        projectId: binding.projectId,
        catalogItemId: binding.catalogItemId,
        targetPath: binding.targetPath,
        lockedVersion: binding.lockedVersion,
        baseHash: binding.baseHash,
        lastObservedHash: binding.lastObservedHash,
        mode: binding.mode,
        frozenReason: binding.frozenReason,
        driftStatus: binding.driftStatus,
        lastSyncedAt: binding.lastSyncedAt,
        lastCheckedAt: binding.lastCheckedAt,
        updatedAt: binding.updatedAt,
      })
      .onConflictDoUpdate({
        target: [projectContextBindings.projectId, projectContextBindings.catalogItemId],
        set: {
          targetPath: binding.targetPath,
          lockedVersion: binding.lockedVersion,
          baseHash: binding.baseHash,
          lastObservedHash: binding.lastObservedHash,
          mode: binding.mode,
          frozenReason: binding.frozenReason,
          driftStatus: binding.driftStatus,
          lastSyncedAt: binding.lastSyncedAt,
          lastCheckedAt: binding.lastCheckedAt,
          updatedAt: binding.updatedAt,
        },
      });
  }

  async markTrackedBindingsOutdated(
    catalogItemId: string,
    latestVersion: string,
    now: Date,
  ): Promise<void> {
    await this.tx
      .current()
      .update(projectContextBindings)
      .set({
        driftStatus: "outdated",
        updatedAt: now,
      })
      .where(
        and(
          eq(projectContextBindings.catalogItemId, catalogItemId),
          eq(projectContextBindings.mode, "tracked"),
          ne(projectContextBindings.lockedVersion, latestVersion),
        ),
      );
  }

  async saveProposal(proposal: CatalogProposal): Promise<void> {
    await this.tx
      .current()
      .insert(catalogProposals)
      .values({
        id: proposal.id,
        targetItemId: proposal.targetItemId,
        sourceProjectId: proposal.sourceProjectId,
        baseVersion: proposal.baseVersion,
        proposedContentBody: proposal.proposedContentBody,
        proposedFilesJson: [...proposal.proposedFilesJson],
        summary: proposal.summary,
        status: proposal.status,
        publishedVersion: proposal.publishedVersion,
        reviewNote: proposal.reviewNote,
        proposedBy: proposal.proposedBy,
        reviewedBy: proposal.reviewedBy,
        reviewedAt: proposal.reviewedAt,
        createdAt: proposal.createdAt,
      })
      .onConflictDoUpdate({
        target: catalogProposals.id,
        set: {
          status: proposal.status,
          publishedVersion: proposal.publishedVersion,
          reviewNote: proposal.reviewNote,
          reviewedBy: proposal.reviewedBy,
          reviewedAt: proposal.reviewedAt,
        },
      });
  }

  async findProposalById(id: string): Promise<CatalogProposal | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(catalogProposals)
      .where(eq(catalogProposals.id, id))
      .limit(1);

    const row = rows[0];
    if (!row) return null;
    return CatalogProposal.reconstitute({
      id: row.id,
      targetItemId: row.targetItemId,
      sourceProjectId: row.sourceProjectId,
      baseVersion: row.baseVersion,
      proposedContentBody: row.proposedContentBody,
      proposedFilesJson: row.proposedFilesJson,
      summary: row.summary,
      status: row.status,
      publishedVersion: row.publishedVersion,
      reviewNote: row.reviewNote,
      proposedBy: row.proposedBy,
      reviewedBy: row.reviewedBy,
      reviewedAt: row.reviewedAt,
      createdAt: row.createdAt,
    });
  }
}
