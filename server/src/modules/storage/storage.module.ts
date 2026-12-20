import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity";
import { AppFileService } from "./application/app-file.service";
import { FoundationFilesController } from "./application/foundation-files.controller";
import { StorageFacadeImpl } from "./application/storage.facade.impl";
import { APP_FILE_REPOSITORY_TOKEN } from "./domain/app-file.repository";
import { BLOB_STORAGE_TOKEN } from "./domain/blob-storage.port";
import { DrizzleAppFileRepository } from "./infrastructure/drizzle-app-file.repository";
import { LocalCasBlobStorage } from "./infrastructure/local-cas-blob.storage";
import { STORAGE_FACADE_TOKEN } from "./storage.facade";

@Module({
  imports: [IdentityModule],
  controllers: [FoundationFilesController],
  providers: [
    { provide: BLOB_STORAGE_TOKEN, useClass: LocalCasBlobStorage },
    { provide: APP_FILE_REPOSITORY_TOKEN, useClass: DrizzleAppFileRepository },
    AppFileService,
    { provide: STORAGE_FACADE_TOKEN, useClass: StorageFacadeImpl },
  ],
  exports: [STORAGE_FACADE_TOKEN],
})
export class StorageModule {}
