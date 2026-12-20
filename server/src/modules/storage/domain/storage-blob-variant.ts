import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../shared/domain/entity-data";
import type { StorageDriver } from "./storage-blob";

export class StorageBlobVariant {
  readonly id!: string;
  readonly blobId!: string;
  readonly variationDigest!: string;
  readonly storageDriver!: StorageDriver;
  readonly storageKey!: string;
  readonly mimeType!: string;
  readonly sizeBytes!: number;
  readonly width!: number;
  readonly height!: number;
  readonly createdAt!: Date;

  private constructor(data: EntityData<StorageBlobVariant>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    blobId: string;
    variationDigest: string;
    storageDriver: StorageDriver;
    storageKey: string;
    mimeType: string;
    sizeBytes: number;
    width: number;
    height: number;
    now: Date;
  }): StorageBlobVariant {
    const digest = params.variationDigest.trim();
    if (!digest) {
      throw new DomainRuleViolation("파생 변형 식별자(variationDigest)가 필요합니다.");
    }
    if (params.sizeBytes <= 0 || params.width <= 0 || params.height <= 0) {
      throw new DomainRuleViolation("파생 이미지의 크기와 해상도는 양수여야 합니다.");
    }
    return new StorageBlobVariant({
      id: params.id,
      blobId: params.blobId,
      variationDigest: digest,
      storageDriver: params.storageDriver,
      storageKey: params.storageKey.trim(),
      mimeType: params.mimeType.trim(),
      sizeBytes: params.sizeBytes,
      width: Math.round(params.width),
      height: Math.round(params.height),
      createdAt: params.now,
    });
  }

  static reconstitute(row: EntityData<StorageBlobVariant>): StorageBlobVariant {
    return new StorageBlobVariant(row);
  }
}
