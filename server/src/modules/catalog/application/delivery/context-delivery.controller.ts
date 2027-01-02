import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody, ValidatedParam, ValidatedQuery } from "../../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  IDENTITY_FACADE_TOKEN,
  RequirePermissions,
  RequireScope,
  type AuthPrincipal,
  type IdentityFacade,
} from "../../../identity";
import type {
  CatalogItemType,
  ContextDriftStatus,
  ContextRecommendationItem,
  CreatedProposalResult,
  DriftCheckItemResult,
  FreezeContextResult,
  PullContextResult,
} from "../../catalog.facade";
import { catalogItemTypeSchema } from "../item/catalog-item.requests";
import type {
  CatalogProposalDetailView,
  CatalogProposalSummaryView,
  CatalogRevisionView,
  ProjectContextBindingView,
} from "./context-delivery.query";
import {
  ApproveProposalRequest,
  CheckDriftRequest,
  CreateProposalRequest,
  FreezeContextRequest,
  ListProposalsQuery,
  PublishRevisionRequest,
  PullContextRequest,
  RecommendContextRequest,
  RejectProposalRequest,
  revisionTargetSchema,
  RollbackCatalogRevisionRequest,
} from "./context-delivery.requests";
import { ContextDeliveryService } from "./context-delivery.service";

@ApiTags("catalog-delivery")
@Controller("api/v1/catalog")
@UseGuards(AuthGuard)
export class ContextDeliveryController {
  constructor(
    @Inject(ContextDeliveryService) private readonly deliveryService: ContextDeliveryService,
    @Inject(IDENTITY_FACADE_TOKEN) private readonly identityFacade: IdentityFacade,
  ) {}

  @Get("items/:itemType/:slug/revisions")
  @RequireScope("catalog:read")
  @ApiOperation({ summary: "카탈로그 항목 버전 스냅샷 이력 조회" })
  listRevisions(
    @ValidatedParam("itemType", catalogItemTypeSchema) itemType: CatalogItemType,
    @Param("slug") slug: string,
  ): Promise<CatalogRevisionView[]> {
    return this.deliveryService.listRevisions(itemType, slug);
  }

  @Post("items/:itemType/:slug/revisions")
  @HttpCode(201)
  @RequirePermissions("knowledge.write")
  @RequireScope("catalog:write")
  @ApiOperation({
    summary: "로컬 원천 카탈로그 항목 새 버전 스냅샷 직접 발행 (Git 연결 항목은 410 보호)",
  })
  publishRevision(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedParam("itemType", catalogItemTypeSchema) itemType: CatalogItemType,
    @Param("slug") slug: string,
    @ValidatedBody(PublishRevisionRequest) body: PublishRevisionRequest,
  ): Promise<CatalogRevisionView> {
    return this.deliveryService.publishRevision(itemType, slug, body, principal.userId);
  }

  @Post("items/:itemType/:slug/revisions/:revisionNo/rollback")
  @HttpCode(200)
  @RequirePermissions("knowledge.write")
  @RequireScope("catalog:write")
  @ApiOperation({
    summary: "로컬 원천 카탈로그 항목을 지정 리비전(번호 또는 버전) 스냅샷으로 롤백",
  })
  rollbackRevision(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedParam("itemType", catalogItemTypeSchema) itemType: CatalogItemType,
    @Param("slug") slug: string,
    @ValidatedParam("revisionNo", revisionTargetSchema) revisionNo: string,
    @ValidatedBody(RollbackCatalogRevisionRequest) body: RollbackCatalogRevisionRequest,
  ): Promise<CatalogRevisionView> {
    return this.deliveryService.rollbackRevision(itemType, slug, revisionNo, body, principal.userId);
  }

  @Post("projects/:slug/recommend")
  @HttpCode(200)
  @RequireScope("catalog:read")
  @ApiOperation({ summary: "프로젝트 스택 신호 기반 표준 스킬·규칙 추천" })
  async recommendContext(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedBody(RecommendContextRequest) body: RecommendContextRequest,
  ): Promise<{ recommendations: ContextRecommendationItem[] }> {
    await this.identityFacade.resolveAuthorizedProject({
      principal,
      projectSlug: slug,
      guardMode: "project_query",
    });
    return this.deliveryService.recommendContext(body);
  }

  @Post("projects/:slug/pull")
  @HttpCode(200)
  @RequireScope("catalog:read")
  @ApiOperation({ summary: "선택한 표준 스킬·규칙 번들 스냅샷 조회 및 프로젝트 바인딩 동기화" })
  async pullContext(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedBody(PullContextRequest) body: PullContextRequest,
  ): Promise<PullContextResult> {
    const access = await this.identityFacade.resolveAuthorizedProject({
      principal,
      projectSlug: slug,
      guardMode: "project_query",
    });
    return this.deliveryService.pullContext({
      projectId: access.project.id,
      projectSlug: access.project.slug,
      canonicalKeys: body.canonicalKeys,
      principal,
    });
  }

  @Post("projects/:slug/drift")
  @HttpCode(200)
  @RequireScope("catalog:read")
  @ApiOperation({ summary: "프로젝트 락파일·로컬 해시 기준 드리프트 검진" })
  async checkDrift(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedBody(CheckDriftRequest) body: CheckDriftRequest,
  ): Promise<{
    checkedAt: string;
    summary: Record<ContextDriftStatus, number>;
    items: DriftCheckItemResult[];
  }> {
    const access = await this.identityFacade.resolveAuthorizedProject({
      principal,
      projectSlug: slug,
      guardMode: "project_query",
    });
    return this.deliveryService.checkDrift({
      projectId: access.project.id,
      items: body.items,
    });
  }

  @Post("projects/:slug/freeze")
  @HttpCode(200)
  @RequireScope("catalog:write")
  @ApiOperation({ summary: "프로젝트 단위 스킬·규칙 추적 프리징 또는 해제" })
  async freezeContext(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedBody(FreezeContextRequest) body: FreezeContextRequest,
  ): Promise<FreezeContextResult> {
    const access = await this.identityFacade.resolveAuthorizedProject({
      principal,
      projectSlug: slug,
      guardMode: "project_query",
    });
    return this.deliveryService.freezeContext({
      projectId: access.project.id,
      canonicalKey: body.canonicalKey,
      reason: body.reason,
      unfreeze: body.unfreeze,
    });
  }

  @Get("projects/:projectId/bindings")
  @RequireScope("catalog:read")
  @ApiOperation({ summary: "프로젝트별 채택 규칙·스킬 버전 및 드리프트 현황 조회" })
  listProjectBindings(@Param("projectId") projectId: string): Promise<ProjectContextBindingView[]> {
    return this.deliveryService.listProjectBindings(projectId);
  }

  @Get("proposals")
  @RequireScope("catalog:read")
  @ApiOperation({ summary: "프로젝트 역기여 개선 제안 목록 조회" })
  listProposals(
    @ValidatedQuery(ListProposalsQuery) query: ListProposalsQuery,
  ): Promise<CatalogProposalSummaryView[]> {
    return this.deliveryService.listProposals(query.status);
  }

  @Get("proposals/:proposalId")
  @RequireScope("catalog:read")
  @ApiOperation({ summary: "역기여 개선 제안 상세 및 현재본/제안본 Diff 데이터 조회" })
  getProposal(@Param("proposalId") proposalId: string): Promise<CatalogProposalDetailView> {
    return this.deliveryService.getProposalDetail(proposalId);
  }

  @Post("proposals")
  @HttpCode(201)
  @RequireScope("catalog:write")
  @ApiOperation({ summary: "프로젝트 로컬 규칙·스킬 개선안 역기여 제출" })
  createProposal(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateProposalRequest) body: CreateProposalRequest,
  ): Promise<CreatedProposalResult> {
    return this.deliveryService.createProposal(body, principal.userId);
  }

  @Post("proposals/:proposalId/approve")
  @HttpCode(200)
  @RequirePermissions("knowledge.write")
  @ApiOperation({ summary: "역기여 제안 승인 및 새 버전 발행 (운영자 전용)" })
  approveProposal(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("proposalId") proposalId: string,
    @ValidatedBody(ApproveProposalRequest) body: ApproveProposalRequest,
  ): Promise<CatalogProposalDetailView> {
    return this.deliveryService.approveProposal(proposalId, body, principal.userId);
  }

  @Post("proposals/:proposalId/reject")
  @HttpCode(200)
  @RequirePermissions("knowledge.write")
  @ApiOperation({ summary: "역기여 제안 반려 (운영자 전용)" })
  rejectProposal(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("proposalId") proposalId: string,
    @ValidatedBody(RejectProposalRequest) body: RejectProposalRequest,
  ): Promise<CatalogProposalDetailView> {
    return this.deliveryService.rejectProposal(proposalId, body, principal.userId);
  }
}
