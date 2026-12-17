import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../shared/domain/clock";
import { BusinessException } from "../../../shared/error/business-exception";
import type { CursorSlice } from "../../../shared/persistence/cursor";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { OntologyNode } from "../domain/ontology-node";
import {
  ONTOLOGY_REPOSITORY_TOKEN,
  type OntologyRepository,
} from "../domain/ontology.repository";
import { parseHqLayer1YamlDocuments } from "../domain/yaml-seed.parser";
import type { ExternalImpactRegistry } from "../external-impact.registry";
import {
  EXTERNAL_IMPACT_REGISTRY_TOKEN,
  type ImpactReport,
  type OntologyEntityDetail,
  type OntologyEntitySummary,
  type OntologySearchParams,
  type OntologyStatus,
  type ProjectOntologyBundle,
} from "../ontology.facade";
import { OntologyErrorCode } from "./ontology.error-code";
import { ONTOLOGY_QUERY_TOKEN, type OntologyQuery } from "./ontology.query";
import type {
  CreateOntologyRequest,
  ImportYamlRequest,
  RollbackOntologyRequest,
  UpdateOntologyRequest,
} from "./ontology.requests";
import type { OntologyStatsView, RevisionView, YamlImportView } from "./ontology.views";

@Injectable()
export class OntologyService {
  constructor(
    @Inject(ONTOLOGY_REPOSITORY_TOKEN) private readonly repo: OntologyRepository,
    @Inject(ONTOLOGY_QUERY_TOKEN) private readonly query: OntologyQuery,
    @Inject(EXTERNAL_IMPACT_REGISTRY_TOKEN)
    private readonly impactRegistry: ExternalImpactRegistry,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  search(params: OntologySearchParams): Promise<CursorSlice<OntologyEntitySummary>> {
    return this.tx.inReadTx(() => this.query.search(params));
  }

  getStats(): Promise<OntologyStatsView> {
    return this.tx.inReadTx(() => this.query.getStats());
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
    await this.tx.inWriteTx(async () => {
      const existing = await this.repo.findByKey(entityKey);
      if (existing) {
        throw new BusinessException(OntologyErrorCode.ENTITY_ALREADY_EXISTS);
      }
      const now = this.clock.now();
      const node = OntologyNode.create({
        id: crypto.randomUUID(),
        entityKey,
        domainGroup: input.domainGroup,
        title: input.title,
        summary: input.summary,
        status: input.status,
        attributes: input.attributes,
        actorId,
        now,
      });

      await this.repo.save(node);
      await this.syncRelationsStrict(node, now);
      await this.repo.appendRevision({
        id: crypto.randomUUID(),
        entityId: node.id,
        revisionNo: node.currentRevisionNo,
        changeType: "created",
        statusSnapshot: node.status,
        attributesSnapshot: node.attributes,
        diffSummary: "초기 엔티티 생성",
        reason: input.reason ?? null,
        actorId,
        approvedBy: node.status === "verified" ? actorId : null,
        approvedAt: node.status === "verified" ? now : null,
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
    await this.tx.inWriteTx(async () => {
      const existing = await this.repo.findByKey(entityKey);
      if (!existing) {
        throw new BusinessException(OntologyErrorCode.ENTITY_NOT_FOUND);
      }
      const now = this.clock.now();
      const previousStatus = existing.status;
      existing.update({
        title: input.title,
        summary: input.summary,
        status: input.status,
        attributes: input.attributes,
        actorId,
        now,
      });

      await this.repo.save(existing);
      await this.syncRelationsStrict(existing, now);

      const changeType =
        input.attributes === undefined && input.status && input.status !== previousStatus
          ? "status_changed"
          : "updated";

      await this.repo.appendRevision({
        id: crypto.randomUUID(),
        entityId: existing.id,
        revisionNo: existing.currentRevisionNo,
        changeType,
        statusSnapshot: existing.status,
        attributesSnapshot: existing.attributes,
        diffSummary:
          changeType === "status_changed"
            ? `상태 변경: ${previousStatus} -> ${existing.status}`
            : "속성 수정",
        reason: input.reason ?? null,
        actorId,
        approvedBy: existing.status === "verified" ? actorId : null,
        approvedAt: existing.status === "verified" ? now : null,
        createdAt: now,
      });
    });

    return this.getDetailByKey(entityKey);
  }

  async proposeChange(input: {
    entityKey: string;
    attributesPatch: Record<string, unknown>;
    reason: string;
    actorId: string;
  }): Promise<{ entityKey: string; revisionNo: number; status: OntologyStatus }> {
    return this.tx.inWriteTx(async () => {
      const existing = await this.repo.findByKey(input.entityKey);
      if (!existing) {
        throw new BusinessException(OntologyErrorCode.ENTITY_NOT_FOUND);
      }
      const now = this.clock.now();
      const mergedAttrs = {
        ...existing.attributes,
        ...input.attributesPatch,
      };
      existing.update({
        status: "needs-review",
        attributes: mergedAttrs,
        actorId: input.actorId,
        now,
      });

      await this.repo.save(existing);
      await this.syncRelationsStrict(existing, now);
      await this.repo.appendRevision({
        id: crypto.randomUUID(),
        entityId: existing.id,
        revisionNo: existing.currentRevisionNo,
        changeType: "proposed",
        statusSnapshot: "needs-review",
        attributesSnapshot: existing.attributes,
        diffSummary: `에이전트 변경 제안 (검토 대기): ${Object.keys(input.attributesPatch).join(", ")}`,
        reason: input.reason,
        actorId: input.actorId,
        approvedBy: null,
        approvedAt: null,
        createdAt: now,
      });

      return {
        entityKey: existing.entityKey,
        revisionNo: existing.currentRevisionNo,
        status: existing.status,
      };
    });
  }

  approveEntity(entityKey: string, actorId: string): Promise<OntologyEntityDetail> {
    return this.updateEntity(
      entityKey,
      { status: "verified", reason: "오너/관리자 승인" },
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
      const now = this.clock.now();
      existing.update({
        status: targetRev.statusSnapshot,
        attributes: targetRev.attributesSnapshot,
        actorId,
        now,
      });

      await this.repo.save(existing);
      await this.syncRelationsStrict(existing, now);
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
    return this.tx.inReadTx(async () => {
      const product = productEntityKey
        ? await this.query.findDetailByKey(productEntityKey)
        : null;

      const [allPolicies, allSecrets, allInfra] = await Promise.all([
        this.query.listAllByNamespace("policy"),
        this.query.listAllByNamespace("secret"),
        this.query.listAllByNamespace("infra"),
      ]);

      const relatedPolicyKeys = new Set(
        product?.outgoingRelations
          .filter((r) => r.relationType === "governed_by_policy")
          .map((r) => r.toEntityKey) ?? [],
      );
      const relatedDomainKeys = new Set(
        product?.outgoingRelations
          .filter((r) => r.relationType === "hosting_dns")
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

  async importSeedYaml(
    files: ImportYamlRequest["files"],
    actorId: string | null,
  ): Promise<YamlImportView> {
    const parsedItems = parseHqLayer1YamlDocuments(files);
    const warnings: string[] = [];

    return this.tx.inWriteTx(async () => {
      const now = this.clock.now();
      let created = 0;
      let updated = 0;
      const savedNodes: OntologyNode[] = [];

      for (const item of parsedItems) {
        const existing = await this.repo.findByKey(item.entityKey);
        if (!existing) {
          const node = OntologyNode.create({
            id: crypto.randomUUID(),
            entityKey: item.entityKey,
            domainGroup: item.domainGroup,
            status: item.status,
            attributes: item.attributes,
            actorId,
            now,
          });
          await this.repo.save(node);
          await this.repo.appendRevision({
            id: crypto.randomUUID(),
            entityId: node.id,
            revisionNo: node.currentRevisionNo,
            changeType: "imported",
            statusSnapshot: node.status,
            attributesSnapshot: node.attributes,
            diffSummary: "YAML 시드 임포트(신규)",
            reason: "YAML 시드 임포트",
            actorId,
            approvedBy: node.status === "verified" ? actorId : null,
            approvedAt: node.status === "verified" ? now : null,
            createdAt: now,
          });
          savedNodes.push(node);
          created++;
        } else {
          existing.update({
            status: item.status,
            attributes: item.attributes,
            actorId,
            now,
          });
          await this.repo.save(existing);
          await this.repo.appendRevision({
            id: crypto.randomUUID(),
            entityId: existing.id,
            revisionNo: existing.currentRevisionNo,
            changeType: "imported",
            statusSnapshot: existing.status,
            attributesSnapshot: existing.attributes,
            diffSummary: "YAML 시드 임포트(갱신)",
            reason: "YAML 시드 임포트",
            actorId,
            approvedBy: existing.status === "verified" ? actorId : null,
            approvedAt: existing.status === "verified" ? now : null,
            createdAt: now,
          });
          savedNodes.push(existing);
          updated++;
        }
      }

      const allTargetKeys = [
        ...new Set(savedNodes.flatMap((n) => n.extractRelations().map((r) => r.toEntityKey))),
      ];
      const targetIdMap = await this.repo.findIdMapByKeys(allTargetKeys);

      for (const node of savedNodes) {
        const extracted = node.extractRelations();
        const resolved: Array<{ toEntityId: string; relationType: string; sourceField: string }> =
          [];
        for (const rel of extracted) {
          const toEntityId = targetIdMap.get(rel.toEntityKey);
          if (!toEntityId) {
            warnings.push(
              `[미해소 참조] ${node.entityKey} (${rel.sourceField}) -> '${rel.toEntityKey}' 대상이 DB에 없습니다.`,
            );
            continue;
          }
          resolved.push({
            toEntityId,
            relationType: rel.relationType,
            sourceField: rel.sourceField,
          });
        }
        await this.repo.replaceOutgoingRelations(node.id, resolved, now);
      }

      return {
        created,
        updated,
        warnings,
        entityKeys: savedNodes.map((n) => n.entityKey),
      };
    });
  }

  private async syncRelationsStrict(node: OntologyNode, now: Date): Promise<void> {
    const extracted = node.extractRelations();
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
        `참조 대상 레이어 1 엔티티가 존재하지 않습니다: ${missing.join(", ")}`,
        missing.map((k) => ({ field: "attributes", message: `'${k}' 엔티티를 찾을 수 없습니다.` })),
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
