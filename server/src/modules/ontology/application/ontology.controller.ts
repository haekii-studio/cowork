import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { BusinessException } from "../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../shared/error/error-code";
import type { CursorSlice } from "../../../shared/persistence/cursor";
import { ValidatedBody, ValidatedQuery } from "../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  RequireScope,
  type AuthPrincipal,
} from "../../identity";
import type {
  ImpactReport,
  KnowledgeReviewReport,
  OntologyEntityDetail,
  OntologyEntitySummary,
  PinnedKnowledgeSummary,
  SupersedeEntityResult,
} from "../ontology.facade";
import {
  CreateOntologyRequest,
  GlobalRevisionsQuery,
  ImportYamlRequest,
  PinnedSummaryQuery,
  ReviewCandidatesQuery,
  RollbackOntologyRequest,
  SearchOntologyQuery,
  SupersedeOntologyRequest,
  UpdateOntologyRequest,
} from "./ontology.requests";
import { OntologyService } from "./ontology.service";
import type {
  GlobalRevisionView,
  OntologyStatsView,
  RevisionView,
  YamlImportView,
} from "./ontology.views";

@ApiTags("ontology")
@Controller("api/v1/ontology")
@UseGuards(AuthGuard)
export class OntologyController {
  constructor(@Inject(OntologyService) private readonly service: OntologyService) {}

  @Get("stats")
  @RequirePermissions("knowledge.read")
  @RequireScope("ontology:read")
  @ApiOperation({ summary: "지식베이스 통계 (네임스페이스·상태·유효기간·핵심 건수)" })
  stats(@Query("asOf") asOf?: string): Promise<OntologyStatsView> {
    return this.service.getStats(asOf || undefined);
  }

  @Get("pinned-summary")
  @RequirePermissions("knowledge.read")
  @RequireScope("ontology:read")
  @ApiOperation({ summary: "상시 주입용 핵심(pinned) 요약 지도 조회" })
  pinnedSummary(
    @ValidatedQuery(PinnedSummaryQuery) query: PinnedSummaryQuery,
  ): Promise<PinnedKnowledgeSummary> {
    return this.service.getPinnedSummary({
      asOf: query.asOf || undefined,
      limit: query.limit,
    });
  }

  @Get("review-candidates")
  @RequirePermissions("knowledge.read")
  @RequireScope("ontology:read")
  @ApiOperation({ summary: "주간 점검용 중복·상충·만료 임박 후보 조회" })
  reviewCandidates(
    @ValidatedQuery(ReviewCandidatesQuery) query: ReviewCandidatesQuery,
  ): Promise<KnowledgeReviewReport> {
    return this.service.getReviewCandidates({
      asOf: query.asOf || undefined,
      expiringWithinDays: query.expiringWithinDays,
    });
  }

  @Get("revisions")
  @RequirePermissions("knowledge.read")
  @RequireScope("ontology:read")
  @ApiOperation({ summary: "지식베이스 전체 최근 변경 이력 조회" })
  globalRevisions(
    @ValidatedQuery(GlobalRevisionsQuery) query: GlobalRevisionsQuery,
  ): Promise<GlobalRevisionView[]> {
    return this.service.listGlobalRevisions(query.limit);
  }

  @Get("entities")
  @RequirePermissions("knowledge.read")
  @RequireScope("ontology:read")
  @ApiOperation({ summary: "지식베이스 항목 커서 기반 목록·검색 (기본 현재 유효 항목만)" })
  list(
    @ValidatedQuery(SearchOntologyQuery) query: SearchOntologyQuery,
  ): Promise<CursorSlice<OntologyEntitySummary>> {
    return this.service.search({
      q: query.q || undefined,
      namespace: query.namespace,
      domainGroup: query.domainGroup,
      status: query.status,
      pinned: query.pinned,
      asOf: query.asOf || undefined,
      includeExpired: query.includeExpired,
      includeScheduled: query.includeScheduled,
      validity: query.validity,
      cursor: query.cursor || undefined,
      size: query.size,
    });
  }

  @Get("entities/:entityKey")
  @RequirePermissions("knowledge.read")
  @RequireScope("ontology:read")
  @ApiOperation({ summary: "지식베이스 항목 단건 상세 및 직접 관계 조회" })
  getOne(@Param("entityKey") entityKey: string): Promise<OntologyEntityDetail> {
    return this.service.getDetailByKey(entityKey);
  }

  @Post("entities")
  @HttpCode(201)
  @RequirePermissions("knowledge.propose")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "지식베이스 항목 생성 (knowledge.write는 즉시 verified, propose는 needs-review)" })
  create(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateOntologyRequest) body: CreateOntologyRequest,
  ): Promise<OntologyEntityDetail> {
    const canWriteVerified = OntologyController.hasWritePermission(principal);
    if (!canWriteVerified) {
      if (body.status === "verified") {
        throw new BusinessException(
          CommonErrorCode.FORBIDDEN,
          "지식베이스 즉시 반영(verified)은 knowledge.write 권한이 필요합니다.",
        );
      }
      return this.service.createEntity({ ...body, status: "needs-review" }, principal.userId);
    }
    return this.service.createEntity(
      { ...body, status: body.status ?? "verified" },
      principal.userId,
    );
  }

  @Patch("entities/:entityKey")
  @HttpCode(200)
  @RequirePermissions("knowledge.propose")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "지식베이스 항목 수정 및 리비전 기록 (propose는 needs-review 전환)" })
  update(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("entityKey") entityKey: string,
    @ValidatedBody(UpdateOntologyRequest) body: UpdateOntologyRequest,
  ): Promise<OntologyEntityDetail> {
    const canWriteVerified = OntologyController.hasWritePermission(principal);
    if (!canWriteVerified) {
      if (body.status === "verified") {
        throw new BusinessException(
          CommonErrorCode.FORBIDDEN,
          "지식베이스 승인은 knowledge.write 권한이 필요합니다.",
        );
      }
      return this.service.updateEntity(
        entityKey,
        { ...body, status: "needs-review" },
        principal.userId,
      );
    }
    return this.service.updateEntity(entityKey, body, principal.userId);
  }

  @Post("entities/:entityKey/approve")
  @HttpCode(200)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "지식베이스 항목 verified 승인 전환" })
  approve(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("entityKey") entityKey: string,
  ): Promise<OntologyEntityDetail> {
    return this.service.approveEntity(entityKey, principal.userId);
  }

  @Post("entities/:entityKey/supersede")
  @HttpCode(201)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "기존 항목 valid_to 마감 + 신규 항목 valid_from 연결 교체" })
  supersede(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("entityKey") entityKey: string,
    @ValidatedBody(SupersedeOntologyRequest) body: SupersedeOntologyRequest,
  ): Promise<SupersedeEntityResult> {
    return this.service.supersedeEntity({
      oldEntityKey: entityKey,
      newEntityKey: body.newEntityKey,
      domainGroup: body.domainGroup,
      title: body.title,
      summary: body.summary,
      attributes: body.attributes,
      effectiveFrom: body.effectiveFrom,
      validTo: body.validTo,
      pinned: body.pinned,
      reason: body.reason,
      actorId: principal.userId,
      directApply: true,
    });
  }

  @Get("entities/:entityKey/revisions")
  @RequirePermissions("knowledge.read")
  @RequireScope("ontology:read")
  @ApiOperation({ summary: "지식베이스 항목 변경 리비전 이력 조회" })
  revisions(@Param("entityKey") entityKey: string): Promise<RevisionView[]> {
    return this.service.listRevisions(entityKey);
  }

  @Post("entities/:entityKey/rollback")
  @HttpCode(200)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "특정 리비전 상태로 롤백" })
  rollback(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("entityKey") entityKey: string,
    @ValidatedBody(RollbackOntologyRequest) body: RollbackOntologyRequest,
  ): Promise<OntologyEntityDetail> {
    return this.service.rollbackEntity(entityKey, body, principal.userId);
  }

  @Get("entities/:entityKey/impact")
  @RequirePermissions("knowledge.read")
  @RequireScope("ontology:read")
  @ApiOperation({ summary: "WITH RECURSIVE 기반 영향도 분석" })
  impact(
    @Param("entityKey") entityKey: string,
    @Query("maxDepth") maxDepthRaw?: string,
  ): Promise<ImpactReport> {
    const maxDepth = maxDepthRaw ? Number.parseInt(maxDepthRaw, 10) : 5;
    return this.service.analyzeImpact(entityKey, Number.isFinite(maxDepth) ? maxDepth : 5);
  }

  @Delete("entities/:entityKey")
  @HttpCode(204)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "지식베이스 항목 소프트 삭제" })
  async remove(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("entityKey") entityKey: string,
  ): Promise<void> {
    await this.service.deleteEntity(entityKey, principal.userId);
  }

  @Post("import/yaml")
  @HttpCode(200)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "YAML 시드 일괄 임포트" })
  importYaml(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(ImportYamlRequest) body: ImportYamlRequest,
  ): Promise<YamlImportView> {
    return this.service.importSeedYaml(body.files, principal.userId);
  }

  private static hasWritePermission(principal: AuthPrincipal): boolean {
    return (
      principal.role === "owner" || (principal.permissions ?? []).includes("knowledge.write")
    );
  }
}
