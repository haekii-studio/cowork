import type { CursorSlice } from "../../shared/persistence/cursor";

export type KnowledgeSourceChannel = "web" | "mcp" | "assistant" | "system";

export type OntologyNamespace =
  | "infra"
  | "service"
  | "secret"
  | "product"
  | "policy"
  | "role"
  | "glossary"
  | "hr"
  | "vendor"
  | (string & {});

export type OntologyDomainGroup =
  | "hosts"
  | "services"
  | "domains"
  | "accounts"
  | "secrets"
  | "products"
  | "policies"
  | "roles"
  | "glossary"
  | "hr"
  | "vendors"
  | (string & {});

export type OntologyStatus = "verified" | "inferred" | "needs-review";

export type OntologyValidityFilter = "active" | "scheduled" | "expired" | "all";

export type KnowledgeConstraintRuleKind =
  | "no_raw_secret"
  | "required_relation"
  | "required_field"
  | "orphan_warning"
  | "expiring_soon";

export type KnowledgeProposalKind = "create" | "update" | "supersede";
export type KnowledgeProposalStatus = "pending" | "approved" | "rejected";

export interface KnowledgeActorSummary {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  avatarStyle: "3d" | "2d" | "pixel";
  avatarMember: string | null;
  avatarBgColor: string | null;
}

export interface KnowledgeEntityTypeView {
  slug: string;
  namespace: string;
  label: string;
  keyPrefix: string;
  icon: string;
  description: string;
  isCore: boolean;
  requiredFields: string[];
  optionalFields: string[];
  defaultTemplate: Record<string, unknown>;
  invariantCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeRelationTypeView {
  key: string;
  label: string;
  inverseLabel: string;
  fromTypes: string[];
  toTypes: string[];
  description: string;
  isCore: boolean;
  createdAt: string;
}

export interface KnowledgeConstraintView {
  id: string;
  code: string;
  label: string;
  targetType: string;
  ruleKind: KnowledgeConstraintRuleKind;
  config: Record<string, unknown>;
  isLocked: boolean;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeSchemaView {
  entityTypes: KnowledgeEntityTypeView[];
  relationTypes: KnowledgeRelationTypeView[];
  constraints: KnowledgeConstraintView[];
}

export interface CreateEntityTypeInput {
  slug: string;
  namespace: string;
  label: string;
  keyPrefix: string;
  icon?: string;
  description?: string;
  requiredFields?: string[];
  optionalFields?: string[];
  defaultTemplate?: Record<string, unknown>;
  invariantCode?: string | null;
}

export interface UpdateEntityTypeInput {
  label?: string;
  icon?: string;
  description?: string;
  requiredFields?: string[];
  optionalFields?: string[];
  defaultTemplate?: Record<string, unknown>;
}

export interface CreateRelationTypeInput {
  key: string;
  label: string;
  inverseLabel: string;
  fromTypes?: string[];
  toTypes?: string[];
  description?: string;
}

export interface CreateConstraintInput {
  code: string;
  label: string;
  targetType: string;
  ruleKind: KnowledgeConstraintRuleKind;
  config?: Record<string, unknown>;
  enabled?: boolean;
}

export interface UpdateConstraintInput {
  label?: string;
  config?: Record<string, unknown>;
  enabled?: boolean;
}

export interface KnowledgeProposalView {
  id: string;
  entityKey: string;
  domainGroup: OntologyDomainGroup;
  kind: KnowledgeProposalKind;
  status: KnowledgeProposalStatus;
  beforeSnapshot: Record<string, unknown> | null;
  afterPatch: Record<string, unknown>;
  reason: string;
  sourceChannel: KnowledgeSourceChannel;
  proposedBy: KnowledgeActorSummary | null;
  reviewedBy: KnowledgeActorSummary | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProposalInput {
  entityKey: string;
  domainGroup: OntologyDomainGroup;
  kind: KnowledgeProposalKind;
  afterPatch: Record<string, unknown>;
  reason: string;
  sourceChannel?: KnowledgeSourceChannel;
  actorId: string | null;
}

export interface ApproveProposalResult {
  proposal: KnowledgeProposalView;
  mode: "apply" | "supersede";
  entity: OntologyEntityDetail;
  supersededEntityKey?: string;
  supersededValidTo?: string;
}

export interface OntologyEntitySummary {
  id: string;
  entityKey: string;
  namespace: OntologyNamespace;
  domainGroup: OntologyDomainGroup;
  title: string;
  summary: string;
  status: OntologyStatus;
  pinned: boolean;
  validFrom: string | null;
  validTo: string | null;
  currentRevisionNo: number;
  sourceChannel: KnowledgeSourceChannel;
  createdBy: KnowledgeActorSummary | null;
  updatedBy: KnowledgeActorSummary | null;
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
  relationLabel: string;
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
  pinned?: boolean;
  /** 기준 시각(ISO 문자열). 생략 시 서버 현재 시각 */
  asOf?: string;
  /** 만료 항목(valid_to < asOf) 포함 여부 (기본 false) */
  includeExpired?: boolean;
  /** 미래 예약 항목(valid_from > asOf) 포함 여부 (기본 false) */
  includeScheduled?: boolean;
  /** 특정 시점 구분 필터 (지정 시 includeExpired/includeScheduled보다 우선) */
  validity?: OntologyValidityFilter;
  cursor?: string;
  size?: number;
}

export interface PinnedKnowledgeIndexItem {
  entityKey: string;
  title: string;
  domainGroup: OntologyDomainGroup;
  namespace: OntologyNamespace;
  status: OntologyStatus;
  validFrom: string | null;
  validTo: string | null;
  /** 핵심 관계 요약 (예: "hosting_dns: infra.domain.api") */
  keyRelations: string[];
}

export interface PinnedKnowledgeSummary {
  asOf: string;
  /** 에이전트 매 턴 상시 주입용 10~20줄 목차 텍스트 */
  markdown: string;
  items: PinnedKnowledgeIndexItem[];
  totalPinnedCount: number;
  truncated: boolean;
}

export interface KnowledgeReviewCandidate {
  kind:
    | "duplicate"
    | "conflict"
    | "expiring_soon"
    | "missing_required_relation"
    | "missing_required_field"
    | "orphan_secret";
  severity: "info" | "warning";
  entityKeys: string[];
  title: string;
  summary: string;
  validTo?: string | null;
}

export interface KnowledgeReviewReport {
  asOf: string;
  expiringWithinDays: number;
  duplicates: KnowledgeReviewCandidate[];
  conflicts: KnowledgeReviewCandidate[];
  expiringSoon: KnowledgeReviewCandidate[];
  constraintViolations: KnowledgeReviewCandidate[];
  totalCount: number;
}

export interface CreateOntologyEntityInput {
  entityKey: string;
  domainGroup: OntologyDomainGroup;
  title?: string;
  summary?: string;
  attributes: Record<string, unknown>;
  pinned?: boolean;
  validFrom?: string | null;
  validTo?: string | null;
  reason?: string;
  sourceChannel?: KnowledgeSourceChannel;
  actorId: string | null;
  /** true면 status(기본 verified)로 즉시 반영, false면 needs-review 초안으로 생성 */
  directApply?: boolean;
  status?: OntologyStatus;
}

export interface SupersedeEntityInput {
  oldEntityKey: string;
  newEntityKey: string;
  domainGroup?: OntologyDomainGroup;
  title?: string;
  summary?: string;
  attributes: Record<string, unknown>;
  /** 교체 기준일(ISO). 기존 항목 valid_to 마감과 신규 항목 valid_from으로 연결 */
  effectiveFrom?: string;
  validTo?: string | null;
  pinned?: boolean;
  reason?: string;
  sourceChannel?: KnowledgeSourceChannel;
  actorId: string | null;
  /** true면 즉시 verified 반영, false면 needs-review 제안 생성 */
  directApply?: boolean;
}

export interface SupersedeEntityResult {
  supersededEntityKey: string;
  supersededValidTo: string;
  createdEntity: OntologyEntityDetail;
}

export interface ProposeChangeResult {
  entityKey: string;
  revisionNo: number;
  status: OntologyStatus;
  proposalId?: string;
  proposalStatus?: KnowledgeProposalStatus;
}

export interface OntologyFacade {
  getEntityByKey(entityKey: string): Promise<OntologyEntityDetail | null>;
  getEntitiesByKeys(keys: ReadonlyArray<string>): Promise<Map<string, OntologyEntitySummary>>;
  getEntityAttributesByKey(entityKey: string): Promise<Record<string, unknown> | null>;
  searchEntities(params: OntologySearchParams): Promise<CursorSlice<OntologyEntitySummary>>;
  analyzeImpact(entityKey: string, maxDepth?: number): Promise<ImpactReport>;
  getProjectContext(productEntityKey: string | null): Promise<ProjectOntologyBundle>;
  /**
   * 유효한 핵심(pinned=true) 항목 요약 지도와 [TBox] 2줄 헤더를 반환합니다.
   */
  getPinnedSummary(params?: { asOf?: string; limit?: number }): Promise<PinnedKnowledgeSummary>;
  /**
   * 중복·상충·만료 임박·TBox 규칙 위반 후보를 조회합니다(자동 삭제 없음).
   */
  getReviewCandidates(params?: {
    asOf?: string;
    expiringWithinDays?: number;
  }): Promise<KnowledgeReviewReport>;
  createEntity(input: CreateOntologyEntityInput): Promise<OntologyEntityDetail>;
  proposeChange(input: {
    entityKey: string;
    attributesPatch: Record<string, unknown>;
    reason: string;
    actorId: string;
    sourceChannel?: KnowledgeSourceChannel;
    /** knowledge.write 권한자의 직접 지시 시 true → 즉시 verified 반영(이력·롤백 동일 기록) */
    directApply?: boolean;
    title?: string;
    summary?: string;
    pinned?: boolean;
    validFrom?: string | null;
    validTo?: string | null;
  }): Promise<ProposeChangeResult>;
  supersedeEntity(input: SupersedeEntityInput): Promise<SupersedeEntityResult>;

  // TBox 동적 스키마
  getSchema(): Promise<KnowledgeSchemaView>;
  createEntityType(input: CreateEntityTypeInput): Promise<KnowledgeEntityTypeView>;
  updateEntityType(slug: string, input: UpdateEntityTypeInput): Promise<KnowledgeEntityTypeView>;
  deleteEntityType(slug: string): Promise<void>;
  createRelationType(input: CreateRelationTypeInput): Promise<KnowledgeRelationTypeView>;
  deleteRelationType(key: string): Promise<void>;
  createConstraint(input: CreateConstraintInput): Promise<KnowledgeConstraintView>;
  updateConstraint(id: string, input: UpdateConstraintInput): Promise<KnowledgeConstraintView>;

  // 원본 비파괴 변경 제안 큐
  listProposals(params?: {
    status?: KnowledgeProposalStatus;
    entityKey?: string;
    limit?: number;
  }): Promise<KnowledgeProposalView[]>;
  createProposal(input: CreateProposalInput): Promise<KnowledgeProposalView>;
  approveProposal(
    id: string,
    input: { mode?: "apply" | "supersede"; reviewNote?: string; actorId: string },
  ): Promise<ApproveProposalResult>;
  rejectProposal(
    id: string,
    input: { reviewNote?: string; actorId: string },
  ): Promise<KnowledgeProposalView>;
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
