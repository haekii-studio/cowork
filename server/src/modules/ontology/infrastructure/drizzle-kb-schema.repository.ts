import { Inject, Injectable } from "@nestjs/common";
import { asc, eq } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import {
  kbConstraints,
  kbEntityTypes,
  kbRelationTypes,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { KbConstraint } from "../domain/schema/kb-constraint";
import { KbEntityType } from "../domain/schema/kb-entity-type";
import { KbRelationType } from "../domain/schema/kb-relation-type";
import type { KbSchemaRepository } from "../domain/schema/kb-schema.repository";

@Injectable()
export class DrizzleKbSchemaRepository implements KbSchemaRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async listEntityTypes(): Promise<KbEntityType[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(kbEntityTypes)
      .orderBy(asc(kbEntityTypes.isCore), asc(kbEntityTypes.slug));
    return rows.map((row) => KbEntityType.reconstitute(row));
  }

  async findEntityTypeBySlug(slug: string): Promise<KbEntityType | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(kbEntityTypes)
      .where(eq(kbEntityTypes.slug, slug.trim().toLowerCase()))
      .limit(1);
    return rows[0] ? KbEntityType.reconstitute(rows[0]) : null;
  }

  async saveEntityType(entityType: KbEntityType): Promise<void> {
    await this.tx
      .current()
      .insert(kbEntityTypes)
      .values({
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
        createdAt: entityType.createdAt,
        updatedAt: entityType.updatedAt,
      })
      .onConflictDoUpdate({
        target: kbEntityTypes.slug,
        set: {
          label: entityType.label,
          icon: entityType.icon,
          description: entityType.description,
          requiredFields: [...entityType.requiredFields],
          optionalFields: [...entityType.optionalFields],
          defaultTemplate: structuredClone(entityType.defaultTemplate as Record<string, unknown>),
          updatedAt: entityType.updatedAt,
        },
      });
  }

  async deleteEntityType(slug: string): Promise<void> {
    await this.tx
      .current()
      .delete(kbEntityTypes)
      .where(eq(kbEntityTypes.slug, slug.trim().toLowerCase()));
  }

  async listRelationTypes(): Promise<KbRelationType[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(kbRelationTypes)
      .orderBy(asc(kbRelationTypes.key));
    return rows.map((row) => KbRelationType.reconstitute(row));
  }

  async findRelationTypeByKey(key: string): Promise<KbRelationType | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(kbRelationTypes)
      .where(eq(kbRelationTypes.key, key.trim().toLowerCase()))
      .limit(1);
    return rows[0] ? KbRelationType.reconstitute(rows[0]) : null;
  }

  async saveRelationType(relationType: KbRelationType): Promise<void> {
    await this.tx
      .current()
      .insert(kbRelationTypes)
      .values({
        key: relationType.key,
        label: relationType.label,
        inverseLabel: relationType.inverseLabel,
        fromTypes: [...relationType.fromTypes],
        toTypes: [...relationType.toTypes],
        description: relationType.description,
        isCore: relationType.isCore,
        createdAt: relationType.createdAt,
      })
      .onConflictDoUpdate({
        target: kbRelationTypes.key,
        set: {
          label: relationType.label,
          inverseLabel: relationType.inverseLabel,
          fromTypes: [...relationType.fromTypes],
          toTypes: [...relationType.toTypes],
          description: relationType.description,
        },
      });
  }

  async deleteRelationType(key: string): Promise<void> {
    await this.tx
      .current()
      .delete(kbRelationTypes)
      .where(eq(kbRelationTypes.key, key.trim().toLowerCase()));
  }

  async listConstraints(): Promise<KbConstraint[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(kbConstraints)
      .orderBy(asc(kbConstraints.code));
    return rows.map((row) => KbConstraint.reconstitute(row));
  }

  async findConstraintById(id: string): Promise<KbConstraint | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(kbConstraints)
      .where(eq(kbConstraints.id, id))
      .limit(1);
    return rows[0] ? KbConstraint.reconstitute(rows[0]) : null;
  }

  async findConstraintByCode(code: string): Promise<KbConstraint | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(kbConstraints)
      .where(eq(kbConstraints.code, code.trim().toLowerCase()))
      .limit(1);
    return rows[0] ? KbConstraint.reconstitute(rows[0]) : null;
  }

  async saveConstraint(constraint: KbConstraint): Promise<void> {
    await this.tx
      .current()
      .insert(kbConstraints)
      .values({
        id: constraint.id,
        code: constraint.code,
        label: constraint.label,
        targetType: constraint.targetType,
        ruleKind: constraint.ruleKind,
        config: structuredClone(constraint.config as Record<string, unknown>),
        isLocked: constraint.isLocked,
        enabled: constraint.enabled,
        createdAt: constraint.createdAt,
        updatedAt: constraint.updatedAt,
      })
      .onConflictDoUpdate({
        target: kbConstraints.id,
        set: {
          label: constraint.label,
          config: structuredClone(constraint.config as Record<string, unknown>),
          enabled: constraint.enabled,
          updatedAt: constraint.updatedAt,
        },
      });
  }
}
