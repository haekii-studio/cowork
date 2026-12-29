import type { ImageVariantDigest } from "./domain/image-processor.port";
import type { StorageDriver } from "./domain/storage-blob";

export interface StoredBlob {
  sha256: string;
  sizeBytes: number;
  storageDriver?: StorageDriver;
}

export interface MediaOwnerRef {
  ownerType: string;
  ownerId: string;
  name?: string;
  position?: number;
  uploadedByUserId?: string | null;
}

export interface IngestMediaInput {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  fallbackWidth?: number | null;
  fallbackHeight?: number | null;
  owner?: MediaOwnerRef;
}

export interface IngestedMediaBlob {
  blobId: string;
  storageDriver: StorageDriver;
  storageKey: string;
  checksumSha256: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  dominantColor: string | null;
  variants: ImageVariantDigest[];
}

export interface AttachBlobInput extends MediaOwnerRef {
  blobId: string;
}

export interface ReadMediaContentParams {
  blobId?: string | null;
  fallbackStorageKey?: string | null;
  fallbackMimeType?: string | null;
  variant?: ImageVariantDigest | null;
}

export interface ReadMediaContentResult {
  buffer: Buffer;
  mimeType: string;
  etag: string;
  isVariant: boolean;
}

export interface StorageFacade {
  putBlob(buffer: Buffer): Promise<StoredBlob>;
  getBlob(sha256: string): Promise<Buffer | null>;
  hasBlob(sha256: string): Promise<boolean>;
  ingestMedia(input: IngestMediaInput): Promise<IngestedMediaBlob>;
  attachBlob(input: AttachBlobInput): Promise<void>;
  detachOwnerAttachments(ownerType: string, ownerId: string): Promise<void>;
  readMediaContent(params: ReadMediaContentParams): Promise<ReadMediaContentResult | null>;
}

export const STORAGE_FACADE_TOKEN = Symbol("STORAGE_FACADE");
export type { ImageVariantDigest, StorageDriver };
