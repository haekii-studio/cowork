import type { ChatAttachment } from "../domain/message/chat-attachment";
import type { ChatMessage } from "../domain/message/chat-message";
import type { ChatRoom } from "../domain/room/chat-room";
import type { ChatRoomMember } from "../domain/room/chat-room-member";

export interface UserRoomRecord {
  room: ChatRoom;
  membership: ChatRoomMember;
  activeMembers: ChatRoomMember[];
}

export interface MessagePageRecord {
  messages: ChatMessage[];
  hasMoreBefore: boolean;
  attachmentsByMessageId: Map<string, ChatAttachment[]>;
  reactionsByMessageId: Map<string, Array<{ userId: string; emoji: string }>>;
  replyTargetsById: Map<string, ChatMessage>;
}

export interface MessagingQuery {
  listRoomsForUser(userId: string): Promise<UserRoomRecord[]>;
  countUnreadRoomsForUser(userId: string): Promise<number>;
  listRoomMessages(params: {
    roomId: string;
    beforeSeq?: number;
    afterSeq?: number;
    q?: string;
    limit: number;
  }): Promise<MessagePageRecord>;
  listRoomAttachments(roomId: string, limit: number): Promise<ChatAttachment[]>;
  countActiveSchedulesByRoom(roomId: string): Promise<number>;
}

export const MESSAGING_QUERY = Symbol("MESSAGING_QUERY");
