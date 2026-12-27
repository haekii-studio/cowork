import type { StorageAttachment } from "./storage-attachment";
import type { StorageBlob, StorageDriver } from "./storage-blob";
import type { StorageBlobVariant } from "./storage-blob-variant";

export interface StorageBlobRepository {
  findActiveBlobById(id: string): Promise<StorageBlob | null>;
  findActiveBlobByChecksum(
    storageDriver: StorageDriver,
    checksumSha256: string,
  ): Promise<StorageBlob | null>;
  saveBlob(blob: StorageBlob): Promise<void>;
  listVariantsByBlobId(blobId: string): Promise<StorageBlobVariant[]>;
  findVariant(blobId: string, variationDigest: string): Promise<StorageBlobVariant | null>;
  saveVariant(variant: StorageBlobVariant): Promise<void>;
  saveAttachment(attachment: StorageAttachment): Promise<void>;
  listActiveAttachmentsByOwner(
    ownerType: string,
    ownerId: string,
    name?: string,
  ): Promise<StorageAttachment[]>;
  hasActiveAttachmentForOwnerType(blobId: string, ownerType: string): Promise<boolean>;
  softDeleteAttachmentsByOwner(ownerType: string, ownerId: string, now: Date): Promise<void>;
}

export const STORAGE_BLOB_REPOSITORY_TOKEN = Symbol("STORAGE_BLOB_REPOSITORY");
