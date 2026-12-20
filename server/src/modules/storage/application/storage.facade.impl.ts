import { Inject, Injectable } from "@nestjs/common";
import { BLOB_STORAGE_TOKEN, type BlobStoragePort } from "../domain/blob-storage.port";
import type { StorageFacade, StoredBlob } from "../storage.facade";

@Injectable()
export class StorageFacadeImpl implements StorageFacade {
  constructor(@Inject(BLOB_STORAGE_TOKEN) private readonly blobStorage: BlobStoragePort) {}

  putBlob(buffer: Buffer): Promise<StoredBlob> {
    return this.blobStorage.putBlob(buffer);
  }

  getBlob(sha256: string): Promise<Buffer | null> {
    return this.blobStorage.getBlob(sha256);
  }

  hasBlob(sha256: string): Promise<boolean> {
    return this.blobStorage.hasBlob(sha256);
  }
}
