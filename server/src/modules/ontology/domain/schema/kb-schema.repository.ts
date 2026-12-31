import type { KbConstraint } from "./kb-constraint";
import type { KbEntityType } from "./kb-entity-type";
import type { KbRelationType } from "./kb-relation-type";

export interface KbSchemaRepository {
  listEntityTypes(): Promise<KbEntityType[]>;
  findEntityTypeBySlug(slug: string): Promise<KbEntityType | null>;
  saveEntityType(entityType: KbEntityType): Promise<void>;
  deleteEntityType(slug: string): Promise<void>;

  listRelationTypes(): Promise<KbRelationType[]>;
  findRelationTypeByKey(key: string): Promise<KbRelationType | null>;
  saveRelationType(relationType: KbRelationType): Promise<void>;
  deleteRelationType(key: string): Promise<void>;

  listConstraints(): Promise<KbConstraint[]>;
  findConstraintById(id: string): Promise<KbConstraint | null>;
  findConstraintByCode(code: string): Promise<KbConstraint | null>;
  saveConstraint(constraint: KbConstraint): Promise<void>;
}

export const KB_SCHEMA_REPOSITORY_TOKEN = Symbol("KB_SCHEMA_REPOSITORY");
