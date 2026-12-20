import { Inject, Injectable } from "@nestjs/common";
import type {
  NotificationsFacade,
  SendNotificationInput,
  SendNotificationResult,
} from "../notifications.facade";
import { NotificationService } from "./notification.service";

@Injectable()
export class NotificationsFacadeImpl implements NotificationsFacade {
  constructor(@Inject(NotificationService) private readonly service: NotificationService) {}

  send(input: SendNotificationInput): Promise<SendNotificationResult> {
    return this.service.send(input);
  }
}
