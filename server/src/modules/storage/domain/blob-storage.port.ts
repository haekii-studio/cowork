import type { StoredBlob } from "../storage.facade";

export interface BlobStoragePort {
  putBlob(buffer: Buffer): Promise<StoredBlob>;
  getBlob(sha256: string): Promise<Buffer | null>;
  hasBlob(sha256: string): Promise<boolean>;
  invalidateCache?(): void;
}

export const BLOB_STORAGE_TOKEN = Symbol("BLOB_STORAGE");
