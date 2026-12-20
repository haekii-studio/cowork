import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { ChatStorageDriver } from "../../messaging.facade";

export class ChatAttachment {
  static readonly MAX_SIZE_BYTES = 15 * 1024 * 1024;
  private static readonly MAX_FILENAME_LENGTH = 220;

  readonly id!: string;
  readonly roomId!: string;
  readonly messageId!: string | null;
  readonly uploadedByUserId!: string | null;
  readonly fileName!: string;
  readonly mimeType!: string;
  readonly sizeBytes!: number;
  readonly storageDriver!: ChatStorageDriver;
  readonly storageKey!: string;
  readonly width!: number | null;
  readonly height!: number | null;
  readonly createdAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<ChatAttachment>) {
    Object.assign(this, data);
  }

  static createStaged(params: {
    id: string;
    roomId: string;
    uploadedByUserId: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    storageDriver: ChatStorageDriver;
    storageKey: string;
    width?: number | null;
    height?: number | null;
    now: Date;
  }): ChatAttachment {
    const cleanName = params.fileName.replace(/[/\\]/g, "_").trim();
    if (!cleanName || cleanName.length > ChatAttachment.MAX_FILENAME_LENGTH) {
      throw new DomainRuleViolation(
        `파일 이름은 1~${ChatAttachment.MAX_FILENAME_LENGTH}자여야 합니다.`,
      );
    }
    if (params.sizeBytes <= 0 || params.sizeBytes > ChatAttachment.MAX_SIZE_BYTES) {
      throw new DomainRuleViolation("첨부 파일 크기는 1바이트~15MB 사이여야 합니다.");
    }

    return new ChatAttachment({
      id: params.id,
      roomId: params.roomId,
      messageId: null,
      uploadedByUserId: params.uploadedByUserId,
      fileName: cleanName,
      mimeType: params.mimeType.trim() || "application/octet-stream",
      sizeBytes: params.sizeBytes,
      storageDriver: params.storageDriver,
      storageKey: params.storageKey,
      width: params.width && params.width > 0 ? Math.round(params.width) : null,
      height: params.height && params.height > 0 ? Math.round(params.height) : null,
      createdAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<ChatAttachment>): ChatAttachment {
    return new ChatAttachment({
      ...row,
      messageId: row.messageId ?? null,
      uploadedByUserId: row.uploadedByUserId ?? null,
      width: row.width ?? null,
      height: row.height ?? null,
      deletedAt: row.deletedAt ?? null,
    });
  }

  attachToMessage(messageId: string): void {
    this.assign({ messageId });
  }

  softDelete(now: Date): void {
    this.assign({ deletedAt: now });
  }

  private assign(patch: Partial<EntityData<ChatAttachment>>): void {
    Object.assign(this, patch);
  }
}
