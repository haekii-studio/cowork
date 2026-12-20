import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../shared/domain/clock";
import { BusinessException } from "../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { OAuthAccessContext } from "../../identity";
import { AppFile } from "../domain/app-file";
import { APP_FILE_REPOSITORY_TOKEN, type AppFileRepository } from "../domain/app-file.repository";
import { BLOB_STORAGE_TOKEN, type BlobStoragePort } from "../domain/blob-storage.port";
import { StorageErrorCode } from "./storage.error-code";
import type { UploadAppFileRequest } from "./storage.requests";
import type { AppFileView } from "./storage.views";

@Injectable()
export class AppFileService {
  constructor(
    @Inject(APP_FILE_REPOSITORY_TOKEN) private readonly fileRepo: AppFileRepository,
    @Inject(BLOB_STORAGE_TOKEN) private readonly blobStorage: BlobStoragePort,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  async uploadFile(oauth: OAuthAccessContext, input: UploadAppFileRequest): Promise<AppFileView> {
    const buffer = Buffer.from(input.contentBase64, "base64");
    if (buffer.length === 0 || buffer.length > AppFile.MAX_SIZE_BYTES) {
      throw new BusinessException(StorageErrorCode.FILE_TOO_LARGE);
    }

    // CAS 파일 디스크 기록은 DB 트랜잭션 바깥에서 수행합니다.
    const stored = await this.blobStorage.putBlob(buffer);
    const file = AppFile.create({
      id: crypto.randomUUID(),
      appSlug: oauth.appSlug,
      ownerUserId: oauth.userId,
      fileName: input.fileName,
      blobSha256: stored.sha256,
      mimeType: input.mimeType,
      sizeBytes: stored.sizeBytes,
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
  ): Promise<{ file: AppFile; buffer: Buffer }> {
    const file = await this.findAuthorizedFile(oauth, fileId);
    // CAS 디스크 읽기는 트랜잭션 바깥에서 수행합니다.
    const buffer = await this.blobStorage.getBlob(file.blobSha256);
    if (!buffer) {
      throw new BusinessException(StorageErrorCode.FILE_NOT_FOUND);
    }
    return { file, buffer };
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
    return {
      id: file.id,
      appSlug: file.appSlug,
      ownerUserId: file.ownerUserId,
      fileName: file.fileName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      sha256: file.blobSha256,
      downloadUrl: `/api/v1/foundation/files/${encodeURIComponent(file.id)}/raw`,
      createdAt: file.createdAt.toISOString(),
    };
  }
}
