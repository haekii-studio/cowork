import type { CursorSlice } from "../../../shared/persistence/cursor";
import type {
  ImpactNode,
  OntologyEntityDetail,
  OntologyEntitySummary,
  OntologySearchParams,
} from "../ontology.facade";
import type { OntologyStatsView, RevisionView } from "./ontology.views";

export interface OntologyQuery {
  search(params: OntologySearchParams): Promise<CursorSlice<OntologyEntitySummary>>;
  findDetailByKey(entityKey: string): Promise<OntologyEntityDetail | null>;
  findSummariesByKeys(keys: ReadonlyArray<string>): Promise<Map<string, OntologyEntitySummary>>;
  listRevisions(entityId: string): Promise<RevisionView[]>;
  findImpactNodes(rootEntityId: string, maxDepth: number): Promise<ImpactNode[]>;
  getStats(): Promise<OntologyStatsView>;
  listAllByNamespace(namespace: string): Promise<OntologyEntitySummary[]>;
}

export const ONTOLOGY_QUERY_TOKEN = Symbol("ONTOLOGY_QUERY");
