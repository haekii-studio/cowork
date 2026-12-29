import { Inject, Injectable, Optional } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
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
 * 에이전트가 삭제되면 1:1 다이렉트 메시지를 영구 삭제하고 그룹/채널 멤버를 퇴장 처리한 뒤
 * 참여 멤버의 사이드바와 열린 화면을 실시간으로 갱신합니다.
 */
@Injectable()
export class BotDeletedRoomCleanupHook implements BotLifecycleHook {
  constructor(
    @Inject(CHAT_ROOM_REPOSITORY) private readonly roomRepo: ChatRoomRepository,
    @Inject(REALTIME_BROKER_PORT) private readonly broker: RealtimeBrokerPort,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Optional() @Inject(CLOCK_TOKEN) private readonly clock?: Clock,
  ) {}

  async onBotDeleted(event: BotDeletedEvent): Promise<void> {
    const now = this.clock?.now() ?? new Date();
    // 단일 트랜잭션 안에서 pg.Client 동시 쿼리를 피하려고 순차 정리합니다.
    const { deleted, leftGroups } = await this.tx.inWriteTx(async () => {
      const removedDms = await this.roomRepo.deleteBotDmRoomsByBotId(event.botId);
      const updatedGroups = this.roomRepo.markBotLeftGroupRooms
        ? await this.roomRepo.markBotLeftGroupRooms(event.botId, now)
        : [];
      return { deleted: removedDms, leftGroups: updatedGroups };
    });
    for (const item of deleted) {
      if (item.memberUserIds.length > 0) {
        this.broker.publishToUsers(item.memberUserIds, {
          type: "room.updated",
          roomId: item.roomId,
          deleted: true,
        });
      }
    }
    for (const item of leftGroups) {
      if (item.memberUserIds.length > 0) {
        this.broker.publishToUsers(item.memberUserIds, {
          type: "room.updated",
          roomId: item.roomId,
        });
      }
    }
  }
}
