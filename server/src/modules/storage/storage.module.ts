import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity";
import { AppFileService } from "./application/app-file.service";
import { AvatarMediaController } from "./application/avatar-media.controller";
import { AvatarMediaService } from "./application/avatar-media.service";
import { FoundationFilesController } from "./application/foundation-files.controller";
import { MediaBlobIngestor } from "./application/media-blob-ingestor";
import { StorageSettingsController } from "./application/settings/storage-settings.controller";
import { StorageSettingsService } from "./application/settings/storage-settings.service";
import { StorageFacadeImpl } from "./application/storage.facade.impl";
import { APP_FILE_REPOSITORY_TOKEN } from "./domain/app-file.repository";
import { BLOB_STORAGE_TOKEN } from "./domain/blob-storage.port";
import { IMAGE_PROCESSOR_TOKEN } from "./domain/image-processor.port";
import { STORAGE_BLOB_REPOSITORY_TOKEN } from "./domain/storage-blob.repository";
import { STORAGE_SETTINGS_REPOSITORY_TOKEN } from "./domain/storage-settings.repository";
import { DrizzleAppFileRepository } from "./infrastructure/drizzle-app-file.repository";
import { DrizzleStorageBlobRepository } from "./infrastructure/drizzle-storage-blob.repository";
import { DrizzleStorageSettingsRepository } from "./infrastructure/drizzle-storage-settings.repository";
import { LocalCasBlobStorage } from "./infrastructure/local-cas-blob.storage";
import { RoutingBlobStorage } from "./infrastructure/routing-blob.storage";
import { S3SigV4Client } from "./infrastructure/s3-sigv4-client";
import { SharpImageProcessor } from "./infrastructure/sharp-image.processor";
import { STORAGE_FACADE_TOKEN } from "./storage.facade";

@Module({
  imports: [IdentityModule],
  controllers: [FoundationFilesController, StorageSettingsController, AvatarMediaController],
  providers: [
    LocalCasBlobStorage,
    S3SigV4Client,
    RoutingBlobStorage,
    { provide: BLOB_STORAGE_TOKEN, useExisting: RoutingBlobStorage },
    { provide: IMAGE_PROCESSOR_TOKEN, useClass: SharpImageProcessor },
    { provide: STORAGE_BLOB_REPOSITORY_TOKEN, useClass: DrizzleStorageBlobRepository },
    { provide: STORAGE_SETTINGS_REPOSITORY_TOKEN, useClass: DrizzleStorageSettingsRepository },
    { provide: APP_FILE_REPOSITORY_TOKEN, useClass: DrizzleAppFileRepository },
    MediaBlobIngestor,
    AvatarMediaService,
    AppFileService,
    StorageSettingsService,
    { provide: STORAGE_FACADE_TOKEN, useClass: StorageFacadeImpl },
  ],
  exports: [STORAGE_FACADE_TOKEN],
})
export class StorageModule {}
