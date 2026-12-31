import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../shared/domain/clock";
import { BusinessException } from "../../../shared/error/business-exception";
import type { CursorSlice } from "../../../shared/persistence/cursor";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { OntologyNode } from "../domain/ontology-node";
import type { EntityTypeConstraintMeta } from "../domain/ontology-schema.policy";
import {
  buildPinnedSummaryMarkdown,
  computeSupersedeWindow,
  detectKnowledgeReviewCandidates,
  parseIsoDateOrNull,
} from "../domain/ontology-temporal.policy";
import {
  ONTOLOGY_REPOSITORY_TOKEN,
  type OntologyRepository,
} from "../domain/ontology.repository";
import { KbProposal } from "../domain/proposal/kb-proposal";
import {
  KB_PROPOSAL_REPOSITORY_TOKEN,
  type KbProposalRepository,
} from "../domain/proposal/kb-proposal.repository";
import { evaluateConstraintViolations } from "../domain/schema/kb-constraint.policy";
import {
  KB_SCHEMA_REPOSITORY_TOKEN,
  type KbSchemaRepository,
} from "../domain/schema/kb-schema.repository";
import type { ExternalImpactRegistry } from "../external-impact.registry";
import {
  EXTERNAL_IMPACT_REGISTRY_TOKEN,
  type ImpactReport,
  type KnowledgeReviewReport,
  type KnowledgeSourceChannel,
  type OntologyEntityDetail,
  type OntologyEntitySummary,
  type OntologySearchParams,
  type OntologyStatus,
  type PinnedKnowledgeSummary,
  type ProjectOntologyBundle,
  type ProposeChangeResult,
  type SupersedeEntityInput,
  type SupersedeEntityResult,
} from "../ontology.facade";
import { OntologyErrorCode } from "./ontology.error-code";
import { ONTOLOGY_QUERY_TOKEN, type OntologyQuery } from "./ontology.query";
import type {
  CreateOntologyRequest,
  RollbackOntologyRequest,
  UpdateOntologyRequest,
} from "./ontology.requests";
import type {
  GlobalRevisionView,
  OntologyStatsView,
  RevisionView,
} from "./ontology.views";

@Injectable()
export class OntologyService {
  constructor(
    @Inject(ONTOLOGY_REPOSITORY_TOKEN) private readonly repo: OntologyRepository,
    @Inject(KB_SCHEMA_REPOSITORY_TOKEN) private readonly schemaRepo: KbSchemaRepository,
    @Inject(KB_PROPOSAL_REPOSITORY_TOKEN) private readonly proposalRepo: KbProposalRepository,
    @Inject(ONTOLOGY_QUERY_TOKEN) private readonly query: OntologyQuery,
    @Inject(EXTERNAL_IMPACT_REGISTRY_TOKEN)
    private readonly impactRegistry: ExternalImpactRegistry,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  search(params: OntologySearchParams): Promise<CursorSlice<OntologyEntitySummary>> {
    const resolvedAsOf = params.asOf?.trim() || this.clock.now().toISOString();
    // 문자열 형식 오류를 트랜잭션 진입 전에 검증합니다.
    parseIsoDateOrNull(resolvedAsOf);
    return this.tx.inReadTx(() => this.query.search({ ...params, asOf: resolvedAsOf }));
  }

  getStats(asOf?: string): Promise<OntologyStatsView> {
    const asOfDate = parseIsoDateOrNull(asOf) ?? this.clock.now();
    return this.tx.inReadTx(() => this.query.getStats(asOfDate));
  }

  async getPinnedSummary(params?: {
    asOf?: string;
    limit?: number;
  }): Promise<PinnedKnowledgeSummary> {
    const asOfDate = parseIsoDateOrNull(params?.asOf) ?? this.clock.now();
    const limit = Math.min(Math.max(1, params?.limit ?? 20), 20);
    const [{ items, totalPinnedCount }, schema] = await this.tx.inReadTx(() =>
      Promise.all([this.query.listPinnedValid(asOfDate, limit), this.query.getSchema()]),
    );
    return {
      asOf: asOfDate.toISOString(),
      markdown: buildPinnedSummaryMarkdown(items, asOfDate, totalPinnedCount, {
        entityTypes: schema.entityTypes.map((t) => ({
          slug: t.slug,
          keyPrefix: t.keyPrefix,
          label: t.label,
        })),
        relationTypes: schema.relationTypes.map((r) => ({ key: r.key })),
      }),
      items,
      totalPinnedCount,
      truncated: totalPinnedCount > items.length,
    };
  }

  async getReviewCandidates(params?: {
    asOf?: string;
    expiringWithinDays?: number;
  }): Promise<KnowledgeReviewReport> {
    const asOfDate = parseIsoDateOrNull(params?.asOf) ?? this.clock.now();
    const [entries, relations, schema] = await this.tx.inReadTx(() =>
      Promise.all([
        this.query.listAllActiveForReview(),
        this.query.listAllActiveRelationDigests(),
        this.query.getSchema(),
      ]),
    );

    const expiringRule = schema.constraints.find(
      (c) => c.enabled && c.ruleKind === "expiring_soon",
    );
    const ruleDays =
      expiringRule && typeof expiringRule.config.days === "number"
        ? expiringRule.config.days
        : 14;
    const expiringWithinDays = Math.min(
      Math.max(1, params?.expiringWithinDays ?? ruleDays),
      90,
    );

    const { duplicates, conflicts, expiringSoon } = detectKnowledgeReviewCandidates(
      entries,
      asOfDate,
      expiringWithinDays,
    );
    const constraintViolations = evaluateConstraintViolations({
      entries,
      relations,
      constraints: schema.constraints,
      asOf: asOfDate,
    });

    return {
      asOf: asOfDate.toISOString(),
      expiringWithinDays,
      duplicates,
      conflicts,
      expiringSoon,
      constraintViolations,
      totalCount:
        duplicates.length + conflicts.length + expiringSoon.length + constraintViolations.length,
    };
  }

  listGlobalRevisions(limit = 50): Promise<GlobalRevisionView[]> {
    return this.tx.inReadTx(() => this.query.listGlobalRevisions(limit));
  }

  async getDetailByKey(entityKey: string): Promise<OntologyEntityDetail> {
    const detail = await this.tx.inReadTx(() => this.query.findDetailByKey(entityKey));
    if (!detail) {
      throw new BusinessException(OntologyErrorCode.ENTITY_NOT_FOUND);
    }
    return detail;
  }

  findDetailOrNull(entityKey: string): Promise<OntologyEntityDetail | null> {
    return this.tx.inReadTx(() => this.query.findDetailByKey(entityKey));
  }

  getSummariesByKeys(keys: ReadonlyArray<string>): Promise<Map<string, OntologyEntitySummary>> {
    return this.tx.inReadTx(() => this.query.findSummariesByKeys(keys));
  }

  async getAttributesByKey(entityKey: string): Promise<Record<string, unknown> | null> {
    const node = await this.tx.inReadTx(() => this.repo.findByKey(entityKey));
    return node ? structuredClone(node.attributes as Record<string, unknown>) : null;
  }

  async listRevisions(entityKey: string): Promise<RevisionView[]> {
    return this.tx.inReadTx(async () => {
      const node = await this.repo.findByKey(entityKey);
      if (!node) {
        throw new BusinessException(OntologyErrorCode.ENTITY_NOT_FOUND);
      }
      return this.query.listRevisions(node.id);
    });
  }

  async createEntity(
    input: CreateOntologyRequest,
    actorId: string | null,
  ): Promise<OntologyEntityDetail> {
    const entityKey = input.entityKey.trim();
    const validFrom = parseIsoDateOrNull(input.validFrom);
    const validTo = parseIsoDateOrNull(input.validTo);
    const sourceChannel: KnowledgeSourceChannel = input.sourceChannel ?? "web";

    await this.tx.inWriteTx(async () => {
      const existing = await this.repo.findByKey(entityKey);
      if (existing) {
        throw new BusinessException(OntologyErrorCode.ENTITY_ALREADY_EXISTS);
      }
      const { entityTypeMeta, allowedRelationKeys } = await this.loadSchemaGuards(
        input.domainGroup,
      );
      const now = this.clock.now();
      const node = OntologyNode.create({
        id: crypto.randomUUID(),
        entityKey,
        domainGroup: input.domainGroup,
        title: input.title,
        summary: input.summary,
        status: input.status ?? "needs-review",
        attributes: input.attributes,
        validFrom,
        validTo,
        pinned: input.pinned ?? false,
        sourceChannel,
        entityTypeMeta,
        actorId,
        now,
      });

      await this.repo.save(node);
      await this.syncRelationsStrict(node, allowedRelationKeys, now);
      await this.repo.appendRevision({
        id: crypto.randomUUID(),
        entityId: node.id,
        revisionNo: node.currentRevisionNo,
        changeType: "created",
        statusSnapshot: node.status,
        attributesSnapshot: node.attributes,
        diffSummary:
          node.status === "verified" ? "초기 항목 생성 및 즉시 반영" : "초기 항목 생성 (검토 대기)",
        reason: input.reason ?? null,
        actorId,
        approvedBy: node.status === "verified" ? actorId : null,
        approvedAt: node.status === "verified" ? now : null,
        sourceChannel,
        createdAt: now,
      });
    });

    return this.getDetailByKey(entityKey);
  }

  async updateEntity(
    entityKey: string,
    input: UpdateOntologyRequest,
    actorId: string | null,
  ): Promise<OntologyEntityDetail> {
    const validFromPatch =
      input.validFrom === undefined ? undefined : parseIsoDateOrNull(input.validFrom);
    const validToPatch =
      input.validTo === undefined ? undefined : parseIsoDateOrNull(input.validTo);

    await this.tx.inWriteTx(async () => {
      const existing = await this.repo.findByKey(entityKey);
      if (!existing) {
        throw new BusinessException(OntologyErrorCode.ENTITY_NOT_FOUND);
      }
      const { entityTypeMeta, allowedRelationKeys } = await this.loadSchemaGuards(
        existing.domainGroup,
      );
      const now = this.clock.now();
      const sourceChannel: KnowledgeSourceChannel = input.sourceChannel ?? existing.sourceChannel;
      const previousStatus = existing.status;
      const previousPinned = existing.pinned;
      existing.update({
        title: input.title,
        summary: input.summary,
        status: input.status,
        attributes: input.attributes,
        validFrom: validFromPatch,
        validTo: validToPatch,
        pinned: input.pinned,
        sourceChannel,
        entityTypeMeta,
        actorId,
        now,
      });

      await this.repo.save(existing);
      await this.syncRelationsStrict(existing, allowedRelationKeys, now);

      const onlyStatusChanged =
        input.attributes === undefined &&
        input.validFrom === undefined &&
        input.validTo === undefined &&
        input.pinned === undefined &&
        input.status !== undefined &&
        input.status !== previousStatus;

      const changeType = onlyStatusChanged ? "status_changed" : "updated";
      const summaryParts: string[] = [];
      if (input.attributes !== undefined) summaryParts.push("속성 수정");
      if (input.title !== undefined || input.summary !== undefined) summaryParts.push("제목·요약 수정");
      if (input.pinned !== undefined && input.pinned !== previousPinned) {
        summaryParts.push(input.pinned ? "핵심 지정" : "핵심 해제");
      }
      if (input.validFrom !== undefined || input.validTo !== undefined) {
        summaryParts.push("유효 기간 수정");
      }
      if (input.status !== undefined && input.status !== previousStatus) {
        summaryParts.push(`상태 변경: ${previousStatus} -> ${existing.status}`);
      }

      await this.repo.appendRevision({
        id: crypto.randomUUID(),
        entityId: existing.id,
        revisionNo: existing.currentRevisionNo,
        changeType,
        statusSnapshot: existing.status,
        attributesSnapshot: existing.attributes,
        diffSummary: summaryParts.join(" · ") || "항목 수정",
        reason: input.reason ?? null,
        actorId,
        approvedBy: existing.status === "verified" ? actorId : null,
        approvedAt: existing.status === "verified" ? now : null,
        sourceChannel,
        createdAt: now,
      });
    });

    return this.getDetailByKey(entityKey);
  }

  /**
   * directApply !== true일 때 기존 verified 원본을 덮어쓰거나 강등하지 않고
   * kb_proposals 큐에 pending 초안을 저장해 원본 무결성을 지킵니다(ADR-0024).
   */
  async proposeChange(input: {
    entityKey: string;
    attributesPatch: Record<string, unknown>;
    reason: string;
    actorId: string;
    sourceChannel?: KnowledgeSourceChannel;
    directApply?: boolean;
    title?: string;
    summary?: string;
    pinned?: boolean;
    validFrom?: string | null;
    validTo?: string | null;
  }): Promise<ProposeChangeResult> {
    const validFromPatch =
      input.validFrom === undefined ? undefined : parseIsoDateOrNull(input.validFrom);
    const validToPatch =
      input.validTo === undefined ? undefined : parseIsoDateOrNull(input.validTo);
    const sourceChannel: KnowledgeSourceChannel = input.sourceChannel ?? "web";

    return this.tx.inWriteTx(async () => {
      const existing = await this.repo.findByKey(input.entityKey);
      if (!existing) {
        throw new BusinessException(OntologyErrorCode.ENTITY_NOT_FOUND);
      }
      const now = this.clock.now();

      if (input.directApply !== true) {
        const entityType = await this.schemaRepo.findEntityTypeBySlug(existing.domainGroup);
        const proposalId = crypto.randomUUID();
        const afterPatch: Record<string, unknown> = {
          attributes: input.attributesPatch,
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.summary !== undefined ? { summary: input.summary } : {}),
          ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
          ...(input.validFrom !== undefined ? { validFrom: input.validFrom } : {}),
          ...(input.validTo !== undefined ? { validTo: input.validTo } : {}),
        };
        const proposal = KbProposal.create({
          id: proposalId,
          entityKey: existing.entityKey,
          domainGroup: existing.domainGroup,
          kind: "update",
          beforeSnapshot: {
            entityKey: existing.entityKey,
            domainGroup: existing.domainGroup,
            title: existing.title,
            summary: existing.summary,
            status: existing.status,
            pinned: existing.pinned,
            validFrom: existing.validFrom?.toISOString() ?? null,
            validTo: existing.validTo?.toISOString() ?? null,
            attributes: structuredClone(existing.attributes as Record<string, unknown>),
          },
          afterPatch,
          reason: input.reason,
          sourceChannel,
          enforceNoRawSecret: entityType?.invariantCode === "secret_no_raw_value",
          proposedBy: input.actorId,
          now,
        });
        await this.proposalRepo.save(proposal);
        return {
          entityKey: existing.entityKey,
          revisionNo: existing.currentRevisionNo,
          status: existing.status,
          proposalId,
          proposalStatus: proposal.status,
        };
      }

      const { entityTypeMeta, allowedRelationKeys } = await this.loadSchemaGuards(
        existing.domainGroup,
      );
      const mergedAttrs = {
        ...existing.attributes,
        ...input.attributesPatch,
      };
      existing.update({
        title: input.title,
        summary: input.summary,
        status: "verified",
        attributes: mergedAttrs,
        validFrom: validFromPatch,
        validTo: validToPatch,
        pinned: input.pinned,
        sourceChannel,
        entityTypeMeta,
        actorId: input.actorId,
        now,
      });

      const changedFields = [
        ...Object.keys(input.attributesPatch),
        ...(input.title !== undefined ? ["title"] : []),
        ...(input.summary !== undefined ? ["summary"] : []),
        ...(input.pinned !== undefined ? ["pinned"] : []),
        ...(input.validFrom !== undefined ? ["validFrom"] : []),
        ...(input.validTo !== undefined ? ["validTo"] : []),
      ];
      const changeSummary = changedFields.join(", ") || "속성·메타데이터 갱신";

      await this.repo.save(existing);
      await this.syncRelationsStrict(existing, allowedRelationKeys, now);
      await this.repo.appendRevision({
        id: crypto.randomUUID(),
        entityId: existing.id,
        revisionNo: existing.currentRevisionNo,
        changeType: "updated",
        statusSnapshot: "verified",
        attributesSnapshot: existing.attributes,
        diffSummary: `직접 지시 즉시 반영: ${changeSummary}`,
        reason: input.reason,
        actorId: input.actorId,
        approvedBy: input.actorId,
        approvedAt: now,
        sourceChannel,
        createdAt: now,
      });

      return {
        entityKey: existing.entityKey,
        revisionNo: existing.currentRevisionNo,
        status: existing.status,
      };
    });
  }

  /**
   * 기존 항목을 덮어쓰지 않고 valid_to로 마감한 뒤 신규 항목에 valid_from을 연결해 과거 이력을 보존합니다.
   */
  async supersedeEntity(input: SupersedeEntityInput): Promise<SupersedeEntityResult> {
    const oldKey = input.oldEntityKey.trim();
    const newKey = input.newEntityKey.trim();
    const explicitEffective = parseIsoDateOrNull(input.effectiveFrom);
    const newValidTo = parseIsoDateOrNull(input.validTo);
    const sourceChannel: KnowledgeSourceChannel = input.sourceChannel ?? "web";

    const supersededValidTo = await this.tx.inWriteTx(async () => {
      const oldNode = await this.repo.findByKey(oldKey);
      if (!oldNode) {
        throw new BusinessException(OntologyErrorCode.ENTITY_NOT_FOUND);
      }
      const duplicate = await this.repo.findByKey(newKey);
      if (duplicate) {
        throw new BusinessException(OntologyErrorCode.ENTITY_ALREADY_EXISTS);
      }

      const targetGroup = input.domainGroup ?? oldNode.domainGroup;
      const { entityTypeMeta, allowedRelationKeys } = await this.loadSchemaGuards(targetGroup);
      const now = this.clock.now();
      const effectiveAt = explicitEffective ?? now;
      const { oldValidTo, newValidFrom } = computeSupersedeWindow(oldNode.validFrom, effectiveAt);

      const newStatus: OntologyStatus = input.directApply === false ? "needs-review" : "verified";
      const newNode = OntologyNode.create({
        id: crypto.randomUUID(),
        entityKey: newKey,
        domainGroup: targetGroup,
        title: input.title ?? oldNode.title,
        summary: input.summary ?? oldNode.summary,
        status: newStatus,
        attributes: input.attributes,
        validFrom: newValidFrom,
        validTo: newValidTo,
        pinned: input.pinned ?? oldNode.pinned,
        sourceChannel,
        entityTypeMeta,
        actorId: input.actorId,
        now,
      });

      oldNode.update({
        validTo: oldValidTo,
        pinned: false,
        sourceChannel,
        actorId: input.actorId,
        now,
      });

      await this.repo.save(oldNode);
      await this.repo.save(newNode);
      await this.syncRelationsStrict(newNode, allowedRelationKeys, now);

      const reasonText = input.reason?.trim() || `${oldKey} -> ${newKey} 교체`;
      await this.repo.appendRevision({
        id: crypto.randomUUID(),
        entityId: oldNode.id,
        revisionNo: oldNode.currentRevisionNo,
        changeType: "updated",
        statusSnapshot: oldNode.status,
        attributesSnapshot: oldNode.attributes,
        diffSummary: `교체 마감(-> ${newKey}, valid_to=${oldValidTo.toISOString().slice(0, 10)})`,
        reason: reasonText,
        actorId: input.actorId,
        approvedBy: newStatus === "verified" ? input.actorId : null,
        approvedAt: newStatus === "verified" ? now : null,
        sourceChannel,
        createdAt: now,
      });

      await this.repo.appendRevision({
        id: crypto.randomUUID(),
        entityId: newNode.id,
        revisionNo: newNode.currentRevisionNo,
        changeType: "created",
        statusSnapshot: newNode.status,
        attributesSnapshot: newNode.attributes,
        diffSummary: `기존 항목(${oldKey}) 교체 생성(valid_from=${newValidFrom.toISOString().slice(0, 10)})`,
        reason: reasonText,
        actorId: input.actorId,
        approvedBy: newNode.status === "verified" ? input.actorId : null,
        approvedAt: newNode.status === "verified" ? now : null,
        sourceChannel,
        createdAt: now,
      });

      return oldValidTo.toISOString();
    });

    const createdEntity = await this.getDetailByKey(newKey);
    return {
      supersededEntityKey: oldKey,
      supersededValidTo,
      createdEntity,
    };
  }

  approveEntity(entityKey: string, actorId: string): Promise<OntologyEntityDetail> {
    return this.updateEntity(
      entityKey,
      { status: "verified", reason: "관리 권한자 승인" },
      actorId,
    );
  }

  async rollbackEntity(
    entityKey: string,
    input: RollbackOntologyRequest,
    actorId: string | null,
  ): Promise<OntologyEntityDetail> {
    await this.tx.inWriteTx(async () => {
      const existing = await this.repo.findByKey(entityKey);
      if (!existing) {
        throw new BusinessException(OntologyErrorCode.ENTITY_NOT_FOUND);
      }
      const targetRev = await this.repo.findRevision(existing.id, input.revisionNo);
      if (!targetRev) {
        throw new BusinessException(OntologyErrorCode.REVISION_NOT_FOUND);
      }
      const { entityTypeMeta, allowedRelationKeys } = await this.loadSchemaGuards(
        existing.domainGroup,
      );
      const now = this.clock.now();
      existing.update({
        status: targetRev.statusSnapshot,
        attributes: targetRev.attributesSnapshot,
        entityTypeMeta,
        actorId,
        now,
      });

      await this.repo.save(existing);
      await this.syncRelationsStrict(existing, allowedRelationKeys, now);
      await this.repo.appendRevision({
        id: crypto.randomUUID(),
        entityId: existing.id,
        revisionNo: existing.currentRevisionNo,
        changeType: "rolled_back",
        statusSnapshot: existing.status,
        attributesSnapshot: existing.attributes,
        diffSummary: `리비전 #${input.revisionNo} 상태로 롤백`,
        reason: input.reason ?? `리비전 #${input.revisionNo} 복원`,
        actorId,
        approvedBy: existing.status === "verified" ? actorId : null,
        approvedAt: existing.status === "verified" ? now : null,
        sourceChannel: "web",
        createdAt: now,
      });
    });

    return this.getDetailByKey(entityKey);
  }

  async deleteEntity(entityKey: string, actorId: string | null): Promise<void> {
    await this.tx.inWriteTx(async () => {
      const existing = await this.repo.findByKey(entityKey);
      if (!existing) {
        throw new BusinessException(OntologyErrorCode.ENTITY_NOT_FOUND);
      }
      const now = this.clock.now();
      existing.softDelete(actorId, now);
      await this.repo.save(existing);
      await this.repo.replaceOutgoingRelations(existing.id, [], now);
      await this.repo.appendRevision({
        id: crypto.randomUUID(),
        entityId: existing.id,
        revisionNo: existing.currentRevisionNo,
        changeType: "deleted",
        statusSnapshot: existing.status,
        attributesSnapshot: existing.attributes,
        diffSummary: "소프트 삭제",
        reason: null,
        actorId,
        approvedBy: null,
        approvedAt: null,
        sourceChannel: existing.sourceChannel,
        createdAt: now,
      });
    });
  }

  async analyzeImpact(entityKey: string, maxDepth = 5): Promise<ImpactReport> {
    const boundedDepth = Math.min(Math.max(1, maxDepth), 10);
    const { root, nodes } = await this.tx.inReadTx(async () => {
      const found = await this.repo.findByKey(entityKey);
      if (!found) {
        throw new BusinessException(OntologyErrorCode.ENTITY_NOT_FOUND);
      }
      const impactNodes = await this.query.findImpactNodes(found.id, boundedDepth);
      return { root: found, nodes: impactNodes };
    });

    const directEntities = nodes.filter((n) => n.depth === 1);
    const transitiveEntities = nodes.filter((n) => n.depth > 1);
    const allKeys = [root.entityKey, ...nodes.map((n) => n.entityKey)];
    const impactedAssets = await this.impactRegistry.collect(allKeys);

    return {
      rootEntityKey: root.entityKey,
      rootTitle: root.title,
      directEntities,
      transitiveEntities,
      impactedAssets,
    };
  }

  getProjectContext(productEntityKey: string | null): Promise<ProjectOntologyBundle> {
    const asOf = this.clock.now();
    return this.tx.inReadTx(async () => {
      const product = productEntityKey
        ? await this.query.findDetailByKey(productEntityKey)
        : null;

      const [allPolicies, allSecrets, allInfra] = await Promise.all([
        this.query.listAllByNamespace("policy", asOf),
        this.query.listAllByNamespace("secret", asOf),
        this.query.listAllByNamespace("infra", asOf),
      ]);

      const relatedPolicyKeys = new Set(
        product?.outgoingRelations
          .filter((r) => r.relationType === "governed_by_policy")
          .map((r) => r.toEntityKey) ?? [],
      );
      const relatedDomainKeys = new Set(
        product?.outgoingRelations
          .filter((r) => r.relationType === "hosting_dns" || r.relationType === "exposes_domain")
          .map((r) => r.toEntityKey) ?? [],
      );

      const policies =
        relatedPolicyKeys.size > 0
          ? allPolicies.filter((p) => relatedPolicyKeys.has(p.entityKey))
          : allPolicies.slice(0, 15);

      const relatedDomains = allInfra.filter(
        (e) =>
          e.domainGroup === "domains" &&
          (relatedDomainKeys.size === 0 || relatedDomainKeys.has(e.entityKey)),
      );

      return {
        product,
        policies,
        relatedDomains,
        relatedSecrets: allSecrets.slice(0, 30),
      };
    });
  }

  private async loadSchemaGuards(domainGroup: string): Promise<{
    entityTypeMeta: EntityTypeConstraintMeta | null;
    allowedRelationKeys: ReadonlySet<string>;
  }> {
    const [entityType, relationTypes] = await Promise.all([
      this.schemaRepo.findEntityTypeBySlug(domainGroup),
      this.schemaRepo.listRelationTypes(),
    ]);
    const entityTypeMeta: EntityTypeConstraintMeta | null = entityType
      ? {
          slug: entityType.slug,
          namespace: entityType.namespace,
          keyPrefix: entityType.keyPrefix,
          requiredFields: entityType.requiredFields,
          invariantCode: entityType.invariantCode,
        }
      : null;
    return {
      entityTypeMeta,
      allowedRelationKeys: new Set(relationTypes.map((r) => r.key)),
    };
  }

  private async syncRelationsStrict(
    node: OntologyNode,
    allowedRelationKeys: ReadonlySet<string>,
    now: Date,
  ): Promise<void> {
    const extracted = node.extractRelations(allowedRelationKeys);
    if (extracted.length === 0) {
      await this.repo.replaceOutgoingRelations(node.id, [], now);
      return;
    }

    const keys = [...new Set(extracted.map((r) => r.toEntityKey))];
    const idMap = await this.repo.findIdMapByKeys(keys);
    const missing = keys.filter((k) => !idMap.has(k));
    if (missing.length > 0) {
      throw new BusinessException(
        OntologyErrorCode.BROKEN_REFERENCE,
        `참조 대상 지식베이스 항목이 존재하지 않습니다: ${missing.join(", ")}`,
        missing.map((k) => ({ field: "attributes", message: `'${k}' 항목을 찾을 수 없습니다.` })),
      );
    }

    await this.repo.replaceOutgoingRelations(
      node.id,
      extracted.map((r) => ({
        toEntityId: idMap.get(r.toEntityKey)!,
        relationType: r.relationType,
        sourceField: r.sourceField,
      })),
      now,
    );
  }
}
