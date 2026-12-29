import { Inject, Injectable } from "@nestjs/common";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import type { BotDeletedEvent, BotLifecycleHook } from "../../../assistant";
import {
  REALTIME_BROKER_PORT,
  type RealtimeBrokerPort,
} from "../../domain/ports/realtime-broker.port";
import {
  CHAT_ROOM_REPOSITORY,
  type ChatRoomRepository,
} from "../../domain/room/chat-room.repository";

/**
 * 에이전트가 삭제되면 해당 에이전트와의 1:1 다이렉트 메시지를 영구 삭제하고
 * 참여 멤버의 사이드바와 열린 화면을 실시간으로 갱신합니다.
 */
@Injectable()
export class BotDeletedRoomCleanupHook implements BotLifecycleHook {
  constructor(
    @Inject(CHAT_ROOM_REPOSITORY) private readonly roomRepo: ChatRoomRepository,
    @Inject(REALTIME_BROKER_PORT) private readonly broker: RealtimeBrokerPort,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
  ) {}

  async onBotDeleted(event: BotDeletedEvent): Promise<void> {
    const deleted = await this.tx.inWriteTx(() =>
      this.roomRepo.deleteBotDmRoomsByBotId(event.botId),
    );
    for (const item of deleted) {
      if (item.memberUserIds.length > 0) {
        this.broker.publishToUsers(item.memberUserIds, {
          type: "room.updated",
          roomId: item.roomId,
          deleted: true,
        });
      }
    }
  }
}
