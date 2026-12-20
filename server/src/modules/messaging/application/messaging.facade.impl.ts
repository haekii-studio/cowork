import { Inject, Injectable } from "@nestjs/common";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { MessagingFacade } from "../messaging.facade";
import { MESSAGING_QUERY, type MessagingQuery } from "./messaging.query";

@Injectable()
export class MessagingFacadeImpl implements MessagingFacade {
  constructor(
    @Inject(MESSAGING_QUERY) private readonly query: MessagingQuery,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
  ) {}

  countUnreadRoomsForUser(userId: string): Promise<number> {
    return this.tx.inReadTx(() => this.query.countUnreadRoomsForUser(userId));
  }
}
