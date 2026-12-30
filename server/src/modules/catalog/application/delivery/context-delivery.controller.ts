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
import { BusinessException } from "../../../../shared/error/business-exception";
import { ValidatedBody, ValidatedParam, ValidatedQuery } from "../../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  RequireScope,
  type AuthPrincipal,
} from "../../../identity";
import type { CatalogItemType, CreatedProposalResult } from "../../catalog.facade";
import { CatalogErrorCode } from "../catalog.error-code";
import { catalogItemTypeSchema } from "../item/catalog-item.requests";
import type {
  CatalogProposalDetailView,
  CatalogProposalSummaryView,
  CatalogRevisionView,
  ProjectContextBindingView,
} from "./context-delivery.query";
import {
  ApproveProposalRequest,
  CreateProposalRequest,
  ListProposalsQuery,
  PublishRevisionRequest,
  RejectProposalRequest,
} from "./context-delivery.requests";
import { ContextDeliveryService } from "./context-delivery.service";

@ApiTags("catalog-delivery")
@Controller("api/v1/catalog")
@UseGuards(AuthGuard)
export class ContextDeliveryController {
  constructor(
    @Inject(ContextDeliveryService) private readonly deliveryService: ContextDeliveryService,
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
  @HttpCode(410)
  @RequirePermissions("knowledge.write")
  @RequireScope("catalog:write")
  @ApiOperation({ summary: "폐지됨(410 Gone): 스냅샷 publish 대신 Git 저장소 동기화를 사용하세요." })
  publishRevision(
    @CurrentPrincipal() _principal: AuthPrincipal,
    @ValidatedParam("itemType", catalogItemTypeSchema) _itemType: CatalogItemType,
    @Param("slug") _slug: string,
    @ValidatedBody(PublishRevisionRequest) _body: PublishRevisionRequest,
  ): Promise<CatalogRevisionView> {
    throw new BusinessException(CatalogErrorCode.PLUGIN_SOURCE_GIT_ONLY);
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
