import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity";
import { FoundationNotificationsController } from "./application/foundation-notifications.controller";
import { NotificationController } from "./application/notification.controller";
import { NotificationService } from "./application/notification.service";
import { NotificationsFacadeImpl } from "./application/notifications.facade.impl";
import { NOTIFICATION_REPOSITORY_TOKEN } from "./domain/notification.repository";
import { DrizzleNotificationRepository } from "./infrastructure/drizzle-notification.repository";
import { NOTIFICATIONS_FACADE_TOKEN } from "./notifications.facade";

@Module({
  imports: [IdentityModule],
  controllers: [NotificationController, FoundationNotificationsController],
  providers: [
    DrizzleNotificationRepository,
    { provide: NOTIFICATION_REPOSITORY_TOKEN, useExisting: DrizzleNotificationRepository },
    NotificationService,
    { provide: NOTIFICATIONS_FACADE_TOKEN, useClass: NotificationsFacadeImpl },
  ],
  exports: [NOTIFICATIONS_FACADE_TOKEN],
})
export class NotificationsModule {}
