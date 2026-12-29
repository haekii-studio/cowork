import { Inject, Injectable } from "@nestjs/common";
import { BusinessException } from "../../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../../shared/error/error-code";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import {
  ASSISTANT_FACADE_TOKEN,
  type AssistantFacade,
  type RoomMemorySummary,
} from "../../../assistant";
import type { AuthPrincipal } from "../../../identity";
import {
  CHAT_ROOM_REPOSITORY,
  type ChatRoomRepository,
} from "../../domain/room/chat-room.repository";
import { MessagingErrorCode } from "../messaging.error-code";
import type { CreateRoomMemoryRequest } from "./room-memories.requests";

@Injectable()
export class RoomMemoriesService {
  constructor(
    @Inject(CHAT_ROOM_REPOSITORY) private readonly roomRepo: ChatRoomRepository,
    @Inject(ASSISTANT_FACADE_TOKEN) private readonly assistant: AssistantFacade,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
  ) {}

  async list(principal: AuthPrincipal, roomId: string): Promise<RoomMemorySummary[]> {
    const room = await this.assertGroupRoomMember(roomId, principal.userId);
    return this.assistant.listRoomMemories(room.id, 100);
  }

  async create(
    principal: AuthPrincipal,
    roomId: string,
    body: CreateRoomMemoryRequest,
  ): Promise<RoomMemorySummary> {
    const room = await this.assertGroupRoomMember(roomId, principal.userId);
    return this.assistant.createRoomMemory({
      roomId: room.id,
      ownerUserId: principal.userId,
      profileId: room.primaryBotId ?? null,
      category: body.category,
      content: body.content,
      importance: body.importance,
    });
  }

  async remove(principal: AuthPrincipal, roomId: string, memoryId: string): Promise<void> {
    const room = await this.assertGroupRoomMember(roomId, principal.userId);
    const deleted = await this.assistant.deleteRoomMemory(room.id, memoryId);
    if (!deleted) {
      throw new BusinessException(
        CommonErrorCode.NOT_FOUND,
        "이 대화방의 공유 기억을 찾을 수 없습니다.",
      );
    }
  }

  private async assertGroupRoomMember(roomId: string, userId: string) {
    const [room, membership] = await this.tx.inReadTx(async () => {
      const foundRoom = await this.roomRepo.findById(roomId);
      if (!foundRoom) return [null, null] as const;
      const foundMembership = await this.roomRepo.findActiveUserMember(foundRoom.id, userId);
      return [foundRoom, foundMembership] as const;
    });
    if (!room || !membership) {
      throw new BusinessException(MessagingErrorCode.ROOM_NOT_FOUND);
    }
    if (room.kind !== "group") {
      throw new BusinessException(
        MessagingErrorCode.ROOM_FORBIDDEN,
        "방 공유 기억은 그룹 채팅방에서만 관리할 수 있습니다.",
      );
    }
    return room;
  }
}
