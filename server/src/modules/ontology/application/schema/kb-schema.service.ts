import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { KbConstraint } from "../../domain/schema/kb-constraint";
import { KbEntityType } from "../../domain/schema/kb-entity-type";
import { KbRelationType } from "../../domain/schema/kb-relation-type";
import {
  KB_SCHEMA_REPOSITORY_TOKEN,
  type KbSchemaRepository,
} from "../../domain/schema/kb-schema.repository";
import type {
  CreateConstraintInput,
  CreateEntityTypeInput,
  CreateRelationTypeInput,
  KnowledgeConstraintView,
  KnowledgeEntityTypeView,
  KnowledgeRelationTypeView,
  KnowledgeSchemaView,
  UpdateConstraintInput,
  UpdateEntityTypeInput,
} from "../../ontology.facade";
import { OntologyErrorCode } from "../ontology.error-code";
import { ONTOLOGY_QUERY_TOKEN, type OntologyQuery } from "../ontology.query";

@Injectable()
export class KbSchemaService {
  constructor(
    @Inject(KB_SCHEMA_REPOSITORY_TOKEN) private readonly schemaRepo: KbSchemaRepository,
    @Inject(ONTOLOGY_QUERY_TOKEN) private readonly query: OntologyQuery,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  getSchema(): Promise<KnowledgeSchemaView> {
    return this.tx.inReadTx(() => this.query.getSchema());
  }

  createEntityType(input: CreateEntityTypeInput): Promise<KnowledgeEntityTypeView> {
    return this.tx.inWriteTx(async () => {
      const slug = input.slug.trim().toLowerCase();
      const existing = await this.schemaRepo.findEntityTypeBySlug(slug);
      if (existing) {
        throw new BusinessException(OntologyErrorCode.SCHEMA_TYPE_ALREADY_EXISTS);
      }
      const created = KbEntityType.create({
        slug,
        namespace: input.namespace,
        label: input.label,
        keyPrefix: input.keyPrefix,
        icon: input.icon,
        description: input.description,
        isCore: false,
        requiredFields: input.requiredFields,
        optionalFields: input.optionalFields,
        defaultTemplate: input.defaultTemplate,
        invariantCode: input.invariantCode,
        now: this.clock.now(),
      });
      await this.schemaRepo.saveEntityType(created);
      return KbSchemaService.toEntityTypeView(created);
    });
  }

  updateEntityType(slug: string, input: UpdateEntityTypeInput): Promise<KnowledgeEntityTypeView> {
    return this.tx.inWriteTx(async () => {
      const existing = await this.schemaRepo.findEntityTypeBySlug(slug);
      if (!existing) {
        throw new BusinessException(OntologyErrorCode.SCHEMA_TYPE_NOT_FOUND);
      }
      existing.update({
        label: input.label,
        icon: input.icon,
        description: input.description,
        requiredFields: input.requiredFields,
        optionalFields: input.optionalFields,
        defaultTemplate: input.defaultTemplate,
        now: this.clock.now(),
      });
      await this.schemaRepo.saveEntityType(existing);
      return KbSchemaService.toEntityTypeView(existing);
    });
  }

  deleteEntityType(slug: string): Promise<void> {
    return this.tx.inWriteTx(async () => {
      const existing = await this.schemaRepo.findEntityTypeBySlug(slug);
      if (!existing) {
        throw new BusinessException(OntologyErrorCode.SCHEMA_TYPE_NOT_FOUND);
      }
      existing.assertDeletable();
      await this.schemaRepo.deleteEntityType(existing.slug);
    });
  }

  createRelationType(input: CreateRelationTypeInput): Promise<KnowledgeRelationTypeView> {
    return this.tx.inWriteTx(async () => {
      const key = input.key.trim().toLowerCase();
      const existing = await this.schemaRepo.findRelationTypeByKey(key);
      if (existing) {
        throw new BusinessException(OntologyErrorCode.RELATION_TYPE_ALREADY_EXISTS);
      }
      const created = KbRelationType.create({
        key,
        label: input.label,
        inverseLabel: input.inverseLabel,
        fromTypes: input.fromTypes,
        toTypes: input.toTypes,
        description: input.description,
        isCore: false,
        now: this.clock.now(),
      });
      await this.schemaRepo.saveRelationType(created);
      return KbSchemaService.toRelationTypeView(created);
    });
  }

  deleteRelationType(key: string): Promise<void> {
    return this.tx.inWriteTx(async () => {
      const existing = await this.schemaRepo.findRelationTypeByKey(key);
      if (!existing) {
        throw new BusinessException(OntologyErrorCode.RELATION_TYPE_NOT_FOUND);
      }
      existing.assertDeletable();
      await this.schemaRepo.deleteRelationType(existing.key);
    });
  }

  createConstraint(input: CreateConstraintInput): Promise<KnowledgeConstraintView> {
    return this.tx.inWriteTx(async () => {
      const code = input.code.trim().toLowerCase();
      const existing = await this.schemaRepo.findConstraintByCode(code);
      if (existing) {
        throw new BusinessException(OntologyErrorCode.CONSTRAINT_ALREADY_EXISTS);
      }
      const created = KbConstraint.create({
        id: `custom-${crypto.randomUUID()}`,
        code,
        label: input.label,
        targetType: input.targetType,
        ruleKind: input.ruleKind,
        config: input.config,
        isLocked: false,
        enabled: input.enabled,
        now: this.clock.now(),
      });
      await this.schemaRepo.saveConstraint(created);
      return KbSchemaService.toConstraintView(created);
    });
  }

  updateConstraint(id: string, input: UpdateConstraintInput): Promise<KnowledgeConstraintView> {
    return this.tx.inWriteTx(async () => {
      const existing = await this.schemaRepo.findConstraintById(id);
      if (!existing) {
        throw new BusinessException(OntologyErrorCode.CONSTRAINT_NOT_FOUND);
      }
      existing.update({
        label: input.label,
        config: input.config,
        enabled: input.enabled,
        now: this.clock.now(),
      });
      await this.schemaRepo.saveConstraint(existing);
      return KbSchemaService.toConstraintView(existing);
    });
  }

  private static toEntityTypeView(entityType: KbEntityType): KnowledgeEntityTypeView {
    return {
      slug: entityType.slug,
      namespace: entityType.namespace,
      label: entityType.label,
      keyPrefix: entityType.keyPrefix,
      icon: entityType.icon,
      description: entityType.description,
      isCore: entityType.isCore,
      requiredFields: [...entityType.requiredFields],
      optionalFields: [...entityType.optionalFields],
      defaultTemplate: structuredClone(entityType.defaultTemplate as Record<string, unknown>),
      invariantCode: entityType.invariantCode,
      createdAt: entityType.createdAt.toISOString(),
      updatedAt: entityType.updatedAt.toISOString(),
    };
  }

  private static toRelationTypeView(rel: KbRelationType): KnowledgeRelationTypeView {
    return {
      key: rel.key,
      label: rel.label,
      inverseLabel: rel.inverseLabel,
      fromTypes: [...rel.fromTypes],
      toTypes: [...rel.toTypes],
      description: rel.description,
      isCore: rel.isCore,
      createdAt: rel.createdAt.toISOString(),
    };
  }

  private static toConstraintView(constraint: KbConstraint): KnowledgeConstraintView {
    return {
      id: constraint.id,
      code: constraint.code,
      label: constraint.label,
      targetType: constraint.targetType,
      ruleKind: constraint.ruleKind,
      config: structuredClone(constraint.config as Record<string, unknown>),
      isLocked: constraint.isLocked,
      enabled: constraint.enabled,
      createdAt: constraint.createdAt.toISOString(),
      updatedAt: constraint.updatedAt.toISOString(),
    };
  }
}
