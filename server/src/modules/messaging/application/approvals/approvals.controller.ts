import { Controller, HttpCode, Inject, Param, Post, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import { AuthGuard, CurrentPrincipal, type AuthPrincipal } from "../../../identity";
import { DecideChatApprovalRequest } from "../messaging.requests";
import type { ChatApprovalView } from "../messaging.views";
import { ApprovalsService } from "./approvals.service";

@ApiTags("messaging")
@Controller("api/v1/messages/approvals")
@UseGuards(AuthGuard)
export class ApprovalsController {
  constructor(@Inject(ApprovalsService) private readonly approvalsService: ApprovalsService) {}

  @Post(":approvalId/decision")
  @HttpCode(200)
  @ApiOperation({ summary: "대화방 내 2단계 쓰기 승인 카드 승인 또는 거절" })
  decide(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("approvalId") approvalId: string,
    @ValidatedBody(DecideChatApprovalRequest) body: DecideChatApprovalRequest,
  ): Promise<ChatApprovalView> {
    return this.approvalsService.decideApproval(principal, approvalId, body);
  }
}
