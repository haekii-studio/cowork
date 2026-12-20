import { Inject, Injectable } from "@nestjs/common";
import { STORAGE_FACADE_TOKEN, type StorageFacade } from "../../storage";
import type { ChatBlobStoragePort, StoredChatBlob } from "../domain/ports/blob-storage.port";
import type { ChatStorageDriver } from "../messaging.facade";

@Injectable()
export class LocalCasBlobStorage implements ChatBlobStoragePort {
  readonly driver: ChatStorageDriver = "local_cas";

  constructor(@Inject(STORAGE_FACADE_TOKEN) private readonly storage: StorageFacade) {}

  async put(buffer: Buffer): Promise<StoredChatBlob> {
    const stored = await this.storage.putBlob(buffer);
    return {
      storageDriver: "local_cas",
      storageKey: stored.sha256,
      sizeBytes: stored.sizeBytes,
    };
  }

  async get(storageDriver: ChatStorageDriver, storageKey: string): Promise<Buffer | null> {
    if (storageDriver !== "local_cas") {
      return null;
    }
    return this.storage.getBlob(storageKey);
  }
}
