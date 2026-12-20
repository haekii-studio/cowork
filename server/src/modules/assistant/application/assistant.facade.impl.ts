import { Inject, Injectable } from "@nestjs/common";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { AssistantFacade, BotSummary, BotTurnInput, BotTurnResult } from "../assistant.facade";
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

  listAccessibleBots(userId: string): Promise<BotSummary[]> {
    return this.assistantService.listAccessibleBotSummaries(userId);
  }

  findBotsByIds(ids: ReadonlyArray<string>): Promise<Map<string, BotSummary>> {
    return this.assistantService.findBotSummariesByIds(ids);
  }

  findReadableBot(botId: string, userId: string): Promise<BotSummary | null> {
    return this.assistantService.findReadableBotSummary(botId, userId);
  }

  runBotTurn(input: BotTurnInput): Promise<BotTurnResult> {
    return this.assistantService.runBotTurnForMessaging(input);
  }
}
