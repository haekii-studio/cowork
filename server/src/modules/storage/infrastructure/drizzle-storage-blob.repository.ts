import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, isNull } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import {
  storageAttachments,
  storageBlobs,
  storageBlobVariants,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { StorageAttachment } from "../domain/storage-attachment";
import { StorageBlob, type StorageDriver } from "../domain/storage-blob";
import type { StorageBlobRepository } from "../domain/storage-blob.repository";
import { StorageBlobVariant } from "../domain/storage-blob-variant";

@Injectable()
export class DrizzleStorageBlobRepository implements StorageBlobRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findActiveBlobById(id: string): Promise<StorageBlob | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(storageBlobs)
      .where(and(eq(storageBlobs.id, id), isNull(storageBlobs.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? StorageBlob.reconstitute(row) : null;
  }

  async findActiveBlobByChecksum(
    storageDriver: StorageDriver,
    checksumSha256: string,
  ): Promise<StorageBlob | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(storageBlobs)
      .where(
        and(
          eq(storageBlobs.storageDriver, storageDriver),
          eq(storageBlobs.checksumSha256, checksumSha256.trim().toLowerCase()),
          isNull(storageBlobs.deletedAt),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? StorageBlob.reconstitute(row) : null;
  }

  async saveBlob(blob: StorageBlob): Promise<void> {
    await this.tx
      .current()
      .insert(storageBlobs)
      .values({
        id: blob.id,
        storageDriver: blob.storageDriver,
        storageKey: blob.storageKey,
        checksumSha256: blob.checksumSha256,
        fileName: blob.fileName,
        mimeType: blob.mimeType,
        sizeBytes: blob.sizeBytes,
        width: blob.width,
        height: blob.height,
        dominantColor: blob.dominantColor,
        metadataJson: structuredClone(blob.metadataJson),
        createdAt: blob.createdAt,
        deletedAt: blob.deletedAt,
      })
      .onConflictDoUpdate({
        target: storageBlobs.id,
        set: {
          width: blob.width,
          height: blob.height,
          dominantColor: blob.dominantColor,
          metadataJson: structuredClone(blob.metadataJson),
          deletedAt: blob.deletedAt,
        },
      });
  }

  async listVariantsByBlobId(blobId: string): Promise<StorageBlobVariant[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(storageBlobVariants)
      .where(eq(storageBlobVariants.blobId, blobId))
      .orderBy(asc(storageBlobVariants.variationDigest));
    return rows.map((row) => StorageBlobVariant.reconstitute(row));
  }

  async findVariant(blobId: string, variationDigest: string): Promise<StorageBlobVariant | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(storageBlobVariants)
      .where(
        and(
          eq(storageBlobVariants.blobId, blobId),
          eq(storageBlobVariants.variationDigest, variationDigest),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? StorageBlobVariant.reconstitute(row) : null;
  }

  async saveVariant(variant: StorageBlobVariant): Promise<void> {
    await this.tx
      .current()
      .insert(storageBlobVariants)
      .values({
        id: variant.id,
        blobId: variant.blobId,
        variationDigest: variant.variationDigest,
        storageDriver: variant.storageDriver,
        storageKey: variant.storageKey,
        mimeType: variant.mimeType,
        sizeBytes: variant.sizeBytes,
        width: variant.width,
        height: variant.height,
        createdAt: variant.createdAt,
      })
      .onConflictDoNothing();
  }

  async saveAttachment(attachment: StorageAttachment): Promise<void> {
    await this.tx
      .current()
      .insert(storageAttachments)
      .values({
        id: attachment.id,
        blobId: attachment.blobId,
        ownerType: attachment.ownerType,
        ownerId: attachment.ownerId,
        name: attachment.name,
        position: attachment.position,
        uploadedByUserId: attachment.uploadedByUserId,
        createdAt: attachment.createdAt,
        deletedAt: attachment.deletedAt,
      })
      .onConflictDoUpdate({
        target: storageAttachments.id,
        set: {
          position: attachment.position,
          deletedAt: attachment.deletedAt,
        },
      });
  }

  async listActiveAttachmentsByOwner(
    ownerType: string,
    ownerId: string,
    name?: string,
  ): Promise<StorageAttachment[]> {
    const conditions = [
      eq(storageAttachments.ownerType, ownerType.trim().toLowerCase()),
      eq(storageAttachments.ownerId, ownerId),
      isNull(storageAttachments.deletedAt),
    ];
    if (name) {
      conditions.push(eq(storageAttachments.name, name.trim().toLowerCase()));
    }
    const rows = await this.tx
      .current()
      .select()
      .from(storageAttachments)
      .where(and(...conditions))
      .orderBy(asc(storageAttachments.position), asc(storageAttachments.createdAt));
    return rows.map((row) => StorageAttachment.reconstitute(row));
  }

  async hasActiveAttachmentForOwnerType(blobId: string, ownerType: string): Promise<boolean> {
    const rows = await this.tx
      .current()
      .select({ id: storageAttachments.id })
      .from(storageAttachments)
      .where(
        and(
          eq(storageAttachments.blobId, blobId),
          eq(storageAttachments.ownerType, ownerType.trim().toLowerCase()),
          isNull(storageAttachments.deletedAt),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  async softDeleteAttachmentsByOwner(
    ownerType: string,
    ownerId: string,
    now: Date,
  ): Promise<void> {
    await this.tx
      .current()
      .update(storageAttachments)
      .set({ deletedAt: now })
      .where(
        and(
          eq(storageAttachments.ownerType, ownerType.trim().toLowerCase()),
          eq(storageAttachments.ownerId, ownerId),
          isNull(storageAttachments.deletedAt),
        ),
      );
  }
}
