import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Injectable } from "@nestjs/common";
import { getEnv } from "../../../shared/config/env";
import { BusinessException } from "../../../shared/error/business-exception";
import { CatalogErrorCode } from "../application/catalog.error-code";
import type {
  CatalogMediaStoragePort,
  LoadedCatalogMediaResult,
  StoredCatalogMediaResult,
} from "../domain/storage/catalog-media-storage.port";

/** 마켓스토어 상품 아이콘·스크린샷을 로컬 업로드 볼륨(`catalog/`)에 매직 바이트 검증 후 보관합니다. */
@Injectable()
export class LocalCatalogMediaStorage implements CatalogMediaStoragePort {
  private static readonly MAX_BYTES = 4 * 1024 * 1024;
  private static readonly SAFE_FILENAME_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|gif)$/i;
  private static readonly EXT_BY_MIME: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
  };
  private static readonly MIME_BY_EXT: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
  };

  async saveImage(params: {
    buffer: Buffer;
    mimeType: string;
  }): Promise<StoredCatalogMediaResult> {
    const ext = LocalCatalogMediaStorage.EXT_BY_MIME[params.mimeType];
    if (!ext) {
      throw new BusinessException(CatalogErrorCode.UNSUPPORTED_MEDIA);
    }
    if (params.buffer.length === 0 || params.buffer.length > LocalCatalogMediaStorage.MAX_BYTES) {
      throw new BusinessException(
        CatalogErrorCode.UNSUPPORTED_MEDIA,
        "이미지는 4MB 이하만 업로드할 수 있습니다.",
      );
    }
    if (!LocalCatalogMediaStorage.matchesMagicBytes(params.buffer, params.mimeType)) {
      throw new BusinessException(
        CatalogErrorCode.UNSUPPORTED_MEDIA,
        "이미지 파일 시그니처가 선언된 형식과 일치하지 않습니다.",
      );
    }

    const mediaDir = path.resolve(getEnv().FELLOW_UPLOAD_DIR, "catalog");
    await fs.mkdir(mediaDir, { recursive: true });

    const filename = `${crypto.randomUUID()}.${ext}`;
    const targetPath = path.join(mediaDir, filename);
    await fs.writeFile(targetPath, params.buffer);

    return {
      filename,
      url: `/api/v1/catalog/media/${filename}`,
      mimeType: params.mimeType,
      sizeBytes: params.buffer.length,
    };
  }

  async readImage(filename: string): Promise<LoadedCatalogMediaResult | null> {
    const trimmed = filename.trim();
    if (!LocalCatalogMediaStorage.SAFE_FILENAME_REGEX.test(trimmed)) {
      return null;
    }

    const ext = trimmed.slice(trimmed.lastIndexOf(".") + 1).toLowerCase();
    const mimeType = LocalCatalogMediaStorage.MIME_BY_EXT[ext];
    if (!mimeType) {
      return null;
    }

    const mediaDir = path.resolve(getEnv().FELLOW_UPLOAD_DIR, "catalog");
    const resolved = path.resolve(mediaDir, trimmed);
    if (!resolved.startsWith(`${mediaDir}${path.sep}`)) {
      return null;
    }

    try {
      const buffer = await fs.readFile(resolved);
      return { buffer, mimeType };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return null;
      }
      throw err;
    }
  }

  private static matchesMagicBytes(buf: Buffer, mimeType: string): boolean {
    if (mimeType === "image/png") {
      return (
        buf.length >= 8 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47 &&
        buf[4] === 0x0d &&
        buf[5] === 0x0a &&
        buf[6] === 0x1a &&
        buf[7] === 0x0a
      );
    }
    if (mimeType === "image/jpeg") {
      return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }
    if (mimeType === "image/gif") {
      return (
        buf.length >= 6 &&
        buf[0] === 0x47 &&
        buf[1] === 0x49 &&
        buf[2] === 0x46 &&
        buf[3] === 0x38 &&
        (buf[4] === 0x37 || buf[4] === 0x39) &&
        buf[5] === 0x61
      );
    }
    if (mimeType === "image/webp") {
      return (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString("ascii") === "RIFF" &&
        buf.subarray(8, 12).toString("ascii") === "WEBP"
      );
    }
    return false;
  }
}
