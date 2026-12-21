import type { CursorSlice } from "../../shared/persistence/cursor";

export type OntologyNamespace =
  | "infra"
  | "secret"
  | "product"
  | "policy"
  | "role"
  | "glossary"
  | "hr";

export type OntologyDomainGroup =
  | "domains"
  | "accounts"
  | "secrets"
  | "products"
  | "policies"
  | "roles"
  | "glossary"
  | "hr";

export type OntologyStatus = "verified" | "inferred" | "needs-review";

export interface OntologyEntitySummary {
  id: string;
  entityKey: string;
  namespace: OntologyNamespace;
  domainGroup: OntologyDomainGroup;
  title: string;
  summary: string;
  status: OntologyStatus;
  currentRevisionNo: number;
  updatedAt: string;
}

export interface OntologyRelationEdge {
  fromEntityKey: string;
  fromDomainGroup: OntologyDomainGroup;
  toEntityKey: string;
  toDomainGroup: OntologyDomainGroup;
  relationType: string;
  sourceField: string;
}

export interface OntologyEntityDetail extends OntologyEntitySummary {
  attributes: Record<string, unknown>;
  outgoingRelations: OntologyRelationEdge[];
  incomingRelations: OntologyRelationEdge[];
  createdAt: string;
}

export interface ImpactNode {
  entityKey: string;
  title: string;
  domainGroup: OntologyDomainGroup;
  status: OntologyStatus;
  depth: number;
  viaRelationType: string;
  viaSourceField: string;
  path: string[];
}

export interface ExternalImpactAsset {
  assetType: "guide" | "skill" | "mcp" | "bundle" | "app" | "feed_source";
  canonicalKey: string;
  title: string;
  refField: string;
  viaEntityKey: string;
  depth: number;
}

export interface ImpactReport {
  rootEntityKey: string;
  rootTitle: string;
  directEntities: ImpactNode[];
  transitiveEntities: ImpactNode[];
  impactedAssets: ExternalImpactAsset[];
}

export interface ProjectOntologyBundle {
  product: OntologyEntityDetail | null;
  policies: OntologyEntitySummary[];
  relatedDomains: OntologyEntitySummary[];
  relatedSecrets: OntologyEntitySummary[];
}

export interface OntologySearchParams {
  q?: string;
  namespace?: OntologyNamespace;
  domainGroup?: OntologyDomainGroup;
  status?: OntologyStatus;
  cursor?: string;
  size?: number;
}

export interface OntologyFacade {
  getEntityByKey(entityKey: string): Promise<OntologyEntityDetail | null>;
  getEntitiesByKeys(keys: ReadonlyArray<string>): Promise<Map<string, OntologyEntitySummary>>;
  getEntityAttributesByKey(entityKey: string): Promise<Record<string, unknown> | null>;
  searchEntities(params: OntologySearchParams): Promise<CursorSlice<OntologyEntitySummary>>;
  analyzeImpact(entityKey: string, maxDepth?: number): Promise<ImpactReport>;
  getProjectContext(productEntityKey: string | null): Promise<ProjectOntologyBundle>;
  proposeChange(input: {
    entityKey: string;
    attributesPatch: Record<string, unknown>;
    reason: string;
    actorId: string;
  }): Promise<{ entityKey: string; revisionNo: number; status: OntologyStatus }>;
  syncFromGitYaml(
    files: ReadonlyArray<{ filename: string; content: string }>,
    actorId: string | null,
  ): Promise<{
    created: number;
    updated: number;
    warnings: string[];
    entityKeys: string[];
  }>;
}

/**
 * 레이어 2(catalog) 등 하위 컨텍스트가 레이어 1 영향도 분석에 역참조 자산을 기여하기 위한 확장 SPI입니다.
 * ontology는 외부 컨텍스트를 import하지 않고 이 레지스트리 계약만 공개합니다.
 */
export interface ExternalImpactContributor {
  findImpactedAssets(layer1Keys: ReadonlyArray<string>): Promise<ExternalImpactAsset[]>;
}

export const ONTOLOGY_FACADE_TOKEN = Symbol("ONTOLOGY_FACADE");
export const EXTERNAL_IMPACT_REGISTRY_TOKEN = Symbol("EXTERNAL_IMPACT_REGISTRY");
