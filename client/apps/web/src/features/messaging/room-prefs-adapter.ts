import type {
  AgentApprovalPolicy,
  AgentThinkingOverride,
  ChatRoomSummaryView,
  ChatRoomType,
  RoomNotifyMode,
} from "@/shared/api/types";

export type { RoomNotifyMode, AgentApprovalPolicy };
export type RoomKindOverride = ChatRoomType;

export interface RoomPref {
  roomType?: ChatRoomType;
  notifyMode?: RoomNotifyMode;
  hidden?: boolean;
  archived?: boolean;
  defaultBotIds?: string[];
  overrideModel?: string | null;
  overrideThinking?: AgentThinkingOverride | null;
  approvalPolicy?: AgentApprovalPolicy;
  retentionDays?: number;
}

/**
 * 서버 ChatRoomSummaryView / ChatRoomDetailView에서 방별 설정을 정규화합니다.
 */
export function resolveRoomPref(
  room?: Partial<
    Pick<
      ChatRoomSummaryView,
      | "kind"
      | "roomType"
      | "muted"
      | "notifyMode"
      | "hidden"
      | "archived"
      | "defaultBotIds"
      | "overrideModel"
      | "overrideThinking"
      | "approvalPolicy"
      | "retentionDays"
    >
  > | null,
): RoomPref {
  if (!room) return {};
  return {
    roomType: room.roomType ?? (room.kind === "group" ? "channel_public" : "group"),
    notifyMode: room.notifyMode ?? (room.muted ? "mute" : "mentions"),
    hidden: Boolean(room.hidden),
    archived: Boolean(room.archived),
    defaultBotIds: room.defaultBotIds ?? [],
    overrideModel: room.overrideModel ?? null,
    overrideThinking: room.overrideThinking ?? null,
    approvalPolicy: room.approvalPolicy ?? "read_auto",
    retentionDays: room.retentionDays ?? 0,
  };
}
