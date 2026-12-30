import { Controller, HttpCode, Inject, Post, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import {
  CurrentOAuthContext,
  OAuthScopeGuard,
  RequireOAuthScopes,
  type OAuthAccessContext,
} from "../../../identity";
import type { SendNotificationView } from "../notification.views";
import { SendFoundationNotificationRequest } from "./notification.requests";
import { NotificationService } from "./notification.service";

@ApiTags("foundation-notifications")
@Controller("api/v1/foundation/notifications")
@UseGuards(OAuthScopeGuard)
export class FoundationNotificationsController {
  constructor(@Inject(NotificationService) private readonly service: NotificationService) {}

  @Post()
  @HttpCode(201)
  @RequireOAuthScopes("notifications:write")
  @ApiOperation({ summary: "인앱에서 사용자·평면 그룹 대상 알림 발송 (Bearer notifications:write)" })
  send(
    @CurrentOAuthContext() oauth: OAuthAccessContext,
    @ValidatedBody(SendFoundationNotificationRequest) body: SendFoundationNotificationRequest,
  ): Promise<SendNotificationView> {
    return this.service.sendFromFoundation(oauth, body);
  }
}
