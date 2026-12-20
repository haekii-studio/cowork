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
  readonly blobId!: string | null;
  readonly width!: number | null;
  readonly height!: number | null;
  readonly dominantColor!: string | null;
  readonly hasThumbnail!: boolean;
  readonly hasDisplayVariant!: boolean;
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
    blobId?: string | null;
    width?: number | null;
    height?: number | null;
    dominantColor?: string | null;
    hasThumbnail?: boolean;
    hasDisplayVariant?: boolean;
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
      blobId: params.blobId ?? null,
      width: params.width && params.width > 0 ? Math.round(params.width) : null,
      height: params.height && params.height > 0 ? Math.round(params.height) : null,
      dominantColor: params.dominantColor ?? null,
      hasThumbnail: Boolean(params.hasThumbnail),
      hasDisplayVariant: Boolean(params.hasDisplayVariant),
      createdAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<ChatAttachment>): ChatAttachment {
    return new ChatAttachment({
      ...row,
      messageId: row.messageId ?? null,
      uploadedByUserId: row.uploadedByUserId ?? null,
      blobId: row.blobId ?? null,
      width: row.width ?? null,
      height: row.height ?? null,
      dominantColor: row.dominantColor ?? null,
      hasThumbnail: Boolean(row.hasThumbnail),
      hasDisplayVariant: Boolean(row.hasDisplayVariant),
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
