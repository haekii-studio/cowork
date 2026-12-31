import { Inject, Module, type OnModuleInit } from "@nestjs/common";
import {
  ASSISTANT_TOOL_REGISTRY_TOKEN,
  AssistantModule,
  BOT_LIFECYCLE_REGISTRY_TOKEN,
  type AssistantToolRegistry,
  type BotLifecycleRegistry,
} from "../assistant";
import { BrandingModule } from "../branding";
import { FeedModule } from "../feed";
import {
  IdentityModule,
  USER_ONBOARDING_REGISTRY_TOKEN,
  type UserOnboardingRegistry,
} from "../identity";
import { NotificationsModule } from "../notifications";
import { OntologyModule } from "../ontology";
import { StorageModule } from "../storage";
import { ApprovalsController } from "./application/approvals/approvals.controller";
import { ApprovalsService } from "./application/approvals/approvals.service";
import { BookmarksController } from "./application/bookmarks/bookmarks.controller";
import { BookmarksService } from "./application/bookmarks/bookmarks.service";
import { MessagesController } from "./application/messages/messages.controller";
import { MessagesService } from "./application/messages/messages.service";
import { MessagingFacadeImpl } from "./application/messaging.facade.impl";
import { MESSAGING_QUERY } from "./application/messaging.query";
import { MessagingPolicyController } from "./application/policy/messaging-policy.controller";
import { MessagingPolicyService } from "./application/policy/messaging-policy.service";
import { OnboardingDmHook } from "./application/onboarding/onboarding-dm.hook";
import { MessagingWsGateway } from "./application/realtime/messaging-ws.gateway";
import { BotDeletedRoomCleanupHook } from "./application/rooms/bot-deleted-room-cleanup.hook";
import { RoomMemoriesController } from "./application/rooms/room-memories.controller";
import { RoomMemoriesService } from "./application/rooms/room-memories.service";
import { RoomsController } from "./application/rooms/rooms.controller";
import { RoomsService } from "./application/rooms/rooms.service";
import { BotTurnOrchestrator } from "./application/runtime/bot-turn.orchestrator";
import { MessagingAssistantToolProvider } from "./application/runtime/messaging-assistant-tool.provider";
import { MessagingPresenter } from "./application/runtime/messaging-presenter";
import { ProactiveBotDmDispatcher } from "./application/runtime/proactive-bot-dm.dispatcher";
import { SchedulesController } from "./application/schedules/schedules.controller";
import { SchedulesService } from "./application/schedules/schedules.service";
import { CHAT_APPROVAL_REPOSITORY } from "./domain/approval/chat-approval.repository";
import { CHAT_MESSAGE_BOOKMARK_REPOSITORY } from "./domain/bookmark/chat-message-bookmark.repository";
import { CHAT_MESSAGE_REPOSITORY } from "./domain/message/chat-message.repository";
import { WORKSPACE_MESSAGING_POLICY_REPOSITORY } from "./domain/policy/workspace-messaging-policy.repository";
import { REALTIME_BROKER_PORT } from "./domain/ports/realtime-broker.port";
import { CHAT_ROOM_REPOSITORY } from "./domain/room/chat-room.repository";
import { BOT_SCHEDULE_REPOSITORY } from "./domain/schedule/bot-schedule.repository";
import { BotScheduleRunner } from "./infrastructure/bot-schedule.runner";
import { DrizzleBotScheduleRepository } from "./infrastructure/drizzle-bot-schedule.repository";
import { DrizzleChatApprovalRepository } from "./infrastructure/drizzle-chat-approval.repository";
import { DrizzleChatMessageBookmarkRepository } from "./infrastructure/drizzle-chat-message-bookmark.repository";
import { DrizzleChatMessageRepository } from "./infrastructure/drizzle-chat-message.repository";
import { DrizzleChatRoomRepository } from "./infrastructure/drizzle-chat-room.repository";
import { DrizzleMessagingQuery } from "./infrastructure/drizzle-messaging.query";
import { DrizzleWorkspaceMessagingPolicyRepository } from "./infrastructure/drizzle-workspace-messaging-policy.repository";
import { InMemoryRealtimeBroker } from "./infrastructure/in-memory-realtime.broker";
import { MESSAGING_FACADE_TOKEN } from "./messaging.facade";

@Module({
  imports: [
    IdentityModule,
    BrandingModule,
    AssistantModule,
    StorageModule,
    NotificationsModule,
    OntologyModule,
    FeedModule,
  ],
  controllers: [
    RoomsController,
    RoomMemoriesController,
    MessagesController,
    ApprovalsController,
    SchedulesController,
    BookmarksController,
    MessagingPolicyController,
  ],
  providers: [
    { provide: CHAT_ROOM_REPOSITORY, useClass: DrizzleChatRoomRepository },
    { provide: CHAT_MESSAGE_REPOSITORY, useClass: DrizzleChatMessageRepository },
    { provide: CHAT_APPROVAL_REPOSITORY, useClass: DrizzleChatApprovalRepository },
    { provide: BOT_SCHEDULE_REPOSITORY, useClass: DrizzleBotScheduleRepository },
    {
      provide: CHAT_MESSAGE_BOOKMARK_REPOSITORY,
      useClass: DrizzleChatMessageBookmarkRepository,
    },
    {
      provide: WORKSPACE_MESSAGING_POLICY_REPOSITORY,
      useClass: DrizzleWorkspaceMessagingPolicyRepository,
    },
    { provide: MESSAGING_QUERY, useClass: DrizzleMessagingQuery },
    { provide: REALTIME_BROKER_PORT, useClass: InMemoryRealtimeBroker },
    MessagingPresenter,
    ProactiveBotDmDispatcher,
    OnboardingDmHook,
    BotDeletedRoomCleanupHook,
    MessagingAssistantToolProvider,
    BotTurnOrchestrator,
    RoomsService,
    RoomMemoriesService,
    MessagesService,
    ApprovalsService,
    SchedulesService,
    BookmarksService,
    MessagingPolicyService,
    MessagingWsGateway,
    BotScheduleRunner,
    { provide: MESSAGING_FACADE_TOKEN, useClass: MessagingFacadeImpl },
  ],
  exports: [MESSAGING_FACADE_TOKEN, MessagingWsGateway],
})
export class MessagingModule implements OnModuleInit {
  constructor(
    @Inject(USER_ONBOARDING_REGISTRY_TOKEN)
    private readonly onboardingRegistry: UserOnboardingRegistry,
    @Inject(OnboardingDmHook)
    private readonly onboardingDmHook: OnboardingDmHook,
    @Inject(BOT_LIFECYCLE_REGISTRY_TOKEN)
    private readonly botLifecycleRegistry: BotLifecycleRegistry,
    @Inject(BotDeletedRoomCleanupHook)
    private readonly botDeletedRoomCleanupHook: BotDeletedRoomCleanupHook,
    @Inject(ASSISTANT_TOOL_REGISTRY_TOKEN)
    private readonly assistantToolRegistry: AssistantToolRegistry,
    @Inject(MessagingAssistantToolProvider)
    private readonly messagingAssistantToolProvider: MessagingAssistantToolProvider,
  ) {}

  onModuleInit(): void {
    this.onboardingRegistry.register(this.onboardingDmHook);
    this.botLifecycleRegistry.register(this.botDeletedRoomCleanupHook);
    this.assistantToolRegistry.register(this.messagingAssistantToolProvider);
  }
}
