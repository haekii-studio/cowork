import type { EntityData } from "../../../../shared/domain/entity-data";
import type { ChatMemberRole, ChatMemberType, RoomNotifyMode } from "../../messaging.facade";

export class ChatRoomMember {
  readonly id!: string;
  readonly roomId!: string;
  readonly memberType!: ChatMemberType;
  readonly userId!: string | null;
  readonly botId!: string | null;
  readonly role!: ChatMemberRole;
  readonly lastReadSeq!: number;
  readonly pinned!: boolean;
  readonly muted!: boolean;
  readonly notifyMode!: RoomNotifyMode;
  readonly hidden!: boolean;
  readonly joinedAt!: Date;
  readonly leftAt!: Date | null;

  private constructor(data: EntityData<ChatRoomMember>) {
    Object.assign(this, data);
  }

  static createUser(params: {
    id: string;
    roomId: string;
    userId: string;
    role: ChatMemberRole;
    pinned?: boolean;
    now: Date;
  }): ChatRoomMember {
    return new ChatRoomMember({
      id: params.id,
      roomId: params.roomId,
      memberType: "user",
      userId: params.userId,
      botId: null,
      role: params.role,
      lastReadSeq: 0,
      pinned: Boolean(params.pinned),
      muted: false,
      notifyMode: "mentions",
      hidden: false,
      joinedAt: params.now,
      leftAt: null,
    });
  }

  static createBot(params: {
    id: string;
    roomId: string;
    botId: string;
    now: Date;
  }): ChatRoomMember {
    return new ChatRoomMember({
      id: params.id,
      roomId: params.roomId,
      memberType: "bot",
      userId: null,
      botId: params.botId,
      role: "member",
      lastReadSeq: 0,
      pinned: false,
      muted: false,
      notifyMode: "mentions",
      hidden: false,
      joinedAt: params.now,
      leftAt: null,
    });
  }

  static reconstitute(row: EntityData<ChatRoomMember>): ChatRoomMember {
    return new ChatRoomMember({
      ...row,
      userId: row.userId ?? null,
      botId: row.botId ?? null,
      notifyMode: row.notifyMode ?? (row.muted ? "mute" : "mentions"),
      hidden: Boolean(row.hidden),
      leftAt: row.leftAt ?? null,
    });
  }

  isActive(): boolean {
    return this.leftAt === null;
  }

  markRead(seq: number): void {
    if (seq > this.lastReadSeq) {
      this.assign({ lastReadSeq: seq });
    }
  }

  updatePreferences(params: {
    pinned?: boolean;
    muted?: boolean;
    notifyMode?: RoomNotifyMode;
    hidden?: boolean;
  }): void {
    let nextNotifyMode: RoomNotifyMode = this.notifyMode;
    let nextMuted: boolean = this.muted;
    if (params.notifyMode !== undefined) {
      nextNotifyMode = params.notifyMode;
      nextMuted = params.notifyMode === "mute";
    } else if (params.muted !== undefined) {
      nextMuted = params.muted;
      nextNotifyMode = params.muted
        ? "mute"
        : this.notifyMode === "mute"
          ? "mentions"
          : this.notifyMode;
    }
    this.assign({
      pinned: params.pinned !== undefined ? params.pinned : this.pinned,
      muted: nextMuted,
      notifyMode: nextNotifyMode,
      hidden: params.hidden !== undefined ? params.hidden : this.hidden,
    });
  }

  leave(now: Date): void {
    this.assign({ leftAt: now });
  }

  private assign(patch: Partial<EntityData<ChatRoomMember>>): void {
    Object.assign(this, patch);
  }
}
