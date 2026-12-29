import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import { generatePublicId, isPublicId } from "../../../../shared/domain/public-id";
import type {
  AgentApprovalPolicy,
  AgentThinkingOverride,
  ChatRoomKind,
  ChatRoomType,
} from "../../messaging.facade";

export class ChatRoom {
  static readonly DEFAULT_CHANNEL_KEY = "channel:default";
  static readonly DEFAULT_CHANNEL_NAME = "일반";
  private static readonly MAX_NAME_LENGTH = 80;
  private static readonly MAX_DESCRIPTION_LENGTH = 300;
  private static readonly MAX_PREVIEW_LENGTH = 160;

  readonly id!: string;
  readonly publicId!: string;
  readonly kind!: ChatRoomKind;
  readonly directKey!: string | null;
  readonly name!: string;
  readonly description!: string;
  readonly roomType!: ChatRoomType;
  readonly defaultBotIds!: ReadonlyArray<string>;
  readonly overrideModel!: string | null;
  readonly overrideThinking!: AgentThinkingOverride | null;
  readonly approvalPolicy!: AgentApprovalPolicy;
  readonly retentionDays!: number;
  readonly createdByUserId!: string | null;
  readonly primaryBotId!: string | null;
  readonly lastSeq!: number;
  readonly contextResetSeq!: number;
  readonly rollingSummary!: string;
  readonly summarizedUntilSeq!: number;
  readonly lastMessagePreview!: string;
  readonly lastMessageAt!: Date;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly archivedAt!: Date | null;

  private constructor(data: EntityData<ChatRoom>) {
    Object.assign(this, data);
  }

  static dmDirectKey(userAId: string, userBId: string): string {
    if (userAId === userBId) {
      throw new DomainRuleViolation("자기 자신과는 1:1 DM 방을 만들 수 없습니다.");
    }
    const [first, second] = userAId < userBId ? [userAId, userBId] : [userBId, userAId];
    return `dm:${first}:${second}`;
  }

  static botDmDirectKey(userId: string, botId: string): string {
    return `bot_dm:${userId}:${botId}`;
  }

  static createDm(params: {
    id: string;
    publicId?: string;
    userAId: string;
    userBId: string;
    createdByUserId: string;
    now: Date;
  }): ChatRoom {
    return new ChatRoom({
      id: params.id,
      publicId: ChatRoom.resolvePublicId(params.publicId),
      kind: "dm",
      directKey: ChatRoom.dmDirectKey(params.userAId, params.userBId),
      name: "",
      description: "",
      roomType: "group",
      defaultBotIds: [],
      overrideModel: null,
      overrideThinking: null,
      approvalPolicy: "read_auto",
      retentionDays: 0,
      createdByUserId: params.createdByUserId,
      primaryBotId: null,
      lastSeq: 0,
      contextResetSeq: 0,
      rollingSummary: "",
      summarizedUntilSeq: 0,
      lastMessagePreview: "",
      lastMessageAt: params.now,
      createdAt: params.now,
      updatedAt: params.now,
      archivedAt: null,
    });
  }

  static createBotDm(params: {
    id: string;
    publicId?: string;
    userId: string;
    botId: string;
    botName: string;
    now: Date;
  }): ChatRoom {
    return new ChatRoom({
      id: params.id,
      publicId: ChatRoom.resolvePublicId(params.publicId),
      kind: "bot_dm",
      directKey: ChatRoom.botDmDirectKey(params.userId, params.botId),
      name: params.botName.trim().slice(0, ChatRoom.MAX_NAME_LENGTH),
      description: "",
      roomType: "group",
      defaultBotIds: [],
      overrideModel: null,
      overrideThinking: null,
      approvalPolicy: "read_auto",
      retentionDays: 0,
      createdByUserId: params.userId,
      primaryBotId: params.botId,
      lastSeq: 0,
      contextResetSeq: 0,
      rollingSummary: "",
      summarizedUntilSeq: 0,
      lastMessagePreview: "",
      lastMessageAt: params.now,
      createdAt: params.now,
      updatedAt: params.now,
      archivedAt: null,
    });
  }

  static createGroup(params: {
    id: string;
    publicId?: string;
    name: string;
    description?: string;
    roomType?: ChatRoomType;
    createdByUserId: string;
    now: Date;
  }): ChatRoom {
    const name = params.name.trim();
    const description = (params.description ?? "").trim();
    if (!name || name.length > ChatRoom.MAX_NAME_LENGTH) {
      throw new DomainRuleViolation(`그룹 방 이름은 1~${ChatRoom.MAX_NAME_LENGTH}자여야 합니다.`);
    }
    if (description.length > ChatRoom.MAX_DESCRIPTION_LENGTH) {
      throw new DomainRuleViolation(
        `그룹 설명은 최대 ${ChatRoom.MAX_DESCRIPTION_LENGTH}자까지 입력할 수 있습니다.`,
      );
    }
    return new ChatRoom({
      id: params.id,
      publicId: ChatRoom.resolvePublicId(params.publicId),
      kind: "group",
      directKey: null,
      name,
      description,
      roomType: params.roomType ?? "channel_public",
      defaultBotIds: [],
      overrideModel: null,
      overrideThinking: null,
      approvalPolicy: "read_auto",
      retentionDays: 0,
      createdByUserId: params.createdByUserId,
      primaryBotId: null,
      lastSeq: 0,
      contextResetSeq: 0,
      rollingSummary: "",
      summarizedUntilSeq: 0,
      lastMessagePreview: "",
      lastMessageAt: params.now,
      createdAt: params.now,
      updatedAt: params.now,
      archivedAt: null,
    });
  }

  static createDefaultChannel(params: {
    id: string;
    publicId?: string;
    createdByUserId: string;
    now: Date;
  }): ChatRoom {
    return new ChatRoom({
      id: params.id,
      publicId: ChatRoom.resolvePublicId(params.publicId),
      kind: "group",
      directKey: ChatRoom.DEFAULT_CHANNEL_KEY,
      name: ChatRoom.DEFAULT_CHANNEL_NAME,
      description: "워크스페이스 기본 공개 채널",
      roomType: "channel_public",
      defaultBotIds: [],
      overrideModel: null,
      overrideThinking: null,
      approvalPolicy: "read_auto",
      retentionDays: 0,
      createdByUserId: params.createdByUserId,
      primaryBotId: null,
      lastSeq: 0,
      contextResetSeq: 0,
      rollingSummary: "",
      summarizedUntilSeq: 0,
      lastMessagePreview: "",
      lastMessageAt: params.now,
      createdAt: params.now,
      updatedAt: params.now,
      archivedAt: null,
    });
  }

  isDefaultChannel(): boolean {
    return this.directKey === ChatRoom.DEFAULT_CHANNEL_KEY;
  }

  static reconstitute(row: EntityData<ChatRoom>): ChatRoom {
    return new ChatRoom({
      ...row,
      directKey: row.directKey ?? null,
      description: row.description ?? "",
      roomType: row.roomType ?? "channel_public",
      defaultBotIds: Array.isArray(row.defaultBotIds) ? [...row.defaultBotIds] : [],
      overrideModel: row.overrideModel ?? null,
      overrideThinking: row.overrideThinking ?? null,
      approvalPolicy: row.approvalPolicy ?? "read_auto",
      retentionDays: Number.isFinite(row.retentionDays) ? Math.max(0, row.retentionDays) : 0,
      createdByUserId: row.createdByUserId ?? null,
      primaryBotId: row.primaryBotId ?? null,
      rollingSummary: row.rollingSummary ?? "",
      lastMessagePreview: row.lastMessagePreview ?? "",
      archivedAt: row.archivedAt ?? null,
    });
  }

  updateInfo(params: { name?: string; description?: string; now: Date }): void {
    if (this.kind !== "group") {
      throw new DomainRuleViolation("1:1 대화방의 이름이나 설명은 직접 변경할 수 없습니다.");
    }
    const nextName = params.name !== undefined ? params.name.trim() : this.name;
    const nextDescription =
      params.description !== undefined ? params.description.trim() : this.description;
    if (!nextName || nextName.length > ChatRoom.MAX_NAME_LENGTH) {
      throw new DomainRuleViolation(`그룹 방 이름은 1~${ChatRoom.MAX_NAME_LENGTH}자여야 합니다.`);
    }
    if (nextDescription.length > ChatRoom.MAX_DESCRIPTION_LENGTH) {
      throw new DomainRuleViolation(
        `그룹 설명은 최대 ${ChatRoom.MAX_DESCRIPTION_LENGTH}자까지 입력할 수 있습니다.`,
      );
    }
    this.assign({
      name: nextName,
      description: nextDescription,
      updatedAt: params.now,
    });
  }

  recordMessage(seq: number, preview: string, now: Date): void {
    const compact = preview.replace(/\s+/g, " ").trim().slice(0, ChatRoom.MAX_PREVIEW_LENGTH);
    this.assign({
      lastSeq: Math.max(this.lastSeq, seq),
      lastMessagePreview: compact || this.lastMessagePreview,
      lastMessageAt: now,
      updatedAt: now,
    });
  }

  /** 최신 메시지가 삭제됐을 때 대화방 목록 미리보기에서 원문 잔류를 제거합니다. */
  replaceLatestPreview(preview: string, now: Date): void {
    const compact = preview.replace(/\s+/g, " ").trim().slice(0, ChatRoom.MAX_PREVIEW_LENGTH);
    this.assign({
      lastMessagePreview: compact,
      updatedAt: now,
    });
  }

  resetContext(dividerSeq: number, now: Date): void {
    this.assign({
      lastSeq: Math.max(this.lastSeq, dividerSeq),
      contextResetSeq: dividerSeq,
      rollingSummary: "",
      summarizedUntilSeq: dividerSeq,
      lastMessagePreview: "대화 문맥이 초기화되었습니다.",
      lastMessageAt: now,
      updatedAt: now,
    });
  }

  applySummary(summary: string, summarizedUntilSeq: number, now: Date): void {
    this.assign({
      rollingSummary: summary,
      summarizedUntilSeq,
      updatedAt: now,
    });
  }

  updateSettings(
    patch: {
      roomType?: ChatRoomType;
      defaultBotIds?: ReadonlyArray<string>;
      overrideModel?: string | null;
      overrideThinking?: AgentThinkingOverride | null;
      approvalPolicy?: AgentApprovalPolicy;
      retentionDays?: number;
    },
    now: Date,
  ): void {
    this.assign({
      roomType: patch.roomType ?? this.roomType,
      defaultBotIds:
        patch.defaultBotIds !== undefined
          ? Array.from(new Set(patch.defaultBotIds.filter(Boolean)))
          : this.defaultBotIds,
      overrideModel:
        patch.overrideModel !== undefined
          ? patch.overrideModel?.trim() || null
          : this.overrideModel,
      overrideThinking:
        patch.overrideThinking !== undefined ? patch.overrideThinking : this.overrideThinking,
      approvalPolicy: patch.approvalPolicy ?? this.approvalPolicy,
      retentionDays:
        patch.retentionDays !== undefined
          ? Math.max(0, Math.round(patch.retentionDays))
          : this.retentionDays,
      updatedAt: now,
    });
  }

  archive(now: Date): void {
    if (this.isDefaultChannel()) {
      throw new DomainRuleViolation("워크스페이스 기본 채널은 삭제하거나 보관할 수 없습니다.");
    }
    this.assign({
      archivedAt: now,
      updatedAt: now,
    });
  }

  unarchive(now: Date): void {
    this.assign({
      archivedAt: null,
      updatedAt: now,
    });
  }

  private static resolvePublicId(candidate?: string): string {
    const value = candidate ?? generatePublicId();
    if (!isPublicId(value)) {
      throw new DomainRuleViolation("공개 식별자(publicId)는 12자리 영숫자여야 합니다.");
    }
    return value;
  }

  private assign(patch: Partial<EntityData<ChatRoom>>): void {
    Object.assign(this, patch);
  }
}
