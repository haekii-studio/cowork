import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { OntologyNode } from "../../domain/ontology-node";
import type { EntityTypeConstraintMeta } from "../../domain/ontology-schema.policy";
import {
  computeSupersedeWindow,
  parseIsoDateOrNull,
} from "../../domain/ontology-temporal.policy";
import {
  ONTOLOGY_REPOSITORY_TOKEN,
  type OntologyRepository,
} from "../../domain/ontology.repository";
import { KbProposal } from "../../domain/proposal/kb-proposal";
import {
  KB_PROPOSAL_REPOSITORY_TOKEN,
  type KbProposalRepository,
} from "../../domain/proposal/kb-proposal.repository";
import {
  KB_SCHEMA_REPOSITORY_TOKEN,
  type KbSchemaRepository,
} from "../../domain/schema/kb-schema.repository";
import type {
  ApproveProposalResult,
  CreateProposalInput,
  KnowledgeProposalStatus,
  KnowledgeProposalView,
} from "../../ontology.facade";
import { OntologyErrorCode } from "../ontology.error-code";
import { ONTOLOGY_QUERY_TOKEN, type OntologyQuery } from "../ontology.query";

@Injectable()
export class KbProposalService {
  constructor(
    @Inject(KB_PROPOSAL_REPOSITORY_TOKEN) private readonly proposalRepo: KbProposalRepository,
    @Inject(ONTOLOGY_REPOSITORY_TOKEN) private readonly ontologyRepo: OntologyRepository,
    @Inject(KB_SCHEMA_REPOSITORY_TOKEN) private readonly schemaRepo: KbSchemaRepository,
    @Inject(ONTOLOGY_QUERY_TOKEN) private readonly query: OntologyQuery,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  listProposals(params?: {
    status?: KnowledgeProposalStatus;
    entityKey?: string;
    limit?: number;
  }): Promise<KnowledgeProposalView[]> {
    return this.tx.inReadTx(() => this.query.listProposals(params));
  }

  async createProposal(input: CreateProposalInput): Promise<KnowledgeProposalView> {
    const proposalId = crypto.randomUUID();
    await this.tx.inWriteTx(async () => {
      const existing = await this.ontologyRepo.findByKey(input.entityKey.trim());
      if (input.kind === "update" && !existing) {
        throw new BusinessException(OntologyErrorCode.ENTITY_NOT_FOUND);
      }

      const beforeSnapshot = existing
        ? {
            entityKey: existing.entityKey,
            domainGroup: existing.domainGroup,
            title: existing.title,
            summary: existing.summary,
            status: existing.status,
            pinned: existing.pinned,
            validFrom: existing.validFrom?.toISOString() ?? null,
            validTo: existing.validTo?.toISOString() ?? null,
            attributes: structuredClone(existing.attributes as Record<string, unknown>),
          }
        : null;

      const targetDomainGroup = existing?.domainGroup ?? input.domainGroup;
      const entityType = await this.schemaRepo.findEntityTypeBySlug(targetDomainGroup);
      const proposal = KbProposal.create({
        id: proposalId,
        entityKey: input.entityKey,
        domainGroup: targetDomainGroup,
        kind: input.kind,
        beforeSnapshot,
        afterPatch: input.afterPatch,
        reason: input.reason,
        sourceChannel: input.sourceChannel ?? "web",
        enforceNoRawSecret: entityType?.invariantCode === "secret_no_raw_value",
        proposedBy: input.actorId,
        now: this.clock.now(),
      });
      await this.proposalRepo.save(proposal);
    });

    const view = await this.tx.inReadTx(() => this.query.findProposalViewById(proposalId));
    if (!view) {
      throw new BusinessException(OntologyErrorCode.PROPOSAL_NOT_FOUND);
    }
    return view;
  }

  async approveProposal(
    id: string,
    input: { mode?: "apply" | "supersede"; reviewNote?: string; actorId: string },
  ): Promise<ApproveProposalResult> {
    const mode = input.mode ?? "apply";

    const outcome = await this.tx.inWriteTx(async () => {
      const proposal = await this.proposalRepo.findById(id);
      if (!proposal) {
        throw new BusinessException(OntologyErrorCode.PROPOSAL_NOT_FOUND);
      }
      if (proposal.status !== "pending") {
        throw new BusinessException(OntologyErrorCode.PROPOSAL_ALREADY_DECIDED);
      }

      const now = this.clock.now();
      const patch = proposal.afterPatch as Record<string, unknown>;
      const relationTypes = await this.schemaRepo.listRelationTypes();
      const allowedRelationKeys = new Set(relationTypes.map((r) => r.key));
      const entityType = await this.schemaRepo.findEntityTypeBySlug(proposal.domainGroup);
      const entityTypeMeta: EntityTypeConstraintMeta | null = entityType
        ? {
            slug: entityType.slug,
            namespace: entityType.namespace,
            keyPrefix: entityType.keyPrefix,
            requiredFields: entityType.requiredFields,
            invariantCode: entityType.invariantCode,
          }
        : null;

      let targetEntityKey = proposal.entityKey;
      let supersededEntityKey: string | undefined;
      let supersededValidTo: string | undefined;

      const patchAttrs =
        patch.attributes && typeof patch.attributes === "object"
          ? (patch.attributes as Record<string, unknown>)
          : patch;
      const patchTitle = typeof patch.title === "string" ? patch.title : undefined;
      const patchSummary = typeof patch.summary === "string" ? patch.summary : undefined;
      const patchPinned = typeof patch.pinned === "boolean" ? patch.pinned : undefined;
      const patchValidFrom =
        patch.validFrom === undefined
          ? undefined
          : parseIsoDateOrNull(patch.validFrom as string | null);
      const patchValidTo =
        patch.validTo === undefined
          ? undefined
          : parseIsoDateOrNull(patch.validTo as string | null);

      const existing = await this.ontologyRepo.findByKey(proposal.entityKey);

      if (proposal.kind === "create" || (!existing && mode === "apply")) {
        if (existing) {
          throw new BusinessException(OntologyErrorCode.ENTITY_ALREADY_EXISTS);
        }
        const created = OntologyNode.create({
          id: crypto.randomUUID(),
          entityKey: proposal.entityKey,
          domainGroup: proposal.domainGroup,
          title: patchTitle,
          summary: patchSummary,
          status: "verified",
          attributes: patchAttrs,
          validFrom: patchValidFrom ?? null,
          validTo: patchValidTo ?? null,
          pinned: patchPinned ?? false,
          sourceChannel: proposal.sourceChannel,
          entityTypeMeta,
          actorId: proposal.proposedBy ?? input.actorId,
          now,
        });
        await this.ontologyRepo.save(created);
        await this.syncRelationsStrict(created, allowedRelationKeys, now);
        await this.ontologyRepo.appendRevision({
          id: crypto.randomUUID(),
          entityId: created.id,
          revisionNo: created.currentRevisionNo,
          changeType: "created",
          statusSnapshot: "verified",
          attributesSnapshot: created.attributes,
          diffSummary: "변경 제안 승인(신규 반영)",
          reason: proposal.reason || input.reviewNote || null,
          actorId: proposal.proposedBy ?? input.actorId,
          approvedBy: input.actorId,
          approvedAt: now,
          sourceChannel: proposal.sourceChannel,
          createdAt: now,
        });
      } else if (mode === "supersede" || proposal.kind === "supersede") {
        if (!existing) {
          throw new BusinessException(OntologyErrorCode.ENTITY_NOT_FOUND);
        }
        const requestedNewKey =
          typeof patch.newEntityKey === "string" && patch.newEntityKey.trim().length > 0
            ? patch.newEntityKey.trim()
            : `${existing.entityKey}-v${existing.currentRevisionNo + 1}`;
        const dup = await this.ontologyRepo.findByKey(requestedNewKey);
        if (dup) {
          throw new BusinessException(OntologyErrorCode.ENTITY_ALREADY_EXISTS);
        }
        const effectiveAt =
          parseIsoDateOrNull(
            typeof patch.effectiveFrom === "string" ? patch.effectiveFrom : undefined,
          ) ?? now;
        const { oldValidTo, newValidFrom } = computeSupersedeWindow(existing.validFrom, effectiveAt);

        // 부분 패치 제안(kind=update)을 무중단 교체로 승인할 때도 기존 필수·선택 속성이 유실되지 않도록 병합합니다.
        const nextAttrs =
          proposal.kind === "supersede" && patch.attributes && typeof patch.attributes === "object"
            ? (patch.attributes as Record<string, unknown>)
            : { ...(existing.attributes as Record<string, unknown>), ...patchAttrs };
        const replacement = OntologyNode.create({
          id: crypto.randomUUID(),
          entityKey: requestedNewKey,
          domainGroup: existing.domainGroup,
          title: patchTitle ?? existing.title,
          summary: patchSummary ?? existing.summary,
          status: "verified",
          attributes: nextAttrs,
          validFrom: newValidFrom,
          validTo: patchValidTo ?? null,
          pinned: patchPinned ?? existing.pinned,
          sourceChannel: proposal.sourceChannel,
          entityTypeMeta,
          actorId: proposal.proposedBy ?? input.actorId,
          now,
        });
        existing.update({
          validTo: oldValidTo,
          pinned: false,
          sourceChannel: proposal.sourceChannel,
          actorId: input.actorId,
          now,
        });

        await this.ontologyRepo.save(existing);
        await this.ontologyRepo.save(replacement);
        await this.syncRelationsStrict(replacement, allowedRelationKeys, now);

        const reasonText = proposal.reason || input.reviewNote || `${existing.entityKey} -> ${requestedNewKey} 교체 승인`;
        await this.ontologyRepo.appendRevision({
          id: crypto.randomUUID(),
          entityId: existing.id,
          revisionNo: existing.currentRevisionNo,
          changeType: "updated",
          statusSnapshot: existing.status,
          attributesSnapshot: existing.attributes,
          diffSummary: `변경 제안 교체 마감(-> ${requestedNewKey}, valid_to=${oldValidTo.toISOString().slice(0, 10)})`,
          reason: reasonText,
          actorId: input.actorId,
          approvedBy: input.actorId,
          approvedAt: now,
          sourceChannel: proposal.sourceChannel,
          createdAt: now,
        });
        await this.ontologyRepo.appendRevision({
          id: crypto.randomUUID(),
          entityId: replacement.id,
          revisionNo: replacement.currentRevisionNo,
          changeType: "created",
          statusSnapshot: "verified",
          attributesSnapshot: replacement.attributes,
          diffSummary: `변경 제안 무중단 교체 생성(valid_from=${newValidFrom.toISOString().slice(0, 10)})`,
          reason: reasonText,
          actorId: proposal.proposedBy ?? input.actorId,
          approvedBy: input.actorId,
          approvedAt: now,
          sourceChannel: proposal.sourceChannel,
          createdAt: now,
        });

        targetEntityKey = requestedNewKey;
        supersededEntityKey = existing.entityKey;
        supersededValidTo = oldValidTo.toISOString();
      } else {
        if (!existing) {
          throw new BusinessException(OntologyErrorCode.ENTITY_NOT_FOUND);
        }
        const mergedAttrs = {
          ...(existing.attributes as Record<string, unknown>),
          ...patchAttrs,
        };
        existing.update({
          title: patchTitle,
          summary: patchSummary,
          status: "verified",
          attributes: mergedAttrs,
          validFrom: patchValidFrom,
          validTo: patchValidTo,
          pinned: patchPinned,
          sourceChannel: proposal.sourceChannel,
          entityTypeMeta,
          actorId: proposal.proposedBy ?? input.actorId,
          now,
        });
        await this.ontologyRepo.save(existing);
        await this.syncRelationsStrict(existing, allowedRelationKeys, now);
        await this.ontologyRepo.appendRevision({
          id: crypto.randomUUID(),
          entityId: existing.id,
          revisionNo: existing.currentRevisionNo,
          changeType: "updated",
          statusSnapshot: "verified",
          attributesSnapshot: existing.attributes,
          diffSummary: `변경 제안 승인 반영: ${Object.keys(patchAttrs).join(", ") || "속성 갱신"}`,
          reason: proposal.reason || input.reviewNote || null,
          actorId: proposal.proposedBy ?? input.actorId,
          approvedBy: input.actorId,
          approvedAt: now,
          sourceChannel: proposal.sourceChannel,
          createdAt: now,
        });
      }

      proposal.approve(input.actorId, input.reviewNote, now);
      await this.proposalRepo.save(proposal);

      return { targetEntityKey, supersededEntityKey, supersededValidTo };
    });

    const [proposalView, entityView] = await this.tx.inReadTx(() =>
      Promise.all([
        this.query.findProposalViewById(id),
        this.query.findDetailByKey(outcome.targetEntityKey),
      ]),
    );
    if (!proposalView || !entityView) {
      throw new BusinessException(OntologyErrorCode.ENTITY_NOT_FOUND);
    }

    return {
      proposal: proposalView,
      mode: mode === "supersede" || outcome.supersededEntityKey ? "supersede" : "apply",
      entity: entityView,
      supersededEntityKey: outcome.supersededEntityKey,
      supersededValidTo: outcome.supersededValidTo,
    };
  }

  async rejectProposal(
    id: string,
    input: { reviewNote?: string; actorId: string },
  ): Promise<KnowledgeProposalView> {
    await this.tx.inWriteTx(async () => {
      const proposal = await this.proposalRepo.findById(id);
      if (!proposal) {
        throw new BusinessException(OntologyErrorCode.PROPOSAL_NOT_FOUND);
      }
      if (proposal.status !== "pending") {
        throw new BusinessException(OntologyErrorCode.PROPOSAL_ALREADY_DECIDED);
      }
      proposal.reject(input.actorId, input.reviewNote, this.clock.now());
      await this.proposalRepo.save(proposal);
    });

    const view = await this.tx.inReadTx(() => this.query.findProposalViewById(id));
    if (!view) {
      throw new BusinessException(OntologyErrorCode.PROPOSAL_NOT_FOUND);
    }
    return view;
  }

  private async syncRelationsStrict(
    node: OntologyNode,
    allowedRelationKeys: ReadonlySet<string>,
    now: Date,
  ): Promise<void> {
    const extracted = node.extractRelations(allowedRelationKeys);
    if (extracted.length === 0) {
      await this.ontologyRepo.replaceOutgoingRelations(node.id, [], now);
      return;
    }
    const keys = [...new Set(extracted.map((r) => r.toEntityKey))];
    const idMap = await this.ontologyRepo.findIdMapByKeys(keys);
    const missing = keys.filter((k) => !idMap.has(k));
    if (missing.length > 0) {
      throw new BusinessException(
        OntologyErrorCode.BROKEN_REFERENCE,
        `참조 대상 지식베이스 항목이 존재하지 않습니다: ${missing.join(", ")}`,
        missing.map((k) => ({ field: "attributes", message: `'${k}' 항목을 찾을 수 없습니다.` })),
      );
    }
    await this.ontologyRepo.replaceOutgoingRelations(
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
