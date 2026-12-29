import { Inject, Injectable } from "@nestjs/common";
import type { CursorSlice } from "../../../shared/persistence/cursor";
import type {
  ImpactReport,
  KnowledgeReviewReport,
  OntologyEntityDetail,
  OntologyEntitySummary,
  OntologyFacade,
  OntologySearchParams,
  OntologyStatus,
  PinnedKnowledgeSummary,
  ProjectOntologyBundle,
  SupersedeEntityInput,
  SupersedeEntityResult,
} from "../ontology.facade";
import { OntologyService } from "./ontology.service";

@Injectable()
export class OntologyFacadeImpl implements OntologyFacade {
  constructor(@Inject(OntologyService) private readonly service: OntologyService) {}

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

  proposeChange(input: {
    entityKey: string;
    attributesPatch: Record<string, unknown>;
    reason: string;
    actorId: string;
    directApply?: boolean;
    pinned?: boolean;
    validFrom?: string | null;
    validTo?: string | null;
  }): Promise<{ entityKey: string; revisionNo: number; status: OntologyStatus }> {
    return this.service.proposeChange(input);
  }

  supersedeEntity(input: SupersedeEntityInput): Promise<SupersedeEntityResult> {
    return this.service.supersedeEntity(input);
  }

  syncFromGitYaml(
    files: ReadonlyArray<{ filename: string; content: string }>,
    actorId: string | null,
  ): Promise<{
    created: number;
    updated: number;
    warnings: string[];
    entityKeys: string[];
  }> {
    return this.service.importSeedYaml(
      files.map((f) => ({ filename: f.filename, content: f.content })),
      actorId,
    );
  }
}
