import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity";
import { FoundationNotificationsController } from "./application/notification/foundation-notifications.controller";
import { NotificationController } from "./application/notification/notification.controller";
import { NotificationService } from "./application/notification/notification.service";
import { NotificationsFacadeImpl } from "./application/notifications.facade.impl";
import { ChatPushCoalescer } from "./application/push/chat-push-coalescer";
import { PushDispatcher } from "./application/push/push-dispatcher";
import { PushSessionRevocationListener } from "./application/push/push-session-revocation.listener";
import { PushController } from "./application/push/push.controller";
import { PushService } from "./application/push/push.service";
import { NOTIFICATION_REPOSITORY_TOKEN } from "./domain/notification/notification.repository";
import { PUSH_CONFIG_REPOSITORY_TOKEN } from "./domain/push/push-config.repository";
import { PUSH_SUBSCRIPTION_REPOSITORY_TOKEN } from "./domain/push/push-subscription.repository";
import { WEB_PUSH_GATEWAY_TOKEN } from "./domain/push/web-push-gateway.port";
import { DrizzleNotificationRepository } from "./infrastructure/drizzle-notification.repository";
import { DrizzlePushConfigRepository } from "./infrastructure/drizzle-push-config.repository";
import { DrizzlePushSubscriptionRepository } from "./infrastructure/drizzle-push-subscription.repository";
import { WebPushGateway } from "./infrastructure/web-push.gateway";
import { NOTIFICATIONS_FACADE_TOKEN } from "./notifications.facade";

@Module({
  imports: [IdentityModule],
  controllers: [NotificationController, FoundationNotificationsController, PushController],
  providers: [
    DrizzleNotificationRepository,
    { provide: NOTIFICATION_REPOSITORY_TOKEN, useExisting: DrizzleNotificationRepository },
    DrizzlePushSubscriptionRepository,
    { provide: PUSH_SUBSCRIPTION_REPOSITORY_TOKEN, useExisting: DrizzlePushSubscriptionRepository },
    DrizzlePushConfigRepository,
    { provide: PUSH_CONFIG_REPOSITORY_TOKEN, useExisting: DrizzlePushConfigRepository },
    WebPushGateway,
    { provide: WEB_PUSH_GATEWAY_TOKEN, useExisting: WebPushGateway },
    ChatPushCoalescer,
    PushDispatcher,
    PushSessionRevocationListener,
    NotificationService,
    PushService,
    { provide: NOTIFICATIONS_FACADE_TOKEN, useClass: NotificationsFacadeImpl },
  ],
  exports: [NOTIFICATIONS_FACADE_TOKEN],
})
export class NotificationsModule {}
