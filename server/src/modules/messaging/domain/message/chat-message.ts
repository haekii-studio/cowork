import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { AssistantToolCallRecord } from "../../../assistant";
import type { ChatMention, ChatMessageKind, ChatSenderType } from "../../messaging.facade";

export class ChatMessage {
  private static readonly MAX_BODY_LENGTH = 16_000;

  readonly id!: string;
  readonly roomId!: string;
  readonly seq!: number;
  readonly clientMsgId!: string | null;
  readonly senderType!: ChatSenderType;
  readonly senderUserId!: string | null;
  readonly senderBotId!: string | null;
  readonly messageKind!: ChatMessageKind;
  readonly bodyText!: string;
  readonly bodyDoc!: Record<string, unknown> | null;
  readonly replyToMessageId!: string | null;
  readonly mentionsJson!: ReadonlyArray<ChatMention>;
  readonly toolCallsJson!: ReadonlyArray<AssistantToolCallRecord>;
  readonly modelUsed!: string | null;
  readonly createdAt!: Date;
  readonly editedAt!: Date | null;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<ChatMessage>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    roomId: string;
    seq: number;
    clientMsgId?: string | null;
    senderType: ChatSenderType;
    senderUserId?: string | null;
    senderBotId?: string | null;
    messageKind?: ChatMessageKind;
    bodyText: string;
    bodyDoc?: Record<string, unknown> | null;
    replyToMessageId?: string | null;
    mentions?: ReadonlyArray<ChatMention>;
    toolCalls?: ReadonlyArray<AssistantToolCallRecord>;
    modelUsed?: string | null;
    allowEmptyBody?: boolean;
    now: Date;
  }): ChatMessage {
    const trimmed = params.bodyText.trim();
    if (!params.allowEmptyBody && trimmed.length === 0) {
      throw new DomainRuleViolation("메시지 내용이나 첨부 파일이 필요합니다.");
    }
    if (trimmed.length > ChatMessage.MAX_BODY_LENGTH) {
      throw new DomainRuleViolation(
        `메시지는 최대 ${ChatMessage.MAX_BODY_LENGTH}자까지 전송할 수 있습니다.`,
      );
    }

    return new ChatMessage({
      id: params.id,
      roomId: params.roomId,
      seq: params.seq,
      clientMsgId: params.clientMsgId?.trim() || null,
      senderType: params.senderType,
      senderUserId: params.senderUserId ?? null,
      senderBotId: params.senderBotId ?? null,
      messageKind: params.messageKind ?? "text",
      bodyText: trimmed,
      bodyDoc: params.bodyDoc ?? null,
      replyToMessageId: params.replyToMessageId ?? null,
      mentionsJson: params.mentions ? [...params.mentions] : [],
      toolCallsJson: params.toolCalls ? [...params.toolCalls] : [],
      modelUsed: params.modelUsed ?? null,
      createdAt: params.now,
      editedAt: null,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<ChatMessage>): ChatMessage {
    return new ChatMessage({
      ...row,
      clientMsgId: row.clientMsgId ?? null,
      senderUserId: row.senderUserId ?? null,
      senderBotId: row.senderBotId ?? null,
      bodyDoc: row.bodyDoc ?? null,
      replyToMessageId: row.replyToMessageId ?? null,
      mentionsJson: Array.isArray(row.mentionsJson) ? row.mentionsJson : [],
      toolCallsJson: Array.isArray(row.toolCallsJson) ? row.toolCallsJson : [],
      modelUsed: row.modelUsed ?? null,
      editedAt: row.editedAt ?? null,
      deletedAt: row.deletedAt ?? null,
    });
  }

  canBeDeletedBy(userId: string): boolean {
    return this.deletedAt === null && this.senderType === "user" && this.senderUserId === userId;
  }

  canBeEditedBy(userId: string): boolean {
    return (
      this.deletedAt === null &&
      this.senderType === "user" &&
      this.senderUserId === userId &&
      this.messageKind === "text"
    );
  }

  edit(params: {
    bodyText: string;
    bodyDoc?: Record<string, unknown> | null;
    mentions?: ReadonlyArray<ChatMention>;
    allowEmptyBody?: boolean;
    now: Date;
  }): void {
    if (this.deletedAt !== null) {
      throw new DomainRuleViolation("삭제된 메시지는 수정할 수 없습니다.");
    }
    if (this.messageKind !== "text") {
      throw new DomainRuleViolation("텍스트 메시지만 수정할 수 있습니다.");
    }
    const trimmed = params.bodyText.trim();
    if (!params.allowEmptyBody && trimmed.length === 0) {
      throw new DomainRuleViolation("메시지 내용이나 첨부 파일이 필요합니다.");
    }
    if (trimmed.length > ChatMessage.MAX_BODY_LENGTH) {
      throw new DomainRuleViolation(
        `메시지는 최대 ${ChatMessage.MAX_BODY_LENGTH}자까지 입력할 수 있습니다.`,
      );
    }

    this.assign({
      bodyText: trimmed,
      bodyDoc: params.bodyDoc ?? null,
      mentionsJson: params.mentions !== undefined ? [...params.mentions] : this.mentionsJson,
      editedAt: params.now,
    });
  }

  softDelete(now: Date): void {
    this.assign({
      bodyText: "",
      bodyDoc: null,
      deletedAt: now,
    });
  }

  previewText(attachmentCount = 0): string {
    if (this.bodyText.trim()) {
      return this.bodyText.replace(/\s+/g, " ").trim().slice(0, 140);
    }
    if (attachmentCount > 0) {
      return `첨부 파일 ${attachmentCount}개`;
    }
    return "";
  }

  private assign(patch: Partial<EntityData<ChatMessage>>): void {
    Object.assign(this, patch);
  }
}
