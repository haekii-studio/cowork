import type { EntityData } from "../../../shared/domain/entity-data";
import type {
  OntologyDomainGroup,
  OntologyNamespace,
  OntologyStatus,
} from "../ontology.facade";
import {
  buildSearchText,
  deriveTitleAndSummary,
  extractRelationsFromAttributes,
  inferNamespaceFromKey,
  validateOntologyAttributes,
  type ExtractedRelation,
} from "./ontology-schema.policy";

export class OntologyNode {
  readonly id!: string;
  readonly entityKey!: string;
  readonly namespace!: OntologyNamespace;
  readonly domainGroup!: OntologyDomainGroup;
  readonly title!: string;
  readonly summary!: string;
  readonly status!: OntologyStatus;
  readonly attributes!: Readonly<Record<string, unknown>>;
  readonly searchText!: string;
  readonly currentRevisionNo!: number;
  readonly createdBy!: string | null;
  readonly updatedBy!: string | null;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<OntologyNode>) {
    Object.assign(this, {
      ...data,
      attributes: Object.freeze(structuredClone(data.attributes)),
    });
  }

  static create(params: {
    id: string;
    entityKey: string;
    domainGroup: OntologyDomainGroup;
    title?: string;
    summary?: string;
    status?: OntologyStatus;
    attributes: Record<string, unknown>;
    actorId: string | null;
    now: Date;
  }): OntologyNode {
    const entityKey = params.entityKey.trim();
    validateOntologyAttributes({
      entityKey,
      domainGroup: params.domainGroup,
      attributes: params.attributes,
    });
    const namespace = inferNamespaceFromKey(entityKey);
    const { title, summary } = deriveTitleAndSummary(
      entityKey,
      params.domainGroup,
      params.attributes,
      params.title,
      params.summary,
    );
    const searchText = buildSearchText(entityKey, title, summary, params.attributes);
    return new OntologyNode({
      id: params.id,
      entityKey,
      namespace,
      domainGroup: params.domainGroup,
      title,
      summary,
      status: params.status ?? "needs-review",
      attributes: params.attributes,
      searchText,
      currentRevisionNo: 1,
      createdBy: params.actorId,
      updatedBy: params.actorId,
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<OntologyNode>): OntologyNode {
    return new OntologyNode(row);
  }

  extractRelations(): ExtractedRelation[] {
    return extractRelationsFromAttributes(this.domainGroup, this.attributes as Record<string, unknown>);
  }

  update(params: {
    title?: string;
    summary?: string;
    status?: OntologyStatus;
    attributes?: Record<string, unknown>;
    actorId: string | null;
    now: Date;
  }): void {
    const nextAttributes =
      params.attributes ?? structuredClone(this.attributes as Record<string, unknown>);
    validateOntologyAttributes({
      entityKey: this.entityKey,
      domainGroup: this.domainGroup,
      attributes: nextAttributes,
    });
    const { title, summary } = deriveTitleAndSummary(
      this.entityKey,
      this.domainGroup,
      nextAttributes,
      params.title ?? this.title,
      params.summary ?? this.summary,
    );
    this.assign({
      title,
      summary,
      status: params.status ?? this.status,
      attributes: Object.freeze(structuredClone(nextAttributes)),
      searchText: buildSearchText(this.entityKey, title, summary, nextAttributes),
      currentRevisionNo: this.currentRevisionNo + 1,
      updatedBy: params.actorId,
      updatedAt: params.now,
    });
  }

  softDelete(actorId: string | null, now: Date): void {
    this.assign({
      currentRevisionNo: this.currentRevisionNo + 1,
      updatedBy: actorId,
      updatedAt: now,
      deletedAt: now,
    });
  }

  private assign(patch: Partial<EntityData<OntologyNode>>): void {
    Object.assign(this, patch);
  }
}
