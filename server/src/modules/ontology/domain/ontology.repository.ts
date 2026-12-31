import type { KnowledgeSourceChannel, OntologyStatus } from "../ontology.facade";
import type { OntologyNode } from "./ontology-node";

export interface RevisionInsertInput {
  id: string;
  entityId: string;
  revisionNo: number;
  changeType:
    | "created"
    | "updated"
    | "status_changed"
    | "imported"
    | "rolled_back"
    | "proposed"
    | "deleted";
  statusSnapshot: OntologyStatus;
  attributesSnapshot: Readonly<Record<string, unknown>>;
  diffSummary: string | null;
  reason: string | null;
  actorId: string | null;
  approvedBy: string | null;
  approvedAt: Date | null;
  sourceChannel?: KnowledgeSourceChannel;
  createdAt: Date;
}

export interface RevisionSnapshot {
  revisionNo: number;
  statusSnapshot: OntologyStatus;
  attributesSnapshot: Record<string, unknown>;
}

export interface OntologyRepository {
  findByKey(entityKey: string): Promise<OntologyNode | null>;
  findById(id: string): Promise<OntologyNode | null>;
  findIdMapByKeys(keys: ReadonlyArray<string>): Promise<Map<string, string>>;
  save(node: OntologyNode): Promise<void>;
  replaceOutgoingRelations(
    fromEntityId: string,
    relations: ReadonlyArray<{ toEntityId: string; relationType: string; sourceField: string }>,
    now: Date,
  ): Promise<void>;
  appendRevision(revision: RevisionInsertInput): Promise<void>;
  findRevision(entityId: string, revisionNo: number): Promise<RevisionSnapshot | null>;
}

export const ONTOLOGY_REPOSITORY_TOKEN = Symbol("ONTOLOGY_REPOSITORY");
