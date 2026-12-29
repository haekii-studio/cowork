import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { BLOB_STORAGE_TOKEN, type BlobStoragePort } from "../domain/blob-storage.port";
import {
  IMAGE_PROCESSOR_TOKEN,
  type ImageProcessorPort,
  type ImageVariantDigest,
} from "../domain/image-processor.port";
import { StorageAttachment } from "../domain/storage-attachment";
import { StorageBlob, type StorageDriver } from "../domain/storage-blob";
import {
  STORAGE_BLOB_REPOSITORY_TOKEN,
  type StorageBlobRepository,
} from "../domain/storage-blob.repository";
import { StorageBlobVariant } from "../domain/storage-blob-variant";
import type {
  AttachBlobInput,
  IngestedMediaBlob,
  IngestMediaInput,
  ReadMediaContentParams,
  ReadMediaContentResult,
} from "../storage.facade";

@Injectable()
export class MediaBlobIngestor {
  constructor(
    @Inject(BLOB_STORAGE_TOKEN) private readonly blobStorage: BlobStoragePort,
    @Inject(IMAGE_PROCESSOR_TOKEN) private readonly imageProcessor: ImageProcessorPort,
    @Inject(STORAGE_BLOB_REPOSITORY_TOKEN) private readonly blobRepo: StorageBlobRepository,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  async ingest(input: IngestMediaInput): Promise<IngestedMediaBlob> {
    // 1. 원본 바이너리 CAS 기록은 DB 트랜잭션 밖에서 수행합니다.
    const storedOriginal = await this.blobStorage.putBlob(input.buffer);
    const activeDriver: StorageDriver = storedOriginal.storageDriver ?? "local_cas";

    // 2. 동일 해시 블롭이 이미 존재하고 분석까지 마쳤다면 이미지 재인코딩을 생략합니다.
    const existing = await this.tx.inReadTx(async () => {
      const blob = await this.blobRepo.findActiveBlobByChecksum(
        activeDriver,
        storedOriginal.sha256,
      );
      if (!blob) return null;
      const variants = await this.blobRepo.listVariantsByBlobId(blob.id);
      return { blob, variants };
    });

    const isRasterImage = input.mimeType.toLowerCase().startsWith("image/");
    const needsProcessing =
      !existing ||
      (isRasterImage && existing.blob.dominantColor === null && existing.variants.length === 0);

    // 3. 신규 또는 미분석 래스터 이미지는 트랜잭션 밖에서 sharp로 지배적 색상과 WebP 변형을 생성합니다.
    const processed = needsProcessing
      ? await this.imageProcessor.process(input.buffer, input.mimeType)
      : null;

    const storedVariants: Array<{
      variationDigest: ImageVariantDigest;
      storageDriver: StorageDriver;
      storageKey: string;
      mimeType: "image/webp";
      sizeBytes: number;
      width: number;
      height: number;
    }> = [];

    if (processed) {
      for (const variant of processed.variants) {
        const storedVar = await this.blobStorage.putBlob(variant.buffer);
        storedVariants.push({
          variationDigest: variant.variationDigest,
          storageDriver: storedVar.storageDriver ?? activeDriver,
          storageKey: storedVar.sha256,
          mimeType: variant.mimeType,
          sizeBytes: storedVar.sizeBytes,
          width: variant.width,
          height: variant.height,
        });
      }
    }

    const now = this.clock.now();

    // 4. DB 트랜잭션 안에서 storage_blobs · storage_blob_variants · storage_attachments를 원자적으로 반영합니다.
    const persisted = await this.tx.inWriteTx(async () => {
      let blob = await this.blobRepo.findActiveBlobByChecksum(activeDriver, storedOriginal.sha256);

      if (!blob) {
        blob = StorageBlob.create({
          id: crypto.randomUUID(),
          storageDriver: activeDriver,
          storageKey: storedOriginal.sha256,
          checksumSha256: storedOriginal.sha256,
          fileName: input.fileName,
          mimeType: input.mimeType,
          sizeBytes: storedOriginal.sizeBytes,
          width: processed?.width ?? input.fallbackWidth ?? null,
          height: processed?.height ?? input.fallbackHeight ?? null,
          dominantColor: processed?.dominantColor ?? null,
          metadataJson: processed?.metadata ?? {},
          now,
        });
        await this.blobRepo.saveBlob(blob);
      } else if (processed) {
        blob.updateImageMetadata({
          width: processed.width,
          height: processed.height,
          dominantColor: processed.dominantColor,
          metadataJson: processed.metadata,
        });
        await this.blobRepo.saveBlob(blob);
      }

      for (const variant of storedVariants) {
        const entity = StorageBlobVariant.create({
          id: crypto.randomUUID(),
          blobId: blob.id,
          variationDigest: variant.variationDigest,
          storageDriver: variant.storageDriver,
          storageKey: variant.storageKey,
          mimeType: variant.mimeType,
          sizeBytes: variant.sizeBytes,
          width: variant.width,
          height: variant.height,
          now,
        });
        await this.blobRepo.saveVariant(entity);
      }

      if (input.owner) {
        const attachment = StorageAttachment.create({
          id: crypto.randomUUID(),
          blobId: blob.id,
          ownerType: input.owner.ownerType,
          ownerId: input.owner.ownerId,
          name: input.owner.name,
          position: input.owner.position,
          uploadedByUserId: input.owner.uploadedByUserId ?? null,
          now,
        });
        await this.blobRepo.saveAttachment(attachment);
      }

      const finalVariants = await this.blobRepo.listVariantsByBlobId(blob.id);
      return { blob, variants: finalVariants };
    });

    return {
      blobId: persisted.blob.id,
      storageDriver: persisted.blob.storageDriver,
      storageKey: persisted.blob.storageKey,
      checksumSha256: persisted.blob.checksumSha256,
      mimeType: persisted.blob.mimeType,
      sizeBytes: persisted.blob.sizeBytes,
      width: persisted.blob.width,
      height: persisted.blob.height,
      dominantColor: persisted.blob.dominantColor,
      variants: persisted.variants.map((v) => v.variationDigest as ImageVariantDigest),
    };
  }

  async attach(input: AttachBlobInput): Promise<void> {
    const now = this.clock.now();
    await this.tx.inWriteTx(async () => {
      const attachment = StorageAttachment.create({
        id: crypto.randomUUID(),
        blobId: input.blobId,
        ownerType: input.ownerType,
        ownerId: input.ownerId,
        name: input.name,
        position: input.position,
        uploadedByUserId: input.uploadedByUserId ?? null,
        now,
      });
      await this.blobRepo.saveAttachment(attachment);
    });
  }

  async detachOwner(ownerType: string, ownerId: string): Promise<void> {
    const now = this.clock.now();
    await this.tx.inWriteTx(() =>
      this.blobRepo.softDeleteAttachmentsByOwner(ownerType, ownerId, now),
    );
  }

  async readContent(params: ReadMediaContentParams): Promise<ReadMediaContentResult | null> {
    // 1. 요청된 파생 변형(thumb_400.webp / display_1280.webp)이 있으면 우선 조회합니다.
    if (params.blobId && params.variant) {
      const variantRow = await this.tx.inReadTx(() =>
        this.blobRepo.findVariant(params.blobId!, params.variant!),
      );
      if (variantRow) {
        const variantBuffer = await this.blobStorage.getBlob(variantRow.storageKey);
        if (variantBuffer) {
          return {
            buffer: variantBuffer,
            mimeType: variantRow.mimeType,
            etag: `"${variantRow.storageKey}"`,
            isVariant: true,
          };
        }
      }
    }

    // 2. 변형이 없거나 원본 요청이면 storage_blobs 또는 레거시 storageKey에서 원본을 읽습니다.
    let targetKey = params.fallbackStorageKey ?? null;
    let targetMime = params.fallbackMimeType ?? "application/octet-stream";

    if (params.blobId) {
      const blobRow = await this.tx.inReadTx(() => this.blobRepo.findActiveBlobById(params.blobId!));
      if (blobRow) {
        targetKey = blobRow.storageKey;
        targetMime = blobRow.mimeType;
      }
    }

    if (!targetKey) return null;
    const buffer = await this.blobStorage.getBlob(targetKey);
    if (!buffer) return null;

    return {
      buffer,
      mimeType: targetMime,
      etag: `"${targetKey}"`,
      isVariant: false,
    };
  }
}
