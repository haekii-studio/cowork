import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import {
  ontologyEntities,
  ontologyRelations,
  ontologyRevisions,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { OntologyNode } from "../domain/ontology-node";
import type {
  OntologyRepository,
  RevisionInsertInput,
  RevisionSnapshot,
} from "../domain/ontology.repository";

@Injectable()
export class DrizzleOntologyRepository implements OntologyRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findByKey(entityKey: string): Promise<OntologyNode | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(ontologyEntities)
      .where(and(eq(ontologyEntities.entityKey, entityKey.trim()), isNull(ontologyEntities.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? OntologyNode.reconstitute(row) : null;
  }

  async findById(id: string): Promise<OntologyNode | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(ontologyEntities)
      .where(and(eq(ontologyEntities.id, id), isNull(ontologyEntities.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? OntologyNode.reconstitute(row) : null;
  }

  async findIdMapByKeys(keys: ReadonlyArray<string>): Promise<Map<string, string>> {
    const unique = [...new Set(keys.filter((k) => k.length > 0))];
    if (unique.length === 0) {
      return new Map();
    }
    const rows = await this.tx
      .current()
      .select({ id: ontologyEntities.id, entityKey: ontologyEntities.entityKey })
      .from(ontologyEntities)
      .where(and(inArray(ontologyEntities.entityKey, unique), isNull(ontologyEntities.deletedAt)));

    const map = new Map<string, string>();
    for (const row of rows) {
      map.set(row.entityKey, row.id);
    }
    return map;
  }

  async save(node: OntologyNode): Promise<void> {
    const attrs = structuredClone(node.attributes as Record<string, unknown>);
    await this.tx
      .current()
      .insert(ontologyEntities)
      .values({
        id: node.id,
        entityKey: node.entityKey,
        namespace: node.namespace,
        domainGroup: node.domainGroup,
        title: node.title,
        summary: node.summary,
        status: node.status,
        attributes: attrs,
        searchText: node.searchText,
        currentRevisionNo: node.currentRevisionNo,
        validFrom: node.validFrom,
        validTo: node.validTo,
        pinned: node.pinned,
        sourceChannel: node.sourceChannel,
        createdBy: node.createdBy,
        updatedBy: node.updatedBy,
        createdAt: node.createdAt,
        updatedAt: node.updatedAt,
        deletedAt: node.deletedAt,
      })
      .onConflictDoUpdate({
        target: ontologyEntities.id,
        set: {
          title: node.title,
          summary: node.summary,
          status: node.status,
          attributes: attrs,
          searchText: node.searchText,
          currentRevisionNo: node.currentRevisionNo,
          validFrom: node.validFrom,
          validTo: node.validTo,
          pinned: node.pinned,
          sourceChannel: node.sourceChannel,
          updatedBy: node.updatedBy,
          updatedAt: node.updatedAt,
          deletedAt: node.deletedAt,
        },
      });
  }

  async replaceOutgoingRelations(
    fromEntityId: string,
    relations: ReadonlyArray<{ toEntityId: string; relationType: string; sourceField: string }>,
    now: Date,
  ): Promise<void> {
    await this.tx
      .current()
      .delete(ontologyRelations)
      .where(eq(ontologyRelations.fromEntityId, fromEntityId));

    if (relations.length === 0) {
      return;
    }

    await this.tx
      .current()
      .insert(ontologyRelations)
      .values(
        relations.map((rel) => ({
          id: crypto.randomUUID(),
          fromEntityId,
          toEntityId: rel.toEntityId,
          relationType: rel.relationType,
          sourceField: rel.sourceField,
          metadata: {},
          createdAt: now,
        })),
      )
      .onConflictDoNothing();
  }

  async appendRevision(revision: RevisionInsertInput): Promise<void> {
    await this.tx.current().insert(ontologyRevisions).values({
      id: revision.id,
      entityId: revision.entityId,
      revisionNo: revision.revisionNo,
      changeType: revision.changeType,
      statusSnapshot: revision.statusSnapshot,
      attributesSnapshot: structuredClone(revision.attributesSnapshot as Record<string, unknown>),
      diffSummary: revision.diffSummary,
      reason: revision.reason,
      actorId: revision.actorId,
      approvedBy: revision.approvedBy,
      approvedAt: revision.approvedAt,
      sourceChannel: revision.sourceChannel ?? "web",
      createdAt: revision.createdAt,
    });
  }

  async findRevision(entityId: string, revisionNo: number): Promise<RevisionSnapshot | null> {
    const rows = await this.tx
      .current()
      .select({
        revisionNo: ontologyRevisions.revisionNo,
        statusSnapshot: ontologyRevisions.statusSnapshot,
        attributesSnapshot: ontologyRevisions.attributesSnapshot,
      })
      .from(ontologyRevisions)
      .where(
        and(
          eq(ontologyRevisions.entityId, entityId),
          eq(ontologyRevisions.revisionNo, revisionNo),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  }
}
