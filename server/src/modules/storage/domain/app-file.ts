import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../shared/domain/entity-data";

export class AppFile {
  static readonly MAX_SIZE_BYTES = 10 * 1024 * 1024;

  readonly id!: string;
  readonly appSlug!: string;
  readonly ownerUserId!: string;
  readonly fileName!: string;
  readonly blobSha256!: string;
  readonly blobId!: string | null;
  readonly mimeType!: string;
  readonly sizeBytes!: number;
  readonly width!: number | null;
  readonly height!: number | null;
  readonly dominantColor!: string | null;
  readonly hasThumbnail!: boolean;
  readonly createdAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<AppFile>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    appSlug: string;
    ownerUserId: string;
    fileName: string;
    blobSha256: string;
    blobId?: string | null;
    mimeType: string;
    sizeBytes: number;
    width?: number | null;
    height?: number | null;
    dominantColor?: string | null;
    hasThumbnail?: boolean;
    now: Date;
  }): AppFile {
    const appSlug = params.appSlug.trim().toLowerCase();
    const fileName = params.fileName.trim().replace(/[\\/\0]+/g, "_");
    if (!appSlug) {
      throw new DomainRuleViolation("파일을 소유할 앱 슬러그가 필요합니다.");
    }
    if (!fileName || fileName.length > 200) {
      throw new DomainRuleViolation("파일 이름은 1~200자여야 합니다.");
    }
    if (params.sizeBytes <= 0 || params.sizeBytes > AppFile.MAX_SIZE_BYTES) {
      throw new DomainRuleViolation("파일 크기는 1바이트 이상 10MB 이하만 허용합니다.");
    }
    return new AppFile({
      id: params.id,
      appSlug,
      ownerUserId: params.ownerUserId,
      fileName,
      blobSha256: params.blobSha256,
      blobId: params.blobId ?? null,
      mimeType: params.mimeType.trim() || "application/octet-stream",
      sizeBytes: params.sizeBytes,
      width: params.width && params.width > 0 ? Math.round(params.width) : null,
      height: params.height && params.height > 0 ? Math.round(params.height) : null,
      dominantColor: params.dominantColor ?? null,
      hasThumbnail: Boolean(params.hasThumbnail),
      createdAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<AppFile>): AppFile {
    return new AppFile({
      ...row,
      blobId: row.blobId ?? null,
      width: row.width ?? null,
      height: row.height ?? null,
      dominantColor: row.dominantColor ?? null,
      hasThumbnail: Boolean(row.hasThumbnail),
      deletedAt: row.deletedAt ?? null,
    });
  }

  softDelete(now: Date): void {
    this.assign({ deletedAt: now });
  }

  private assign(patch: Partial<EntityData<AppFile>>): void {
    Object.assign(this, patch);
  }
}
