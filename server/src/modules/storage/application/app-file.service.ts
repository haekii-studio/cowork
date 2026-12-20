import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../shared/domain/clock";
import { BusinessException } from "../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { OAuthAccessContext } from "../../identity";
import { AppFile } from "../domain/app-file";
import { APP_FILE_REPOSITORY_TOKEN, type AppFileRepository } from "../domain/app-file.repository";
import type { ImageVariantDigest } from "../domain/image-processor.port";
import { MediaBlobIngestor } from "./media-blob-ingestor";
import { StorageErrorCode } from "./storage.error-code";
import type { UploadAppFileRequest } from "./storage.requests";
import type { AppFileView } from "./storage.views";

@Injectable()
export class AppFileService {
  constructor(
    @Inject(APP_FILE_REPOSITORY_TOKEN) private readonly fileRepo: AppFileRepository,
    @Inject(MediaBlobIngestor) private readonly mediaIngestor: MediaBlobIngestor,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  async uploadFile(oauth: OAuthAccessContext, input: UploadAppFileRequest): Promise<AppFileView> {
    const buffer = Buffer.from(input.contentBase64, "base64");
    if (buffer.length === 0 || buffer.length > AppFile.MAX_SIZE_BYTES) {
      throw new BusinessException(StorageErrorCode.FILE_TOO_LARGE);
    }

    const fileId = crypto.randomUUID();
    // Active Storage 3계층(storage_blobs · variants · attachments)에 중복 제거 + 이미지 메타/썸네일 저장
    const ingested = await this.mediaIngestor.ingest({
      buffer,
      fileName: input.fileName,
      mimeType: input.mimeType,
      owner: {
        ownerType: "app_file",
        ownerId: fileId,
        name: "file",
        uploadedByUserId: oauth.userId,
      },
    });

    const file = AppFile.create({
      id: fileId,
      appSlug: oauth.appSlug,
      ownerUserId: oauth.userId,
      fileName: input.fileName,
      blobSha256: ingested.checksumSha256,
      blobId: ingested.blobId,
      mimeType: ingested.mimeType,
      sizeBytes: ingested.sizeBytes,
      width: ingested.width,
      height: ingested.height,
      dominantColor: ingested.dominantColor,
      hasThumbnail: ingested.variants.includes("thumb_400.webp"),
      now: this.clock.now(),
    });

    await this.tx.inWriteTx(() => this.fileRepo.save(file));
    return this.toView(file);
  }

  async listFiles(oauth: OAuthAccessContext, limit: number): Promise<AppFileView[]> {
    const list = await this.tx.inReadTx(() => this.fileRepo.listActiveByApp(oauth.appSlug, limit));
    return list.map((f) => this.toView(f));
  }

  async getFileMetadata(oauth: OAuthAccessContext, fileId: string): Promise<AppFileView> {
    const file = await this.findAuthorizedFile(oauth, fileId);
    return this.toView(file);
  }

  async downloadFile(
    oauth: OAuthAccessContext,
    fileId: string,
    variant?: ImageVariantDigest,
  ): Promise<{ file: AppFile; buffer: Buffer; mimeType: string; etag: string }> {
    const file = await this.findAuthorizedFile(oauth, fileId);
    const content = await this.mediaIngestor.readContent({
      blobId: file.blobId,
      fallbackStorageKey: file.blobSha256,
      fallbackMimeType: file.mimeType,
      variant: variant ?? null,
    });
    if (!content) {
      throw new BusinessException(StorageErrorCode.FILE_NOT_FOUND);
    }
    return { file, buffer: content.buffer, mimeType: content.mimeType, etag: content.etag };
  }

  async deleteFile(oauth: OAuthAccessContext, fileId: string): Promise<void> {
    const now = this.clock.now();
    await this.tx.inWriteTx(async () => {
      const file = await this.fileRepo.findActiveById(fileId);
      if (!file) {
        throw new BusinessException(StorageErrorCode.FILE_NOT_FOUND);
      }
      if (file.appSlug !== oauth.appSlug) {
        throw new BusinessException(StorageErrorCode.FILE_ACCESS_DENIED);
      }
      file.softDelete(now);
      await this.fileRepo.save(file);
    });
    await this.mediaIngestor.detachOwner("app_file", fileId);
  }

  private async findAuthorizedFile(oauth: OAuthAccessContext, fileId: string): Promise<AppFile> {
    const file = await this.tx.inReadTx(() => this.fileRepo.findActiveById(fileId));
    if (!file) {
      throw new BusinessException(StorageErrorCode.FILE_NOT_FOUND);
    }
    if (file.appSlug !== oauth.appSlug) {
      throw new BusinessException(StorageErrorCode.FILE_ACCESS_DENIED);
    }
    return file;
  }

  private toView(file: AppFile): AppFileView {
    const baseUrl = `/api/v1/foundation/files/${encodeURIComponent(file.id)}/raw`;
    return {
      id: file.id,
      appSlug: file.appSlug,
      ownerUserId: file.ownerUserId,
      fileName: file.fileName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      sha256: file.blobSha256,
      width: file.width,
      height: file.height,
      dominantColor: file.dominantColor,
      downloadUrl: baseUrl,
      thumbnailUrl: file.hasThumbnail ? `${baseUrl}?variant=thumb_400.webp` : null,
      createdAt: file.createdAt.toISOString(),
    };
  }
}
