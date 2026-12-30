import { Inject, Injectable } from "@nestjs/common";
import type {
  DispatchChatPushInput,
  DispatchChatPushResult,
  NotificationsFacade,
  SendNotificationInput,
  SendNotificationResult,
} from "../notifications.facade";
import { NotificationService } from "./notification/notification.service";
import { PushDispatcher } from "./push/push-dispatcher";

@Injectable()
export class NotificationsFacadeImpl implements NotificationsFacade {
  constructor(
    @Inject(NotificationService) private readonly service: NotificationService,
    @Inject(PushDispatcher) private readonly pushDispatcher: PushDispatcher,
  ) {}

  send(input: SendNotificationInput): Promise<SendNotificationResult> {
    return this.service.send(input);
  }

  dispatchChatPush(input: DispatchChatPushInput): Promise<DispatchChatPushResult> {
    return this.pushDispatcher.dispatchChatPush(input);
  }
}
