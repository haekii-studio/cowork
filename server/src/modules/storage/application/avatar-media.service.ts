import { Inject, Injectable } from "@nestjs/common";
import { BusinessException } from "../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../shared/error/error-code";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { AuthPrincipal } from "../../identity";
import type { ImageVariantDigest } from "../domain/image-processor.port";
import {
  STORAGE_BLOB_REPOSITORY_TOKEN,
  type StorageBlobRepository,
} from "../domain/storage-blob.repository";
import type { ReadMediaContentResult } from "../storage.facade";
import type { UploadAvatarMediaRequest } from "./avatar-media.requests";
import type { UploadedAvatarMediaView } from "./avatar-media.views";
import { MediaBlobIngestor } from "./media-blob-ingestor";

@Injectable()
export class AvatarMediaService {
  private static readonly UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  private static readonly MAX_AVATAR_BYTES = 3 * 1024 * 1024;
  private static readonly AVATAR_OWNER_TYPE = "avatar";

  constructor(
    @Inject(MediaBlobIngestor) private readonly ingestor: MediaBlobIngestor,
    @Inject(STORAGE_BLOB_REPOSITORY_TOKEN) private readonly blobRepo: StorageBlobRepository,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
  ) {}

  async uploadAvatar(
    principal: AuthPrincipal,
    body: UploadAvatarMediaRequest,
  ): Promise<UploadedAvatarMediaView> {
    const cleanBase64 = body.contentBase64.replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
    const buffer = Buffer.from(cleanBase64, "base64");
    if (buffer.byteLength === 0) {
      throw new BusinessException(CommonErrorCode.INVALID_REQUEST, "빈 이미지 파일은 올릴 수 없습니다.");
    }
    if (buffer.byteLength > AvatarMediaService.MAX_AVATAR_BYTES) {
      throw new BusinessException(
        CommonErrorCode.INVALID_REQUEST,
        "아바타 이미지는 최대 3MB까지 올릴 수 있습니다.",
      );
    }

    const ingested = await this.ingestor.ingest({
      buffer,
      fileName: body.fileName,
      mimeType: body.mimeType,
      owner: {
        ownerType: AvatarMediaService.AVATAR_OWNER_TYPE,
        ownerId: principal.userId,
        name: "avatar",
        position: 0,
        uploadedByUserId: principal.userId,
      },
    });

    const baseUrl = `/api/v1/media/avatars/${ingested.blobId}`;
    const hasThumb = ingested.variants.includes("thumb_400.webp");
    const hasDisplay = ingested.variants.includes("display_1280.webp");

    return {
      blobId: ingested.blobId,
      url: baseUrl,
      thumbnailUrl: hasThumb ? `${baseUrl}?variant=thumb_400.webp` : baseUrl,
      displayUrl: hasDisplay ? `${baseUrl}?variant=display_1280.webp` : baseUrl,
      dominantColor: ingested.dominantColor,
      width: ingested.width,
      height: ingested.height,
      mimeType: ingested.mimeType,
      sizeBytes: ingested.sizeBytes,
    };
  }

  async readAvatar(
    blobId: string,
    variant?: ImageVariantDigest,
  ): Promise<ReadMediaContentResult> {
    if (!AvatarMediaService.UUID_PATTERN.test(blobId)) {
      throw new BusinessException(CommonErrorCode.NOT_FOUND, "아바타 이미지를 찾을 수 없습니다.");
    }

    // 채팅·인앱 등 다른 도메인의 비공개 블롭이 아바타 URL로 노출되지 않도록 owner_type='avatar'를 검증합니다.
    const isAvatarBlob = await this.tx.inReadTx(() =>
      this.blobRepo.hasActiveAttachmentForOwnerType(blobId, AvatarMediaService.AVATAR_OWNER_TYPE),
    );
    if (!isAvatarBlob) {
      throw new BusinessException(CommonErrorCode.NOT_FOUND, "아바타 이미지를 찾을 수 없습니다.");
    }

    const content = await this.ingestor.readContent({
      blobId,
      variant: variant ?? null,
    });
    if (!content) {
      throw new BusinessException(CommonErrorCode.NOT_FOUND, "아바타 이미지를 찾을 수 없습니다.");
    }
    return content;
  }
}
