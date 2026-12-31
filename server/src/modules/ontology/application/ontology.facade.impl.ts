import { Inject, Injectable } from "@nestjs/common";
import type { CursorSlice } from "../../../shared/persistence/cursor";
import type {
  ApproveProposalResult,
  CreateConstraintInput,
  CreateEntityTypeInput,
  CreateOntologyEntityInput,
  CreateProposalInput,
  CreateRelationTypeInput,
  ImpactReport,
  KnowledgeConstraintView,
  KnowledgeEntityTypeView,
  KnowledgeProposalStatus,
  KnowledgeProposalView,
  KnowledgeRelationTypeView,
  KnowledgeReviewReport,
  KnowledgeSchemaView,
  KnowledgeSourceChannel,
  OntologyEntityDetail,
  OntologyEntitySummary,
  OntologyFacade,
  OntologySearchParams,
  OntologyStatus,
  PinnedKnowledgeSummary,
  ProjectOntologyBundle,
  ProposeChangeResult,
  SupersedeEntityInput,
  SupersedeEntityResult,
  UpdateConstraintInput,
  UpdateEntityTypeInput,
} from "../ontology.facade";
import { OntologyService } from "./ontology.service";
import { KbProposalService } from "./proposal/kb-proposal.service";
import { KbSchemaService } from "./schema/kb-schema.service";

@Injectable()
export class OntologyFacadeImpl implements OntologyFacade {
  constructor(
    @Inject(OntologyService) private readonly service: OntologyService,
    @Inject(KbSchemaService) private readonly schemaService: KbSchemaService,
    @Inject(KbProposalService) private readonly proposalService: KbProposalService,
  ) {}

  getEntityByKey(entityKey: string): Promise<OntologyEntityDetail | null> {
    return this.service.findDetailOrNull(entityKey);
  }

  getEntitiesByKeys(keys: ReadonlyArray<string>): Promise<Map<string, OntologyEntitySummary>> {
    return this.service.getSummariesByKeys(keys);
  }

  getEntityAttributesByKey(entityKey: string): Promise<Record<string, unknown> | null> {
    return this.service.getAttributesByKey(entityKey);
  }

  searchEntities(params: OntologySearchParams): Promise<CursorSlice<OntologyEntitySummary>> {
    return this.service.search(params);
  }

  analyzeImpact(entityKey: string, maxDepth?: number): Promise<ImpactReport> {
    return this.service.analyzeImpact(entityKey, maxDepth);
  }

  getProjectContext(productEntityKey: string | null): Promise<ProjectOntologyBundle> {
    return this.service.getProjectContext(productEntityKey);
  }

  getPinnedSummary(params?: {
    asOf?: string;
    limit?: number;
  }): Promise<PinnedKnowledgeSummary> {
    return this.service.getPinnedSummary(params);
  }

  getReviewCandidates(params?: {
    asOf?: string;
    expiringWithinDays?: number;
  }): Promise<KnowledgeReviewReport> {
    return this.service.getReviewCandidates(params);
  }

  createEntity(input: CreateOntologyEntityInput): Promise<OntologyEntityDetail> {
    const status: OntologyStatus = input.directApply
      ? (input.status ?? "verified")
      : "needs-review";
    return this.service.createEntity(
      {
        entityKey: input.entityKey,
        domainGroup: input.domainGroup,
        title: input.title,
        summary: input.summary,
        status,
        pinned: input.pinned,
        validFrom: input.validFrom,
        validTo: input.validTo,
        attributes: input.attributes,
        reason: input.reason,
        sourceChannel: input.sourceChannel,
      },
      input.actorId,
    );
  }

  proposeChange(input: {
    entityKey: string;
    attributesPatch: Record<string, unknown>;
    reason: string;
    actorId: string;
    sourceChannel?: KnowledgeSourceChannel;
    directApply?: boolean;
    title?: string;
    summary?: string;
    pinned?: boolean;
    validFrom?: string | null;
    validTo?: string | null;
  }): Promise<ProposeChangeResult> {
    return this.service.proposeChange(input);
  }

  supersedeEntity(input: SupersedeEntityInput): Promise<SupersedeEntityResult> {
    return this.service.supersedeEntity(input);
  }

  getSchema(): Promise<KnowledgeSchemaView> {
    return this.schemaService.getSchema();
  }

  createEntityType(input: CreateEntityTypeInput): Promise<KnowledgeEntityTypeView> {
    return this.schemaService.createEntityType(input);
  }

  updateEntityType(slug: string, input: UpdateEntityTypeInput): Promise<KnowledgeEntityTypeView> {
    return this.schemaService.updateEntityType(slug, input);
  }

  deleteEntityType(slug: string): Promise<void> {
    return this.schemaService.deleteEntityType(slug);
  }

  createRelationType(input: CreateRelationTypeInput): Promise<KnowledgeRelationTypeView> {
    return this.schemaService.createRelationType(input);
  }

  deleteRelationType(key: string): Promise<void> {
    return this.schemaService.deleteRelationType(key);
  }

  createConstraint(input: CreateConstraintInput): Promise<KnowledgeConstraintView> {
    return this.schemaService.createConstraint(input);
  }

  updateConstraint(id: string, input: UpdateConstraintInput): Promise<KnowledgeConstraintView> {
    return this.schemaService.updateConstraint(id, input);
  }

  listProposals(params?: {
    status?: KnowledgeProposalStatus;
    entityKey?: string;
    limit?: number;
  }): Promise<KnowledgeProposalView[]> {
    return this.proposalService.listProposals(params);
  }

  createProposal(input: CreateProposalInput): Promise<KnowledgeProposalView> {
    return this.proposalService.createProposal(input);
  }

  approveProposal(
    id: string,
    input: { mode?: "apply" | "supersede"; reviewNote?: string; actorId: string },
  ): Promise<ApproveProposalResult> {
    return this.proposalService.approveProposal(id, input);
  }

  rejectProposal(
    id: string,
    input: { reviewNote?: string; actorId: string },
  ): Promise<KnowledgeProposalView> {
    return this.proposalService.rejectProposal(id, input);
  }
}
