import { Inject, Injectable } from "@nestjs/common";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { AssistantFacade } from "../assistant.facade";
import { ASSISTANT_REPOSITORY, type AssistantRepository } from "../domain/assistant.repository";

@Injectable()
export class AssistantFacadeImpl implements AssistantFacade {
  constructor(
    @Inject(ASSISTANT_REPOSITORY) private readonly repo: AssistantRepository,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
  ) {}

  countPendingApprovalsForUser(userId: string): Promise<number> {
    return this.tx.inReadTx(() => this.repo.countPendingApprovals(userId));
  }
}
