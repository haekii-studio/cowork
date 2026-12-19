import { Inject, Injectable } from "@nestjs/common";
import { BusinessException } from "../../../../shared/error/business-exception";
import {
  CATALOG_MEDIA_STORAGE_TOKEN,
  type CatalogMediaStoragePort,
  type LoadedCatalogMediaResult,
  type StoredCatalogMediaResult,
} from "../../domain/storage/catalog-media-storage.port";
import { CatalogErrorCode } from "../catalog.error-code";
import type { UploadCatalogMediaRequest } from "./catalog-media.requests";

@Injectable()
export class CatalogMediaService {
  constructor(
    @Inject(CATALOG_MEDIA_STORAGE_TOKEN)
    private readonly mediaStorage: CatalogMediaStoragePort,
  ) {}

  async uploadMedia(input: UploadCatalogMediaRequest): Promise<StoredCatalogMediaResult> {
    const rawBase64 = input.dataBase64.replace(/^data:image\/[a-z+.-]+;base64,/i, "").trim();
    const buffer = Buffer.from(rawBase64, "base64");
    if (buffer.length === 0) {
      throw new BusinessException(
        CatalogErrorCode.UNSUPPORTED_MEDIA,
        "유효한 Base64 이미지 데이터가 아닙니다.",
      );
    }
    return this.mediaStorage.saveImage({
      buffer,
      mimeType: input.mimeType,
    });
  }

  async readMedia(filename: string): Promise<LoadedCatalogMediaResult> {
    const loaded = await this.mediaStorage.readImage(filename);
    if (!loaded) {
      throw new BusinessException(CatalogErrorCode.MEDIA_NOT_FOUND);
    }
    return loaded;
  }
}
