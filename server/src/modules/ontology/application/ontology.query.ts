import type { CursorSlice } from "../../../shared/persistence/cursor";
import type { ReviewEntityRecord } from "../domain/ontology-temporal.policy";
import type {
  ImpactNode,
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
}

export const ONTOLOGY_QUERY_TOKEN = Symbol("ONTOLOGY_QUERY");
