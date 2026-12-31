import type { CursorSlice } from "../../../shared/persistence/cursor";
import type { ReviewEntityRecord } from "../domain/ontology-temporal.policy";
import type { RelationEdgeDigest } from "../domain/schema/kb-constraint.policy";
import type {
  ImpactNode,
  KnowledgeProposalStatus,
  KnowledgeProposalView,
  KnowledgeSchemaView,
  OntologyEntityDetail,
  OntologyEntitySummary,
  OntologySearchParams,
  PinnedKnowledgeIndexItem,
} from "../ontology.facade";
import type { GlobalRevisionView, OntologyStatsView, RevisionView } from "./ontology.views";

export interface OntologyQuery {
  search(params: OntologySearchParams): Promise<CursorSlice<OntologyEntitySummary>>;
  findDetailByKey(entityKey: string): Promise<OntologyEntityDetail | null>;
  findSummariesByKeys(keys: ReadonlyArray<string>): Promise<Map<string, OntologyEntitySummary>>;
  listRevisions(entityId: string): Promise<RevisionView[]>;
  listGlobalRevisions(limit: number): Promise<GlobalRevisionView[]>;
  findImpactNodes(rootEntityId: string, maxDepth: number): Promise<ImpactNode[]>;
  getStats(asOf: Date): Promise<OntologyStatsView>;
  listAllByNamespace(namespace: string, asOf: Date): Promise<OntologyEntitySummary[]>;
  listPinnedValid(
    asOf: Date,
    limit: number,
  ): Promise<{ items: PinnedKnowledgeIndexItem[]; totalPinnedCount: number }>;
  listAllActiveForReview(): Promise<ReviewEntityRecord[]>;
  listAllActiveRelationDigests(): Promise<RelationEdgeDigest[]>;
  getSchema(): Promise<KnowledgeSchemaView>;
  listProposals(params?: {
    status?: KnowledgeProposalStatus;
    entityKey?: string;
    limit?: number;
  }): Promise<KnowledgeProposalView[]>;
  findProposalViewById(id: string): Promise<KnowledgeProposalView | null>;
}

export const ONTOLOGY_QUERY_TOKEN = Symbol("ONTOLOGY_QUERY");
