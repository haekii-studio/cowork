import { Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { buildCursorSlice, decodeCursor, type CursorSlice } from "../../../shared/persistence/cursor";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { escapeLikePattern } from "../../../shared/persistence/escape-like";
import {
  kbConstraints,
  kbEntityTypes,
  kbProposals,
  kbRelationTypes,
  ontologyEntities,
  ontologyRelations,
  ontologyRevisions,
  users,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { OntologyQuery } from "../application/ontology.query";
import type { GlobalRevisionView, OntologyStatsView, RevisionView } from "../application/ontology.views";
import { parseIsoDateOrNull, type ReviewEntityRecord } from "../domain/ontology-temporal.policy";
import type { RelationEdgeDigest } from "../domain/schema/kb-constraint.policy";
import type {
  ImpactNode,
  KnowledgeActorSummary,
  KnowledgeProposalStatus,
  KnowledgeProposalView,
  KnowledgeSchemaView,
  OntologyDomainGroup,
  OntologyEntityDetail,
  OntologyEntitySummary,
  OntologyRelationEdge,
  OntologySearchParams,
  OntologyStatus,
  PinnedKnowledgeIndexItem,
} from "../ontology.facade";

@Injectable()
export class DrizzleOntologyQuery implements OntologyQuery {
  private static readonly SORT_KEY = "entity_key_asc";

  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  private static mapActor(row: {
    id: string | null;
    displayName: string | null;
    avatarUrl: string | null;
    avatarStyle: "3d" | "2d" | "pixel" | null;
    avatarMember: string | null;
    avatarBgColor: string | null;
  }): KnowledgeActorSummary | null {
    if (!row.id || !row.displayName) return null;
    return {
      id: row.id,
      displayName: row.displayName,
      avatarUrl: row.avatarUrl,
      avatarStyle: row.avatarStyle ?? "3d",
      avatarMember: row.avatarMember,
      avatarBgColor: row.avatarBgColor,
    };
  }

  async search(params: OntologySearchParams): Promise<CursorSlice<OntologyEntitySummary>> {
    const size = Math.min(Math.max(1, params.size ?? 25), 100);
    const asOfDate = parseIsoDateOrNull(params.asOf);
    const conditions = [isNull(ontologyEntities.deletedAt)];

    if (params.namespace) {
      conditions.push(eq(ontologyEntities.namespace, params.namespace));
    }
    if (params.domainGroup) {
      conditions.push(eq(ontologyEntities.domainGroup, params.domainGroup));
    }
    if (params.status) {
      conditions.push(eq(ontologyEntities.status, params.status));
    }
    if (params.pinned !== undefined) {
      conditions.push(eq(ontologyEntities.pinned, params.pinned));
    }

    if (asOfDate) {
      const validity = params.validity;
      if (validity === "scheduled") {
        conditions.push(isNotNull(ontologyEntities.validFrom));
        conditions.push(gt(ontologyEntities.validFrom, asOfDate));
      } else if (validity === "expired") {
        conditions.push(isNotNull(ontologyEntities.validTo));
        conditions.push(lt(ontologyEntities.validTo, asOfDate));
      } else if (validity === "active") {
        conditions.push(
          or(isNull(ontologyEntities.validFrom), lte(ontologyEntities.validFrom, asOfDate))!,
        );
        conditions.push(
          or(isNull(ontologyEntities.validTo), gte(ontologyEntities.validTo, asOfDate))!,
        );
      } else if (validity !== "all") {
        if (!params.includeScheduled) {
          conditions.push(
            or(isNull(ontologyEntities.validFrom), lte(ontologyEntities.validFrom, asOfDate))!,
          );
        }
        if (!params.includeExpired) {
          conditions.push(
            or(isNull(ontologyEntities.validTo), gte(ontologyEntities.validTo, asOfDate))!,
          );
        }
      }
    }

    if (params.q && params.q.trim().length > 0) {
      const pattern = `%${escapeLikePattern(params.q.trim())}%`;
      conditions.push(
        or(
          sql`${ontologyEntities.entityKey} ILIKE ${pattern} ESCAPE '\\'`,
          sql`${ontologyEntities.title} ILIKE ${pattern} ESCAPE '\\'`,
          sql`${ontologyEntities.searchText} ILIKE ${pattern} ESCAPE '\\'`,
        )!,
      );
    }
    if (params.cursor) {
      const decoded = decodeCursor(params.cursor, DrizzleOntologyQuery.SORT_KEY);
      conditions.push(
        or(
          gt(ontologyEntities.entityKey, decoded.key),
          and(
            eq(ontologyEntities.entityKey, decoded.key),
            gt(ontologyEntities.id, decoded.id),
          ),
        )!,
      );
    }

    // 작성자·수정자 프로필 표시를 위한 읽기 전용 users 테이블 LEFT JOIN (ADR-0024)
    const creator = alias(users, "kb_creator");
    const updater = alias(users, "kb_updater");

    const rows = await this.tx
      .current()
      .select({
        id: ontologyEntities.id,
        entityKey: ontologyEntities.entityKey,
        namespace: ontologyEntities.namespace,
        domainGroup: ontologyEntities.domainGroup,
        title: ontologyEntities.title,
        summary: ontologyEntities.summary,
        status: ontologyEntities.status,
        pinned: ontologyEntities.pinned,
        validFrom: ontologyEntities.validFrom,
        validTo: ontologyEntities.validTo,
        currentRevisionNo: ontologyEntities.currentRevisionNo,
        sourceChannel: ontologyEntities.sourceChannel,
        updatedAt: ontologyEntities.updatedAt,
        creatorId: creator.id,
        creatorName: creator.displayName,
        creatorAvatarUrl: creator.avatarUrl,
        creatorAvatarStyle: creator.avatarStyle,
        creatorAvatarMember: creator.avatarMember,
        creatorAvatarBgColor: creator.avatarBgColor,
        updaterId: updater.id,
        updaterName: updater.displayName,
        updaterAvatarUrl: updater.avatarUrl,
        updaterAvatarStyle: updater.avatarStyle,
        updaterAvatarMember: updater.avatarMember,
        updaterAvatarBgColor: updater.avatarBgColor,
      })
      .from(ontologyEntities)
      .leftJoin(creator, eq(ontologyEntities.createdBy, creator.id))
      .leftJoin(updater, eq(ontologyEntities.updatedBy, updater.id))
      .where(and(...conditions))
      .orderBy(asc(ontologyEntities.entityKey), asc(ontologyEntities.id))
      .limit(size + 1);

    const summaries: OntologyEntitySummary[] = rows.map((row) => ({
      id: row.id,
      entityKey: row.entityKey,
      namespace: row.namespace,
      domainGroup: row.domainGroup,
      title: row.title,
      summary: row.summary,
      status: row.status,
      pinned: row.pinned,
      validFrom: row.validFrom?.toISOString() ?? null,
      validTo: row.validTo?.toISOString() ?? null,
      currentRevisionNo: row.currentRevisionNo,
      sourceChannel: row.sourceChannel,
      createdBy: DrizzleOntologyQuery.mapActor({
        id: row.creatorId,
        displayName: row.creatorName,
        avatarUrl: row.creatorAvatarUrl,
        avatarStyle: row.creatorAvatarStyle,
        avatarMember: row.creatorAvatarMember,
        avatarBgColor: row.creatorAvatarBgColor,
      }),
      updatedBy: DrizzleOntologyQuery.mapActor({
        id: row.updaterId,
        displayName: row.updaterName,
        avatarUrl: row.updaterAvatarUrl,
        avatarStyle: row.updaterAvatarStyle,
        avatarMember: row.updaterAvatarMember,
        avatarBgColor: row.updaterAvatarBgColor,
      }),
      updatedAt: row.updatedAt.toISOString(),
    }));

    return buildCursorSlice(summaries, size, DrizzleOntologyQuery.SORT_KEY, (item) => ({
      key: item.entityKey,
      id: item.id,
    }));
  }

  async findDetailByKey(entityKey: string): Promise<OntologyEntityDetail | null> {
    const creator = alias(users, "kb_detail_creator");
    const updater = alias(users, "kb_detail_updater");

    const rows = await this.tx
      .current()
      .select({
        id: ontologyEntities.id,
        entityKey: ontologyEntities.entityKey,
        namespace: ontologyEntities.namespace,
        domainGroup: ontologyEntities.domainGroup,
        title: ontologyEntities.title,
        summary: ontologyEntities.summary,
        status: ontologyEntities.status,
        pinned: ontologyEntities.pinned,
        validFrom: ontologyEntities.validFrom,
        validTo: ontologyEntities.validTo,
        attributes: ontologyEntities.attributes,
        currentRevisionNo: ontologyEntities.currentRevisionNo,
        sourceChannel: ontologyEntities.sourceChannel,
        createdAt: ontologyEntities.createdAt,
        updatedAt: ontologyEntities.updatedAt,
        creatorId: creator.id,
        creatorName: creator.displayName,
        creatorAvatarUrl: creator.avatarUrl,
        creatorAvatarStyle: creator.avatarStyle,
        creatorAvatarMember: creator.avatarMember,
        creatorAvatarBgColor: creator.avatarBgColor,
        updaterId: updater.id,
        updaterName: updater.displayName,
        updaterAvatarUrl: updater.avatarUrl,
        updaterAvatarStyle: updater.avatarStyle,
        updaterAvatarMember: updater.avatarMember,
        updaterAvatarBgColor: updater.avatarBgColor,
      })
      .from(ontologyEntities)
      .leftJoin(creator, eq(ontologyEntities.createdBy, creator.id))
      .leftJoin(updater, eq(ontologyEntities.updatedBy, updater.id))
      .where(and(eq(ontologyEntities.entityKey, entityKey.trim()), isNull(ontologyEntities.deletedAt)))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    const fromE = alias(ontologyEntities, "from_e");
    const toE = alias(ontologyEntities, "to_e");

    const [outgoingRows, incomingRows] = await Promise.all([
      this.tx
        .current()
        .select({
          fromEntityKey: fromE.entityKey,
          fromDomainGroup: fromE.domainGroup,
          toEntityKey: toE.entityKey,
          toDomainGroup: toE.domainGroup,
          relationType: ontologyRelations.relationType,
          sourceField: ontologyRelations.sourceField,
        })
        .from(ontologyRelations)
        .innerJoin(fromE, eq(ontologyRelations.fromEntityId, fromE.id))
        .innerJoin(toE, eq(ontologyRelations.toEntityId, toE.id))
        .where(
          and(
            eq(ontologyRelations.fromEntityId, row.id),
            isNull(fromE.deletedAt),
            isNull(toE.deletedAt),
          ),
        ),
      this.tx
        .current()
        .select({
          fromEntityKey: fromE.entityKey,
          fromDomainGroup: fromE.domainGroup,
          toEntityKey: toE.entityKey,
          toDomainGroup: toE.domainGroup,
          relationType: ontologyRelations.relationType,
          sourceField: ontologyRelations.sourceField,
        })
        .from(ontologyRelations)
        .innerJoin(fromE, eq(ontologyRelations.fromEntityId, fromE.id))
        .innerJoin(toE, eq(ontologyRelations.toEntityId, toE.id))
        .where(
          and(
            eq(ontologyRelations.toEntityId, row.id),
            isNull(fromE.deletedAt),
            isNull(toE.deletedAt),
          ),
        ),
    ]);

    return {
      id: row.id,
      entityKey: row.entityKey,
      namespace: row.namespace,
      domainGroup: row.domainGroup,
      title: row.title,
      summary: row.summary,
      status: row.status,
      pinned: row.pinned,
      validFrom: row.validFrom?.toISOString() ?? null,
      validTo: row.validTo?.toISOString() ?? null,
      attributes: row.attributes,
      currentRevisionNo: row.currentRevisionNo,
      sourceChannel: row.sourceChannel,
      createdBy: DrizzleOntologyQuery.mapActor({
        id: row.creatorId,
        displayName: row.creatorName,
        avatarUrl: row.creatorAvatarUrl,
        avatarStyle: row.creatorAvatarStyle,
        avatarMember: row.creatorAvatarMember,
        avatarBgColor: row.creatorAvatarBgColor,
      }),
      updatedBy: DrizzleOntologyQuery.mapActor({
        id: row.updaterId,
        displayName: row.updaterName,
        avatarUrl: row.updaterAvatarUrl,
        avatarStyle: row.updaterAvatarStyle,
        avatarMember: row.updaterAvatarMember,
        avatarBgColor: row.updaterAvatarBgColor,
      }),
      outgoingRelations: outgoingRows as OntologyRelationEdge[],
      incomingRelations: incomingRows as OntologyRelationEdge[],
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async findSummariesByKeys(
    keys: ReadonlyArray<string>,
  ): Promise<Map<string, OntologyEntitySummary>> {
    const unique = [...new Set(keys.filter((k) => k.length > 0))];
    if (unique.length === 0) return new Map();

    const creator = alias(users, "kb_sum_creator");
    const updater = alias(users, "kb_sum_updater");

    const rows = await this.tx
      .current()
      .select({
        id: ontologyEntities.id,
        entityKey: ontologyEntities.entityKey,
        namespace: ontologyEntities.namespace,
        domainGroup: ontologyEntities.domainGroup,
        title: ontologyEntities.title,
        summary: ontologyEntities.summary,
        status: ontologyEntities.status,
        pinned: ontologyEntities.pinned,
        validFrom: ontologyEntities.validFrom,
        validTo: ontologyEntities.validTo,
        currentRevisionNo: ontologyEntities.currentRevisionNo,
        sourceChannel: ontologyEntities.sourceChannel,
        updatedAt: ontologyEntities.updatedAt,
        creatorId: creator.id,
        creatorName: creator.displayName,
        creatorAvatarUrl: creator.avatarUrl,
        creatorAvatarStyle: creator.avatarStyle,
        creatorAvatarMember: creator.avatarMember,
        creatorAvatarBgColor: creator.avatarBgColor,
        updaterId: updater.id,
        updaterName: updater.displayName,
        updaterAvatarUrl: updater.avatarUrl,
        updaterAvatarStyle: updater.avatarStyle,
        updaterAvatarMember: updater.avatarMember,
        updaterAvatarBgColor: updater.avatarBgColor,
      })
      .from(ontologyEntities)
      .leftJoin(creator, eq(ontologyEntities.createdBy, creator.id))
      .leftJoin(updater, eq(ontologyEntities.updatedBy, updater.id))
      .where(and(inArray(ontologyEntities.entityKey, unique), isNull(ontologyEntities.deletedAt)));

    const map = new Map<string, OntologyEntitySummary>();
    for (const row of rows) {
      map.set(row.entityKey, {
        id: row.id,
        entityKey: row.entityKey,
        namespace: row.namespace,
        domainGroup: row.domainGroup,
        title: row.title,
        summary: row.summary,
        status: row.status,
        pinned: row.pinned,
        validFrom: row.validFrom?.toISOString() ?? null,
        validTo: row.validTo?.toISOString() ?? null,
        currentRevisionNo: row.currentRevisionNo,
        sourceChannel: row.sourceChannel,
        createdBy: DrizzleOntologyQuery.mapActor({
          id: row.creatorId,
          displayName: row.creatorName,
          avatarUrl: row.creatorAvatarUrl,
          avatarStyle: row.creatorAvatarStyle,
          avatarMember: row.creatorAvatarMember,
          avatarBgColor: row.creatorAvatarBgColor,
        }),
        updatedBy: DrizzleOntologyQuery.mapActor({
          id: row.updaterId,
          displayName: row.updaterName,
          avatarUrl: row.updaterAvatarUrl,
          avatarStyle: row.updaterAvatarStyle,
          avatarMember: row.updaterAvatarMember,
          avatarBgColor: row.updaterAvatarBgColor,
        }),
        updatedAt: row.updatedAt.toISOString(),
      });
    }
    return map;
  }

  async listRevisions(entityId: string): Promise<RevisionView[]> {
    const actorUser = alias(users, "kb_rev_actor");
    const approverUser = alias(users, "kb_rev_approver");

    const rows = await this.tx
      .current()
      .select({
        id: ontologyRevisions.id,
        revisionNo: ontologyRevisions.revisionNo,
        changeType: ontologyRevisions.changeType,
        statusSnapshot: ontologyRevisions.statusSnapshot,
        attributesSnapshot: ontologyRevisions.attributesSnapshot,
        diffSummary: ontologyRevisions.diffSummary,
        reason: ontologyRevisions.reason,
        actorId: ontologyRevisions.actorId,
        approvedBy: ontologyRevisions.approvedBy,
        approvedAt: ontologyRevisions.approvedAt,
        sourceChannel: ontologyRevisions.sourceChannel,
        createdAt: ontologyRevisions.createdAt,
        actorUserId: actorUser.id,
        actorName: actorUser.displayName,
        actorAvatarUrl: actorUser.avatarUrl,
        actorAvatarStyle: actorUser.avatarStyle,
        actorAvatarMember: actorUser.avatarMember,
        actorAvatarBgColor: actorUser.avatarBgColor,
        approverUserId: approverUser.id,
        approverName: approverUser.displayName,
        approverAvatarUrl: approverUser.avatarUrl,
        approverAvatarStyle: approverUser.avatarStyle,
        approverAvatarMember: approverUser.avatarMember,
        approverAvatarBgColor: approverUser.avatarBgColor,
      })
      .from(ontologyRevisions)
      .leftJoin(actorUser, eq(ontologyRevisions.actorId, actorUser.id))
      .leftJoin(approverUser, eq(ontologyRevisions.approvedBy, approverUser.id))
      .where(eq(ontologyRevisions.entityId, entityId))
      .orderBy(desc(ontologyRevisions.revisionNo));

    return rows.map((row) => ({
      id: row.id,
      revisionNo: row.revisionNo,
      changeType: row.changeType,
      statusSnapshot: row.statusSnapshot,
      attributesSnapshot: row.attributesSnapshot,
      diffSummary: row.diffSummary,
      reason: row.reason,
      actorId: row.actorId,
      actor: DrizzleOntologyQuery.mapActor({
        id: row.actorUserId,
        displayName: row.actorName,
        avatarUrl: row.actorAvatarUrl,
        avatarStyle: row.actorAvatarStyle,
        avatarMember: row.actorAvatarMember,
        avatarBgColor: row.actorAvatarBgColor,
      }),
      approvedBy: row.approvedBy,
      approver: DrizzleOntologyQuery.mapActor({
        id: row.approverUserId,
        displayName: row.approverName,
        avatarUrl: row.approverAvatarUrl,
        avatarStyle: row.approverAvatarStyle,
        avatarMember: row.approverAvatarMember,
        avatarBgColor: row.approverAvatarBgColor,
      }),
      approvedAt: row.approvedAt?.toISOString() ?? null,
      sourceChannel: row.sourceChannel,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async listGlobalRevisions(limit: number): Promise<GlobalRevisionView[]> {
    const bounded = Math.min(Math.max(1, limit), 100);
    const actorUser = alias(users, "kb_grev_actor");
    const approverUser = alias(users, "kb_grev_approver");

    const rows = await this.tx
      .current()
      .select({
        id: ontologyRevisions.id,
        revisionNo: ontologyRevisions.revisionNo,
        changeType: ontologyRevisions.changeType,
        statusSnapshot: ontologyRevisions.statusSnapshot,
        attributesSnapshot: ontologyRevisions.attributesSnapshot,
        diffSummary: ontologyRevisions.diffSummary,
        reason: ontologyRevisions.reason,
        actorId: ontologyRevisions.actorId,
        approvedBy: ontologyRevisions.approvedBy,
        approvedAt: ontologyRevisions.approvedAt,
        sourceChannel: ontologyRevisions.sourceChannel,
        createdAt: ontologyRevisions.createdAt,
        entityKey: ontologyEntities.entityKey,
        entityTitle: ontologyEntities.title,
        domainGroup: ontologyEntities.domainGroup,
        currentRevisionNo: ontologyEntities.currentRevisionNo,
        actorUserId: actorUser.id,
        actorName: actorUser.displayName,
        actorAvatarUrl: actorUser.avatarUrl,
        actorAvatarStyle: actorUser.avatarStyle,
        actorAvatarMember: actorUser.avatarMember,
        actorAvatarBgColor: actorUser.avatarBgColor,
        approverUserId: approverUser.id,
        approverName: approverUser.displayName,
        approverAvatarUrl: approverUser.avatarUrl,
        approverAvatarStyle: approverUser.avatarStyle,
        approverAvatarMember: approverUser.avatarMember,
        approverAvatarBgColor: approverUser.avatarBgColor,
      })
      .from(ontologyRevisions)
      .innerJoin(ontologyEntities, eq(ontologyRevisions.entityId, ontologyEntities.id))
      .leftJoin(actorUser, eq(ontologyRevisions.actorId, actorUser.id))
      .leftJoin(approverUser, eq(ontologyRevisions.approvedBy, approverUser.id))
      .orderBy(desc(ontologyRevisions.createdAt), desc(ontologyRevisions.revisionNo))
      .limit(bounded);

    return rows.map((row) => ({
      id: row.id,
      revisionNo: row.revisionNo,
      changeType: row.changeType,
      statusSnapshot: row.statusSnapshot,
      attributesSnapshot: row.attributesSnapshot,
      diffSummary: row.diffSummary,
      reason: row.reason,
      actorId: row.actorId,
      actor: DrizzleOntologyQuery.mapActor({
        id: row.actorUserId,
        displayName: row.actorName,
        avatarUrl: row.actorAvatarUrl,
        avatarStyle: row.actorAvatarStyle,
        avatarMember: row.actorAvatarMember,
        avatarBgColor: row.actorAvatarBgColor,
      }),
      approvedBy: row.approvedBy,
      approver: DrizzleOntologyQuery.mapActor({
        id: row.approverUserId,
        displayName: row.approverName,
        avatarUrl: row.approverAvatarUrl,
        avatarStyle: row.approverAvatarStyle,
        avatarMember: row.approverAvatarMember,
        avatarBgColor: row.approverAvatarBgColor,
      }),
      approvedAt: row.approvedAt?.toISOString() ?? null,
      sourceChannel: row.sourceChannel,
      createdAt: row.createdAt.toISOString(),
      entityKey: row.entityKey,
      entityTitle: row.entityTitle,
      domainGroup: row.domainGroup,
      currentRevisionNo: row.currentRevisionNo,
    }));
  }

  /**
   * PostgreSQL WITH RECURSIVE로 특정 엔티티를 직·간접적으로 참조하는 모든 상위 엔티티를 탐색하고
   * kb_relation_types의 한글 라벨을 함께 반환합니다.
   */
  async findImpactNodes(rootEntityId: string, maxDepth: number): Promise<ImpactNode[]> {
    const result = await this.tx.current().execute<{
      entity_key: string;
      title: string;
      domain_group: OntologyDomainGroup;
      status: OntologyStatus;
      depth: number;
      via_relation_type: string;
      relation_label: string;
      via_source_field: string;
      path_keys: string[];
    }>(sql`
      WITH RECURSIVE impact_tree AS (
        SELECT
          r.from_entity_id AS entity_id,
          1 AS depth,
          r.relation_type AS via_relation_type,
          r.source_field AS via_source_field,
          ARRAY[${rootEntityId}::uuid, r.from_entity_id] AS visited_ids,
          ARRAY[root_e.entity_key, from_e.entity_key] AS path_keys
        FROM ontology_relations r
        INNER JOIN ontology_entities root_e ON root_e.id = r.to_entity_id AND root_e.deleted_at IS NULL
        INNER JOIN ontology_entities from_e ON from_e.id = r.from_entity_id AND from_e.deleted_at IS NULL
        WHERE r.to_entity_id = ${rootEntityId}::uuid

        UNION ALL

        SELECT
          r.from_entity_id AS entity_id,
          t.depth + 1 AS depth,
          r.relation_type AS via_relation_type,
          r.source_field AS via_source_field,
          t.visited_ids || r.from_entity_id AS visited_ids,
          t.path_keys || next_e.entity_key AS path_keys
        FROM ontology_relations r
        INNER JOIN impact_tree t ON r.to_entity_id = t.entity_id
        INNER JOIN ontology_entities next_e ON next_e.id = r.from_entity_id AND next_e.deleted_at IS NULL
        WHERE t.depth < ${maxDepth}
          AND NOT (r.from_entity_id = ANY(t.visited_ids))
      )
      SELECT DISTINCT ON (e.id)
        e.entity_key,
        e.title,
        e.domain_group,
        e.status,
        t.depth,
        t.via_relation_type,
        COALESCE(rt.label, t.via_relation_type) AS relation_label,
        t.via_source_field,
        t.path_keys
      FROM impact_tree t
      INNER JOIN ontology_entities e ON e.id = t.entity_id AND e.deleted_at IS NULL
      LEFT JOIN kb_relation_types rt ON rt.key = t.via_relation_type
      ORDER BY e.id, t.depth ASC
    `);

    return result.rows
      .map((row) => ({
        entityKey: row.entity_key,
        title: row.title,
        domainGroup: row.domain_group,
        status: row.status,
        depth: Number(row.depth),
        viaRelationType: row.via_relation_type,
        relationLabel: row.relation_label || row.via_relation_type,
        viaSourceField: row.via_source_field,
        path: row.path_keys,
      }))
      .sort((a, b) => a.depth - b.depth || a.entityKey.localeCompare(b.entityKey));
  }

  async getStats(asOf: Date): Promise<OntologyStatsView> {
    const asOfIso = asOf.toISOString();
    const [statusRows, namespaceRows, metaRows] = await Promise.all([
      this.tx
        .current()
        .select({
          status: ontologyEntities.status,
          count: sql<number>`COUNT(*)::int`,
        })
        .from(ontologyEntities)
        .where(isNull(ontologyEntities.deletedAt))
        .groupBy(ontologyEntities.status),
      this.tx
        .current()
        .select({
          namespace: ontologyEntities.namespace,
          count: sql<number>`COUNT(*)::int`,
        })
        .from(ontologyEntities)
        .where(isNull(ontologyEntities.deletedAt))
        .groupBy(ontologyEntities.namespace),
      this.tx
        .current()
        .select({
          pinned: sql<number>`COUNT(*) FILTER (WHERE ${ontologyEntities.pinned} = true AND (${ontologyEntities.validFrom} IS NULL OR ${ontologyEntities.validFrom} <= ${asOfIso}::timestamptz) AND (${ontologyEntities.validTo} IS NULL OR ${ontologyEntities.validTo} >= ${asOfIso}::timestamptz))::int`,
          active: sql<number>`COUNT(*) FILTER (WHERE (${ontologyEntities.validFrom} IS NULL OR ${ontologyEntities.validFrom} <= ${asOfIso}::timestamptz) AND (${ontologyEntities.validTo} IS NULL OR ${ontologyEntities.validTo} >= ${asOfIso}::timestamptz))::int`,
          scheduled: sql<number>`COUNT(*) FILTER (WHERE ${ontologyEntities.validFrom} IS NOT NULL AND ${ontologyEntities.validFrom} > ${asOfIso}::timestamptz)::int`,
          expired: sql<number>`COUNT(*) FILTER (WHERE ${ontologyEntities.validTo} IS NOT NULL AND ${ontologyEntities.validTo} < ${asOfIso}::timestamptz)::int`,
        })
        .from(ontologyEntities)
        .where(isNull(ontologyEntities.deletedAt)),
    ]);

    const byStatus: Record<OntologyStatus, number> = {
      verified: 0,
      inferred: 0,
      "needs-review": 0,
    };
    let total = 0;
    for (const row of statusRows) {
      const count = Number(row.count ?? 0);
      byStatus[row.status] = count;
      total += count;
    }

    const byNamespace: Record<string, number> = {};
    for (const row of namespaceRows) {
      byNamespace[row.namespace] = Number(row.count ?? 0);
    }

    const meta = metaRows[0];
    return {
      total,
      pinned: Number(meta?.pinned ?? 0),
      byStatus,
      byValidity: {
        active: Number(meta?.active ?? 0),
        scheduled: Number(meta?.scheduled ?? 0),
        expired: Number(meta?.expired ?? 0),
      },
      byNamespace,
    };
  }

  async listAllByNamespace(namespace: string, asOf: Date): Promise<OntologyEntitySummary[]> {
    const creator = alias(users, "kb_ns_creator");
    const updater = alias(users, "kb_ns_updater");

    const rows = await this.tx
      .current()
      .select({
        id: ontologyEntities.id,
        entityKey: ontologyEntities.entityKey,
        namespace: ontologyEntities.namespace,
        domainGroup: ontologyEntities.domainGroup,
        title: ontologyEntities.title,
        summary: ontologyEntities.summary,
        status: ontologyEntities.status,
        pinned: ontologyEntities.pinned,
        validFrom: ontologyEntities.validFrom,
        validTo: ontologyEntities.validTo,
        currentRevisionNo: ontologyEntities.currentRevisionNo,
        sourceChannel: ontologyEntities.sourceChannel,
        updatedAt: ontologyEntities.updatedAt,
        creatorId: creator.id,
        creatorName: creator.displayName,
        creatorAvatarUrl: creator.avatarUrl,
        creatorAvatarStyle: creator.avatarStyle,
        creatorAvatarMember: creator.avatarMember,
        creatorAvatarBgColor: creator.avatarBgColor,
        updaterId: updater.id,
        updaterName: updater.displayName,
        updaterAvatarUrl: updater.avatarUrl,
        updaterAvatarStyle: updater.avatarStyle,
        updaterAvatarMember: updater.avatarMember,
        updaterAvatarBgColor: updater.avatarBgColor,
      })
      .from(ontologyEntities)
      .leftJoin(creator, eq(ontologyEntities.createdBy, creator.id))
      .leftJoin(updater, eq(ontologyEntities.updatedBy, updater.id))
      .where(
        and(
          eq(ontologyEntities.namespace, namespace),
          isNull(ontologyEntities.deletedAt),
          or(isNull(ontologyEntities.validFrom), lte(ontologyEntities.validFrom, asOf))!,
          or(isNull(ontologyEntities.validTo), gte(ontologyEntities.validTo, asOf))!,
        ),
      )
      .orderBy(asc(ontologyEntities.entityKey));

    return rows.map((row) => ({
      id: row.id,
      entityKey: row.entityKey,
      namespace: row.namespace,
      domainGroup: row.domainGroup,
      title: row.title,
      summary: row.summary,
      status: row.status,
      pinned: row.pinned,
      validFrom: row.validFrom?.toISOString() ?? null,
      validTo: row.validTo?.toISOString() ?? null,
      currentRevisionNo: row.currentRevisionNo,
      sourceChannel: row.sourceChannel,
      createdBy: DrizzleOntologyQuery.mapActor({
        id: row.creatorId,
        displayName: row.creatorName,
        avatarUrl: row.creatorAvatarUrl,
        avatarStyle: row.creatorAvatarStyle,
        avatarMember: row.creatorAvatarMember,
        avatarBgColor: row.creatorAvatarBgColor,
      }),
      updatedBy: DrizzleOntologyQuery.mapActor({
        id: row.updaterId,
        displayName: row.updaterName,
        avatarUrl: row.updaterAvatarUrl,
        avatarStyle: row.updaterAvatarStyle,
        avatarMember: row.updaterAvatarMember,
        avatarBgColor: row.updaterAvatarBgColor,
      }),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async listPinnedValid(
    asOf: Date,
    limit: number,
  ): Promise<{ items: PinnedKnowledgeIndexItem[]; totalPinnedCount: number }> {
    const validPinnedWhere = and(
      isNull(ontologyEntities.deletedAt),
      eq(ontologyEntities.pinned, true),
      // 미승인 초안(needs-review)은 매 턴 시스템 프롬프트 상시 주입에서 제외합니다.
      ne(ontologyEntities.status, "needs-review"),
      or(isNull(ontologyEntities.validFrom), lte(ontologyEntities.validFrom, asOf))!,
      or(isNull(ontologyEntities.validTo), gte(ontologyEntities.validTo, asOf))!,
    );

    const [rows, countRows] = await Promise.all([
      this.tx
        .current()
        .select({
          id: ontologyEntities.id,
          entityKey: ontologyEntities.entityKey,
          namespace: ontologyEntities.namespace,
          domainGroup: ontologyEntities.domainGroup,
          title: ontologyEntities.title,
          status: ontologyEntities.status,
          validFrom: ontologyEntities.validFrom,
          validTo: ontologyEntities.validTo,
        })
        .from(ontologyEntities)
        .where(validPinnedWhere)
        .orderBy(asc(ontologyEntities.domainGroup), asc(ontologyEntities.entityKey))
        .limit(limit),
      this.tx
        .current()
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(ontologyEntities)
        .where(validPinnedWhere),
    ]);

    const ids = rows.map((r) => r.id);
    const relationsByFromId = new Map<string, string[]>();
    if (ids.length > 0) {
      const toE = alias(ontologyEntities, "pinned_to_e");
      const relRows = await this.tx
        .current()
        .select({
          fromEntityId: ontologyRelations.fromEntityId,
          relationType: ontologyRelations.relationType,
          toEntityKey: toE.entityKey,
        })
        .from(ontologyRelations)
        .innerJoin(toE, eq(ontologyRelations.toEntityId, toE.id))
        .where(
          and(inArray(ontologyRelations.fromEntityId, ids), isNull(toE.deletedAt)),
        )
        .orderBy(asc(ontologyRelations.relationType), asc(toE.entityKey));

      for (const rel of relRows) {
        const list = relationsByFromId.get(rel.fromEntityId) ?? [];
        if (list.length < 3) {
          list.push(`${rel.relationType}: ${rel.toEntityKey}`);
          relationsByFromId.set(rel.fromEntityId, list);
        }
      }
    }

    return {
      items: rows.map((row) => ({
        entityKey: row.entityKey,
        title: row.title,
        domainGroup: row.domainGroup,
        namespace: row.namespace,
        status: row.status,
        validFrom: row.validFrom?.toISOString() ?? null,
        validTo: row.validTo?.toISOString() ?? null,
        keyRelations: relationsByFromId.get(row.id) ?? [],
      })),
      totalPinnedCount: Number(countRows[0]?.count ?? 0),
    };
  }

  async listAllActiveForReview(): Promise<ReviewEntityRecord[]> {
    const rows = await this.tx
      .current()
      .select({
        entityKey: ontologyEntities.entityKey,
        domainGroup: ontologyEntities.domainGroup,
        title: ontologyEntities.title,
        summary: ontologyEntities.summary,
        status: ontologyEntities.status,
        attributes: ontologyEntities.attributes,
        validFrom: ontologyEntities.validFrom,
        validTo: ontologyEntities.validTo,
      })
      .from(ontologyEntities)
      .where(isNull(ontologyEntities.deletedAt))
      .orderBy(asc(ontologyEntities.domainGroup), asc(ontologyEntities.entityKey));

    return rows;
  }

  async listAllActiveRelationDigests(): Promise<RelationEdgeDigest[]> {
    const fromE = alias(ontologyEntities, "rev_rel_from");
    const toE = alias(ontologyEntities, "rev_rel_to");

    const rows = await this.tx
      .current()
      .select({
        fromEntityKey: fromE.entityKey,
        toEntityKey: toE.entityKey,
        relationType: ontologyRelations.relationType,
      })
      .from(ontologyRelations)
      .innerJoin(fromE, eq(ontologyRelations.fromEntityId, fromE.id))
      .innerJoin(toE, eq(ontologyRelations.toEntityId, toE.id))
      .where(and(isNull(fromE.deletedAt), isNull(toE.deletedAt)));

    return rows;
  }

  async getSchema(): Promise<KnowledgeSchemaView> {
    const [entityTypeRows, relationTypeRows, constraintRows] = await Promise.all([
      this.tx
        .current()
        .select()
        .from(kbEntityTypes)
        .orderBy(desc(kbEntityTypes.isCore), asc(kbEntityTypes.slug)),
      this.tx
        .current()
        .select()
        .from(kbRelationTypes)
        .orderBy(desc(kbRelationTypes.isCore), asc(kbRelationTypes.key)),
      this.tx
        .current()
        .select()
        .from(kbConstraints)
        .orderBy(desc(kbConstraints.isLocked), asc(kbConstraints.code)),
    ]);

    return {
      entityTypes: entityTypeRows.map((row) => ({
        slug: row.slug,
        namespace: row.namespace,
        label: row.label,
        keyPrefix: row.keyPrefix,
        icon: row.icon,
        description: row.description,
        isCore: row.isCore,
        requiredFields: row.requiredFields,
        optionalFields: row.optionalFields,
        defaultTemplate: row.defaultTemplate,
        invariantCode: row.invariantCode,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      relationTypes: relationTypeRows.map((row) => ({
        key: row.key,
        label: row.label,
        inverseLabel: row.inverseLabel,
        fromTypes: row.fromTypes,
        toTypes: row.toTypes,
        description: row.description,
        isCore: row.isCore,
        createdAt: row.createdAt.toISOString(),
      })),
      constraints: constraintRows.map((row) => ({
        id: row.id,
        code: row.code,
        label: row.label,
        targetType: row.targetType,
        ruleKind: row.ruleKind,
        config: row.config,
        isLocked: row.isLocked,
        enabled: row.enabled,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
    };
  }

  async listProposals(params?: {
    status?: KnowledgeProposalStatus;
    entityKey?: string;
    limit?: number;
  }): Promise<KnowledgeProposalView[]> {
    const bounded = Math.min(Math.max(1, params?.limit ?? 50), 200);
    const conditions = [];
    if (params?.status) {
      conditions.push(eq(kbProposals.status, params.status));
    }
    if (params?.entityKey?.trim()) {
      conditions.push(eq(kbProposals.entityKey, params.entityKey.trim()));
    }

    const proposer = alias(users, "kb_prop_proposer");
    const reviewer = alias(users, "kb_prop_reviewer");

    const rows = await this.tx
      .current()
      .select({
        id: kbProposals.id,
        entityKey: kbProposals.entityKey,
        domainGroup: kbProposals.domainGroup,
        kind: kbProposals.kind,
        status: kbProposals.status,
        beforeSnapshot: kbProposals.beforeSnapshot,
        afterPatch: kbProposals.afterPatch,
        reason: kbProposals.reason,
        sourceChannel: kbProposals.sourceChannel,
        reviewNote: kbProposals.reviewNote,
        reviewedAt: kbProposals.reviewedAt,
        createdAt: kbProposals.createdAt,
        updatedAt: kbProposals.updatedAt,
        proposerId: proposer.id,
        proposerName: proposer.displayName,
        proposerAvatarUrl: proposer.avatarUrl,
        proposerAvatarStyle: proposer.avatarStyle,
        proposerAvatarMember: proposer.avatarMember,
        proposerAvatarBgColor: proposer.avatarBgColor,
        reviewerId: reviewer.id,
        reviewerName: reviewer.displayName,
        reviewerAvatarUrl: reviewer.avatarUrl,
        reviewerAvatarStyle: reviewer.avatarStyle,
        reviewerAvatarMember: reviewer.avatarMember,
        reviewerAvatarBgColor: reviewer.avatarBgColor,
      })
      .from(kbProposals)
      .leftJoin(proposer, eq(kbProposals.proposedBy, proposer.id))
      .leftJoin(reviewer, eq(kbProposals.reviewedBy, reviewer.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(kbProposals.createdAt))
      .limit(bounded);

    return rows.map((row) => ({
      id: row.id,
      entityKey: row.entityKey,
      domainGroup: row.domainGroup,
      kind: row.kind,
      status: row.status,
      beforeSnapshot: row.beforeSnapshot,
      afterPatch: row.afterPatch,
      reason: row.reason,
      sourceChannel: row.sourceChannel,
      proposedBy: DrizzleOntologyQuery.mapActor({
        id: row.proposerId,
        displayName: row.proposerName,
        avatarUrl: row.proposerAvatarUrl,
        avatarStyle: row.proposerAvatarStyle,
        avatarMember: row.proposerAvatarMember,
        avatarBgColor: row.proposerAvatarBgColor,
      }),
      reviewedBy: DrizzleOntologyQuery.mapActor({
        id: row.reviewerId,
        displayName: row.reviewerName,
        avatarUrl: row.reviewerAvatarUrl,
        avatarStyle: row.reviewerAvatarStyle,
        avatarMember: row.reviewerAvatarMember,
        avatarBgColor: row.reviewerAvatarBgColor,
      }),
      reviewNote: row.reviewNote,
      reviewedAt: row.reviewedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async findProposalViewById(id: string): Promise<KnowledgeProposalView | null> {
    const proposer = alias(users, "kb_prop_one_proposer");
    const reviewer = alias(users, "kb_prop_one_reviewer");

    const rows = await this.tx
      .current()
      .select({
        id: kbProposals.id,
        entityKey: kbProposals.entityKey,
        domainGroup: kbProposals.domainGroup,
        kind: kbProposals.kind,
        status: kbProposals.status,
        beforeSnapshot: kbProposals.beforeSnapshot,
        afterPatch: kbProposals.afterPatch,
        reason: kbProposals.reason,
        sourceChannel: kbProposals.sourceChannel,
        reviewNote: kbProposals.reviewNote,
        reviewedAt: kbProposals.reviewedAt,
        createdAt: kbProposals.createdAt,
        updatedAt: kbProposals.updatedAt,
        proposerId: proposer.id,
        proposerName: proposer.displayName,
        proposerAvatarUrl: proposer.avatarUrl,
        proposerAvatarStyle: proposer.avatarStyle,
        proposerAvatarMember: proposer.avatarMember,
        proposerAvatarBgColor: proposer.avatarBgColor,
        reviewerId: reviewer.id,
        reviewerName: reviewer.displayName,
        reviewerAvatarUrl: reviewer.avatarUrl,
        reviewerAvatarStyle: reviewer.avatarStyle,
        reviewerAvatarMember: reviewer.avatarMember,
        reviewerAvatarBgColor: reviewer.avatarBgColor,
      })
      .from(kbProposals)
      .leftJoin(proposer, eq(kbProposals.proposedBy, proposer.id))
      .leftJoin(reviewer, eq(kbProposals.reviewedBy, reviewer.id))
      .where(eq(kbProposals.id, id))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    return {
      id: row.id,
      entityKey: row.entityKey,
      domainGroup: row.domainGroup,
      kind: row.kind,
      status: row.status,
      beforeSnapshot: row.beforeSnapshot,
      afterPatch: row.afterPatch,
      reason: row.reason,
      sourceChannel: row.sourceChannel,
      proposedBy: DrizzleOntologyQuery.mapActor({
        id: row.proposerId,
        displayName: row.proposerName,
        avatarUrl: row.proposerAvatarUrl,
        avatarStyle: row.proposerAvatarStyle,
        avatarMember: row.proposerAvatarMember,
        avatarBgColor: row.proposerAvatarBgColor,
      }),
      reviewedBy: DrizzleOntologyQuery.mapActor({
        id: row.reviewerId,
        displayName: row.reviewerName,
        avatarUrl: row.reviewerAvatarUrl,
        avatarStyle: row.reviewerAvatarStyle,
        avatarMember: row.reviewerAvatarMember,
        avatarBgColor: row.reviewerAvatarBgColor,
      }),
      reviewNote: row.reviewNote,
      reviewedAt: row.reviewedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
