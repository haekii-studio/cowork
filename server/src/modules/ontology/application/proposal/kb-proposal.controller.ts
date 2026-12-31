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
import { ValidatedBody, ValidatedQuery } from "../../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  RequireScope,
  type AuthPrincipal,
} from "../../../identity";
import type { ApproveProposalResult, KnowledgeProposalView } from "../../ontology.facade";
import {
  ApproveProposalRequest,
  CreateProposalRequest,
  ListProposalsQuery,
  RejectProposalRequest,
} from "./kb-proposal.requests";
import { KbProposalService } from "./kb-proposal.service";

@ApiTags("ontology")
@Controller("api/v1/ontology/proposals")
@UseGuards(AuthGuard)
export class KbProposalController {
  constructor(@Inject(KbProposalService) private readonly service: KbProposalService) {}

  @Get()
  @RequirePermissions("knowledge.read")
  @RequireScope("ontology:read")
  @ApiOperation({ summary: "원본 비파괴 지식 변경 제안 목록 조회" })
  list(@ValidatedQuery(ListProposalsQuery) query: ListProposalsQuery): Promise<KnowledgeProposalView[]> {
    return this.service.listProposals({
      status: query.status,
      entityKey: query.entityKey || undefined,
      limit: query.limit,
    });
  }

  @Post()
  @HttpCode(201)
  @RequirePermissions("knowledge.propose")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "지식 변경 제안 생성 (원본 비파괴 초안 큐 저장)" })
  create(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateProposalRequest) body: CreateProposalRequest,
  ): Promise<KnowledgeProposalView> {
    const channel = body.sourceChannel ?? (principal.authType === "session" ? "web" : "mcp");
    return this.service.createProposal({
      entityKey: body.entityKey,
      domainGroup: body.domainGroup,
      kind: body.kind,
      afterPatch: body.afterPatch,
      reason: body.reason,
      sourceChannel: channel,
      actorId: principal.userId,
    });
  }

  @Post(":id/approve")
  @HttpCode(200)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "변경 제안 승인 (apply 또는 supersede 무중단 교체)" })
  approve(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(ApproveProposalRequest) body: ApproveProposalRequest,
  ): Promise<ApproveProposalResult> {
    return this.service.approveProposal(id, {
      mode: body.mode,
      reviewNote: body.reviewNote,
      actorId: principal.userId,
    });
  }

  @Post(":id/reject")
  @HttpCode(200)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "변경 제안 반려" })
  reject(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(RejectProposalRequest) body: RejectProposalRequest,
  ): Promise<KnowledgeProposalView> {
    return this.service.rejectProposal(id, {
      reviewNote: body.reviewNote,
      actorId: principal.userId,
    });
  }
}
