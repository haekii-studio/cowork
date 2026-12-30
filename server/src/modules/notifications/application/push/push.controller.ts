import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import { AuthGuard, CurrentPrincipal, type AuthPrincipal } from "../../../identity";
import type {
  PushConfigView,
  PushSubscriptionListView,
  PushSubscriptionView,
  PushTestResultView,
  RevokePushSubscriptionView,
} from "../notification.views";
import {
  SendTestPushRequest,
  UnsubscribePushRequest,
  UpsertPushSubscriptionRequest,
} from "./push.requests";
import { PushService } from "./push.service";

@ApiTags("notifications-push")
@Controller("api/v1/notifications/push")
@UseGuards(AuthGuard)
export class PushController {
  constructor(@Inject(PushService) private readonly service: PushService) {}

  @Get("config")
  @ApiOperation({ summary: "웹 푸시 활성화 여부 및 VAPID 공개키 조회" })
  getConfig(): Promise<PushConfigView> {
    return this.service.getConfig();
  }

  @Get("subscriptions")
  @ApiOperation({ summary: "내 푸시 구독 기기 목록 조회" })
  listSubscriptions(
    @CurrentPrincipal() principal: AuthPrincipal,
  ): Promise<PushSubscriptionListView> {
    return this.service.listSubscriptions(principal);
  }

  @Put("subscriptions")
  @HttpCode(200)
  @ApiOperation({ summary: "푸시 구독 등록 또는 갱신(endpoint 기준 upsert)" })
  upsertSubscription(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(UpsertPushSubscriptionRequest) body: UpsertPushSubscriptionRequest,
  ): Promise<PushSubscriptionView> {
    return this.service.upsertSubscription(principal, body);
  }

  @Delete("subscriptions/:id")
  @HttpCode(200)
  @ApiOperation({ summary: "구독 ID로 푸시 구독 해지" })
  revokeById(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
  ): Promise<RevokePushSubscriptionView> {
    return this.service.revokeById(principal, id);
  }

  @Post("unsubscribe")
  @HttpCode(200)
  @ApiOperation({ summary: "endpoint로 푸시 구독 해지" })
  unsubscribe(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(UnsubscribePushRequest) body: UnsubscribePushRequest,
  ): Promise<RevokePushSubscriptionView> {
    return this.service.unsubscribeByEndpoint(principal, body);
  }

  @Post("test")
  @HttpCode(200)
  @ApiOperation({ summary: "내 활성 웹 푸시 구독에 테스트 알림 발송" })
  sendTest(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(SendTestPushRequest) body: SendTestPushRequest,
  ): Promise<PushTestResultView> {
    return this.service.sendTest(principal, body);
  }
}
