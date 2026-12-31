import { Inject, Injectable } from "@nestjs/common";
import type { AuthPrincipal } from "../../identity";
import type {
  DispatchChatPushInput,
  DispatchChatPushResult,
  NotificationsFacade,
  SendNotificationInput,
  SendNotificationResult,
} from "../notifications.facade";
import { NotificationService } from "./notification/notification.service";
import type { NotificationListView, NotificationView } from "./notification.views";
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

  listForUser(
    principal: AuthPrincipal,
    query: { unreadOnly?: boolean; limit: number },
  ): Promise<NotificationListView> {
    return this.service.listForUser(principal, {
      unreadOnly: query.unreadOnly ?? false,
      limit: query.limit,
    });
  }

  markRead(principal: AuthPrincipal, id: string): Promise<NotificationView> {
    return this.service.markRead(principal, id);
  }

  markAllRead(principal: AuthPrincipal): Promise<{ markedCount: number }> {
    return this.service.markAllRead(principal);
  }
}
