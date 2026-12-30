import { Controller, Get, HttpCode, Inject, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedQuery } from "../../../../shared/web/zod-validation";
import { AuthGuard, CurrentPrincipal, type AuthPrincipal } from "../../../identity";
import type { NotificationListView, NotificationView } from "../notification.views";
import { ListNotificationsQuery } from "./notification.requests";
import { NotificationService } from "./notification.service";

@ApiTags("notifications")
@Controller("api/v1/notifications")
@UseGuards(AuthGuard)
export class NotificationController {
  constructor(@Inject(NotificationService) private readonly service: NotificationService) {}

  @Get()
  @ApiOperation({ summary: "내 알림 목록 및 미읽음 건수 조회" })
  list(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedQuery(ListNotificationsQuery) query: ListNotificationsQuery,
  ): Promise<NotificationListView> {
    return this.service.listForUser(principal, query);
  }

  @Patch(":id/read")
  @HttpCode(200)
  @ApiOperation({ summary: "단건 알림 읽음 처리" })
  markRead(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
  ): Promise<NotificationView> {
    return this.service.markRead(principal, id);
  }

  @Post("read-all")
  @HttpCode(200)
  @ApiOperation({ summary: "내 모든 미읽음 알림 일괄 읽음 처리" })
  markAllRead(@CurrentPrincipal() principal: AuthPrincipal): Promise<{ markedCount: number }> {
    return this.service.markAllRead(principal);
  }
}
