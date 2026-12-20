import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity";
import { AppFileService } from "./application/app-file.service";
import { FoundationFilesController } from "./application/foundation-files.controller";
import { MediaBlobIngestor } from "./application/media-blob-ingestor";
import { StorageFacadeImpl } from "./application/storage.facade.impl";
import { APP_FILE_REPOSITORY_TOKEN } from "./domain/app-file.repository";
import { BLOB_STORAGE_TOKEN } from "./domain/blob-storage.port";
import { IMAGE_PROCESSOR_TOKEN } from "./domain/image-processor.port";
import { STORAGE_BLOB_REPOSITORY_TOKEN } from "./domain/storage-blob.repository";
import { DrizzleAppFileRepository } from "./infrastructure/drizzle-app-file.repository";
import { DrizzleStorageBlobRepository } from "./infrastructure/drizzle-storage-blob.repository";
import { LocalCasBlobStorage } from "./infrastructure/local-cas-blob.storage";
import { SharpImageProcessor } from "./infrastructure/sharp-image.processor";
import { STORAGE_FACADE_TOKEN } from "./storage.facade";

@Module({
  imports: [IdentityModule],
  controllers: [FoundationFilesController],
  providers: [
    { provide: BLOB_STORAGE_TOKEN, useClass: LocalCasBlobStorage },
    { provide: IMAGE_PROCESSOR_TOKEN, useClass: SharpImageProcessor },
    { provide: STORAGE_BLOB_REPOSITORY_TOKEN, useClass: DrizzleStorageBlobRepository },
    { provide: APP_FILE_REPOSITORY_TOKEN, useClass: DrizzleAppFileRepository },
    MediaBlobIngestor,
    AppFileService,
    { provide: STORAGE_FACADE_TOKEN, useClass: StorageFacadeImpl },
  ],
  exports: [STORAGE_FACADE_TOKEN],
})
export class StorageModule {}
