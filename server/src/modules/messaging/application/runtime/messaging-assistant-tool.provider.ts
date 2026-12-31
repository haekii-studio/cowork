import { Inject, Injectable } from "@nestjs/common";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import type {
  AssistantToolBuildContext,
  AssistantToolProvider,
} from "../../../assistant";
import { MESSAGING_QUERY, type MessagingQuery } from "../messaging.query";

/**
 * 메시징 컨텍스트가 내부 비서(1:1 스레드·그룹 채널 공통)에 대화방 조회 도구를
 * 순환 의존 없이 등록하기 위한 AssistantToolProvider 구현체입니다.
 */
@Injectable()
export class MessagingAssistantToolProvider implements AssistantToolProvider {
  readonly id = "messaging";

  constructor(
    @Inject(MESSAGING_QUERY) private readonly query: MessagingQuery,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
  ) {}

  buildTools(context: AssistantToolBuildContext) {
    return [
      {
        name: "channel_list",
        description: "현재 사용자가 참여 중인 활성 채널 및 그룹 대화방 목록을 조회합니다.",
        source: "core" as const,
        inputJsonSchema: { type: "object", properties: {} },
        execute: async () => {
          const records = await this.tx.inReadTx(() =>
            this.query.listRoomsForUser(context.principal.userId),
          );
          return records
            .filter((r) => r.room.kind === "group")
            .map((r) => ({
              id: r.room.id,
              name: r.room.name,
              description: r.room.description,
              roomType: r.room.roomType,
              memberCount: r.activeMembers.length,
              isDefaultChannel: r.room.isDefaultChannel(),
            }));
        },
      },
    ];
  }
}
