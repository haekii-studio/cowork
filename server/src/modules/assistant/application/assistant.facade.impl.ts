import { Inject, Injectable } from "@nestjs/common";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type {
  AssistantFacade,
  AssistantMemoryCategory,
  BotSummary,
  BotTurnInput,
  BotTurnResult,
  RoomMemorySummary,
  SystemAgentsBundle,
} from "../assistant.facade";
import { ASSISTANT_REPOSITORY, type AssistantRepository } from "../domain/assistant.repository";
import { AssistantService } from "./chat/assistant.service";

@Injectable()
export class AssistantFacadeImpl implements AssistantFacade {
  constructor(
    @Inject(ASSISTANT_REPOSITORY) private readonly repo: AssistantRepository,
    @Inject(AssistantService) private readonly assistantService: AssistantService,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
  ) {}

  countPendingApprovalsForUser(userId: string): Promise<number> {
    return this.tx.inReadTx(() => this.repo.countPendingApprovals(userId));
  }

  ensurePersonalBot(actor: { userId: string; displayName: string }): Promise<BotSummary> {
    return this.assistantService.ensurePersonalBotSummary(actor);
  }

  ensureSystemAgents(preferredOwnerUserId?: string): Promise<SystemAgentsBundle | null> {
    return this.assistantService.ensureSystemAgents(preferredOwnerUserId);
  }

  listAccessibleBots(userId: string): Promise<BotSummary[]> {
    return this.assistantService.listAccessibleBotSummaries(userId);
  }

  findBotsByIds(
    ids: ReadonlyArray<string>,
    options?: { includeDeleted?: boolean },
  ): Promise<Map<string, BotSummary>> {
    return this.assistantService.findBotSummariesByIds(ids, options);
  }

  findReadableBot(botId: string, userId: string): Promise<BotSummary | null> {
    return this.assistantService.findReadableBotSummary(botId, userId);
  }

  listRoomMemories(roomId: string, limit?: number): Promise<RoomMemorySummary[]> {
    return this.assistantService.listRoomMemorySummaries(roomId, limit);
  }

  createRoomMemory(params: {
    roomId: string;
    ownerUserId: string;
    profileId?: string | null;
    category: AssistantMemoryCategory;
    content: string;
    importance?: number;
  }): Promise<RoomMemorySummary> {
    return this.assistantService.createRoomMemorySummary(params);
  }

  deleteRoomMemory(roomId: string, memoryId: string): Promise<boolean> {
    return this.assistantService.deleteRoomMemoryByRoom(roomId, memoryId);
  }

  updateBotProfile(
    actor: { userId: string; email: string; displayName: string; role: "owner" | "admin" | "member" },
    botId: string,
    patch: {
      name?: string;
      description?: string;
      systemInstructions?: string;
      preferredModel?: string | null;
    },
  ): Promise<BotSummary> {
    return this.assistantService.updateBotProfileForApproval(actor, botId, patch);
  }

  summarizeConversation(params: {
    botId: string;
    existingSummary: string;
    messages: ReadonlyArray<{ speaker: string; content: string }>;
    maxChars?: number;
  }): Promise<string> {
    return this.assistantService.summarizeConversationForMessaging(params);
  }

  runBotTurn(input: BotTurnInput): Promise<BotTurnResult> {
    return this.assistantService.runBotTurnForMessaging(input);
  }

  executeApprovedCoreTool(
    actor: {
      userId: string;
      email: string;
      displayName: string;
      role: "owner" | "admin" | "member";
      permissions?: readonly string[];
    },
    toolName: string,
    toolArgs: Record<string, unknown>,
  ): Promise<string | null> {
    return this.assistantService.executeApprovedCoreTool(actor, toolName, toolArgs);
  }
}
