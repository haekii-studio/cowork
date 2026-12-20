import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../shared/domain/entity-data";

export class StorageAttachment {
  readonly id!: string;
  readonly blobId!: string;
  readonly ownerType!: string;
  readonly ownerId!: string;
  readonly name!: string;
  readonly position!: number;
  readonly uploadedByUserId!: string | null;
  readonly createdAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<StorageAttachment>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    blobId: string;
    ownerType: string;
    ownerId: string;
    name?: string;
    position?: number;
    uploadedByUserId?: string | null;
    now: Date;
  }): StorageAttachment {
    const ownerType = params.ownerType.trim().toLowerCase();
    const name = (params.name ?? "attachment").trim().toLowerCase();
    if (!ownerType || !params.ownerId.trim()) {
      throw new DomainRuleViolation("첨부 소유자 유형(ownerType)과 식별자(ownerId)가 필요합니다.");
    }
    return new StorageAttachment({
      id: params.id,
      blobId: params.blobId,
      ownerType,
      ownerId: params.ownerId.trim(),
      name: name || "attachment",
      position: Math.max(0, Math.round(params.position ?? 0)),
      uploadedByUserId: params.uploadedByUserId ?? null,
      createdAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<StorageAttachment>): StorageAttachment {
    return new StorageAttachment({
      ...row,
      uploadedByUserId: row.uploadedByUserId ?? null,
      deletedAt: row.deletedAt ?? null,
    });
  }

  softDelete(now: Date): void {
    this.assign({ deletedAt: now });
  }

  private assign(patch: Partial<EntityData<StorageAttachment>>): void {
    Object.assign(this, patch);
  }
}
