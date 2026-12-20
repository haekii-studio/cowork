import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../shared/domain/entity-data";

export class StorageBlob {
  private static readonly HEX_COLOR_REGEX = /^#[0-9a-f]{6}$/;

  readonly id!: string;
  readonly storageDriver!: StorageDriver;
  readonly storageKey!: string;
  readonly checksumSha256!: string;
  readonly fileName!: string;
  readonly mimeType!: string;
  readonly sizeBytes!: number;
  readonly width!: number | null;
  readonly height!: number | null;
  readonly dominantColor!: string | null;
  readonly metadataJson!: Record<string, unknown>;
  readonly createdAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<StorageBlob>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    storageDriver: StorageDriver;
    storageKey: string;
    checksumSha256: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    width?: number | null;
    height?: number | null;
    dominantColor?: string | null;
    metadataJson?: Record<string, unknown>;
    now: Date;
  }): StorageBlob {
    const cleanName = params.fileName.replace(/[\\/\0]+/g, "_").trim() || "file";
    if (params.sizeBytes <= 0) {
      throw new DomainRuleViolation("블롭 크기는 1바이트 이상이어야 합니다.");
    }
    const normalizedColor = StorageBlob.normalizeHexColor(params.dominantColor);
    return new StorageBlob({
      id: params.id,
      storageDriver: params.storageDriver,
      storageKey: params.storageKey.trim(),
      checksumSha256: params.checksumSha256.trim().toLowerCase(),
      fileName: cleanName.slice(0, 220),
      mimeType: params.mimeType.trim() || "application/octet-stream",
      sizeBytes: params.sizeBytes,
      width: params.width && params.width > 0 ? Math.round(params.width) : null,
      height: params.height && params.height > 0 ? Math.round(params.height) : null,
      dominantColor: normalizedColor,
      metadataJson: params.metadataJson ? structuredClone(params.metadataJson) : {},
      createdAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<StorageBlob>): StorageBlob {
    return new StorageBlob({
      ...row,
      width: row.width ?? null,
      height: row.height ?? null,
      dominantColor: StorageBlob.normalizeHexColor(row.dominantColor),
      metadataJson: row.metadataJson ?? {},
      deletedAt: row.deletedAt ?? null,
    });
  }

  updateImageMetadata(params: {
    width: number | null;
    height: number | null;
    dominantColor: string | null;
    metadataJson?: Record<string, unknown>;
  }): void {
    this.assign({
      width: params.width && params.width > 0 ? Math.round(params.width) : this.width,
      height: params.height && params.height > 0 ? Math.round(params.height) : this.height,
      dominantColor: StorageBlob.normalizeHexColor(params.dominantColor) ?? this.dominantColor,
      metadataJson: params.metadataJson
        ? { ...this.metadataJson, ...structuredClone(params.metadataJson) }
        : this.metadataJson,
    });
  }

  softDelete(now: Date): void {
    this.assign({ deletedAt: now });
  }

  private static normalizeHexColor(value: string | null | undefined): string | null {
    if (!value) return null;
    const normalized = value.trim().toLowerCase();
    return StorageBlob.HEX_COLOR_REGEX.test(normalized) ? normalized : null;
  }

  private assign(patch: Partial<EntityData<StorageBlob>>): void {
    Object.assign(this, patch);
  }
}

export type StorageDriver = "local_cas" | "s3" | "r2";
