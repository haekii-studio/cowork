import type { ChatRoom } from "./chat-room";
import type { ChatRoomMember } from "./chat-room-member";

export interface ChatRoomRepository {
  findById(roomId: string): Promise<ChatRoom | null>;
  findByDirectKey(directKey: string): Promise<ChatRoom | null>;
  saveRoom(room: ChatRoom): Promise<void>;
  deleteRoom(roomId: string): Promise<void>;
  /** 특정 에이전트의 1:1 DM 방을 모두 영구 삭제하고, 알림을 보낼 참여 사용자 ID 목록을 반환합니다. */
  deleteBotDmRoomsByBotId(
    botId: string,
  ): Promise<Array<{ roomId: string; memberUserIds: string[] }>>;
  /** 그룹/채널에 남아 있는 삭제된 에이전트 멤버를 퇴장(left_at) 처리하고, 갱신 알림을 보낼 참여 사용자 ID 목록을 반환합니다. */
  markBotLeftGroupRooms?(
    botId: string,
    now: Date,
  ): Promise<Array<{ roomId: string; memberUserIds: string[] }>>;

  /** 방 단위 행 잠금(FOR UPDATE)으로 단조 seq를 원자적으로 발급합니다. */
  allocateNextSeq(roomId: string): Promise<number>;

  listActiveMembers(roomId: string): Promise<ChatRoomMember[]>;
  findActiveUserMember(roomId: string, userId: string): Promise<ChatRoomMember | null>;
  findActiveBotMember(roomId: string, botId: string): Promise<ChatRoomMember | null>;
  findMemberById(memberId: string): Promise<ChatRoomMember | null>;
  listActiveUserIdsInRoom(roomId: string): Promise<string[]>;
  saveMember(member: ChatRoomMember): Promise<void>;
  saveMembers(members: ReadonlyArray<ChatRoomMember>): Promise<void>;
}

export const CHAT_ROOM_REPOSITORY = Symbol("CHAT_ROOM_REPOSITORY");
