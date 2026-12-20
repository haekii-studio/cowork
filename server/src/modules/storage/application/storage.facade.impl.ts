import { Inject, Injectable } from "@nestjs/common";
import { BLOB_STORAGE_TOKEN, type BlobStoragePort } from "../domain/blob-storage.port";
import type {
  AttachBlobInput,
  IngestedMediaBlob,
  IngestMediaInput,
  ReadMediaContentParams,
  ReadMediaContentResult,
  StorageFacade,
  StoredBlob,
} from "../storage.facade";
import { MediaBlobIngestor } from "./media-blob-ingestor";

@Injectable()
export class StorageFacadeImpl implements StorageFacade {
  constructor(
    @Inject(BLOB_STORAGE_TOKEN) private readonly blobStorage: BlobStoragePort,
    @Inject(MediaBlobIngestor) private readonly mediaIngestor: MediaBlobIngestor,
  ) {}

  putBlob(buffer: Buffer): Promise<StoredBlob> {
    return this.blobStorage.putBlob(buffer);
  }

  getBlob(sha256: string): Promise<Buffer | null> {
    return this.blobStorage.getBlob(sha256);
  }

  hasBlob(sha256: string): Promise<boolean> {
    return this.blobStorage.hasBlob(sha256);
  }

  ingestMedia(input: IngestMediaInput): Promise<IngestedMediaBlob> {
    return this.mediaIngestor.ingest(input);
  }

  attachBlob(input: AttachBlobInput): Promise<void> {
    return this.mediaIngestor.attach(input);
  }

  detachOwnerAttachments(ownerType: string, ownerId: string): Promise<void> {
    return this.mediaIngestor.detachOwner(ownerType, ownerId);
  }

  readMediaContent(params: ReadMediaContentParams): Promise<ReadMediaContentResult | null> {
    return this.mediaIngestor.readContent(params);
  }
}
