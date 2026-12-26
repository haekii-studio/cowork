import { Controller, Get, HttpCode, Inject, Patch, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  type AuthPrincipal,
} from "../../../identity";
import type { AdminMessagingPolicyView } from "../messaging.views";
import { UpdateMessagingPolicyRequest } from "./messaging-policy.requests";
import { MessagingPolicyService } from "./messaging-policy.service";

@ApiTags("admin-messaging")
@Controller("api/v1/admin/messaging/policy")
@UseGuards(AuthGuard)
export class MessagingPolicyController {
  constructor(
    @Inject(MessagingPolicyService) private readonly service: MessagingPolicyService,
  ) {}

  @Get()
  @RequirePermissions("settings.read")
  @ApiOperation({ summary: "워크스페이스 메시징·거버넌스 정책 조회 (settings.read 권한)" })
  getPolicy(): Promise<AdminMessagingPolicyView> {
    return this.service.getPolicy();
  }

  @Patch()
  @HttpCode(200)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "워크스페이스 메시징·거버넌스 정책 저장 (settings.manage 권한)" })
  updatePolicy(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(UpdateMessagingPolicyRequest) body: UpdateMessagingPolicyRequest,
  ): Promise<AdminMessagingPolicyView> {
    return this.service.updatePolicy(principal, body);
  }
}
