import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Injectable } from "@nestjs/common";
import { getEnv } from "../../../shared/config/env";
import { BusinessException } from "../../../shared/error/business-exception";
import { BrandingErrorCode } from "../application/branding.error-code";
import type {
  BrandingAssetStoragePort,
  LoadedBrandingAsset,
} from "../domain/branding-asset.storage";

@Injectable()
export class LocalBrandingAssetStorage implements BrandingAssetStoragePort {
  private static readonly MAX_BYTES = 2 * 1024 * 1024;
  private static readonly SAFE_FILENAME_REGEX =
    /^[a-z0-9-]+-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|svg)$/i;
  private static readonly EXT_BY_MIME: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/svg+xml": "svg",
  };
  private static readonly MIME_BY_EXT: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    webp: "image/webp",
    svg: "image/svg+xml",
  };
  private static readonly DANGEROUS_SVG_PATTERNS: readonly RegExp[] = [
    /<script\b/i,
    /<foreignObject\b/i,
    /<iframe\b/i,
    /\bon[a-z]+\s*=/i,
    /javascript\s*:/i,
    /data\s*:\s*text\/html/i,
  ];

  async saveAsset(params: {
    prefix: string;
    buffer: Buffer;
    mimeType: string;
  }): Promise<string> {
    const ext = LocalBrandingAssetStorage.EXT_BY_MIME[params.mimeType];
    if (!ext) {
      throw new BusinessException(BrandingErrorCode.UNSUPPORTED_ASSET);
    }
    if (params.buffer.length === 0 || params.buffer.length > LocalBrandingAssetStorage.MAX_BYTES) {
      throw new BusinessException(
        BrandingErrorCode.UNSUPPORTED_ASSET,
        "로고 이미지는 2MB 이하만 업로드할 수 있습니다.",
      );
    }
    if (!LocalBrandingAssetStorage.isValidImagePayload(params.buffer, params.mimeType)) {
      throw new BusinessException(
        BrandingErrorCode.UNSUPPORTED_ASSET,
        "이미지 파일 형식이 올바르지 않거나 허용되지 않는 SVG 스크립트가 포함되어 있습니다.",
      );
    }

    const brandingDir = LocalBrandingAssetStorage.resolveBrandingDir();
    await fs.mkdir(brandingDir, { recursive: true });

    const safePrefix = params.prefix.replace(/[^a-z0-9-]/gi, "").toLowerCase() || "asset";
    const filename = `${safePrefix}-${crypto.randomUUID()}.${ext}`;
    const targetPath = path.join(brandingDir, filename);
    await fs.writeFile(targetPath, params.buffer);
    return filename;
  }

  async readAsset(filename: string): Promise<LoadedBrandingAsset | null> {
    const trimmed = filename.trim();
    if (!LocalBrandingAssetStorage.SAFE_FILENAME_REGEX.test(trimmed)) {
      return null;
    }

    const ext = trimmed.slice(trimmed.lastIndexOf(".") + 1).toLowerCase();
    const mimeType = LocalBrandingAssetStorage.MIME_BY_EXT[ext];
    if (!mimeType) {
      return null;
    }

    const brandingDir = LocalBrandingAssetStorage.resolveBrandingDir();
    const resolved = path.resolve(brandingDir, trimmed);
    if (!resolved.startsWith(`${brandingDir}${path.sep}`)) {
      return null;
    }

    try {
      const buffer = await fs.readFile(resolved);
      return { buffer, mimeType, isSvg: ext === "svg" };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return null;
      }
      throw err;
    }
  }

  async deleteFiles(filenames: readonly string[]): Promise<void> {
    if (filenames.length === 0) return;
    const brandingDir = LocalBrandingAssetStorage.resolveBrandingDir();

    for (const raw of filenames) {
      const trimmed = raw.trim();
      if (!LocalBrandingAssetStorage.SAFE_FILENAME_REGEX.test(trimmed)) {
        continue;
      }
      const resolved = path.resolve(brandingDir, trimmed);
      if (!resolved.startsWith(`${brandingDir}${path.sep}`)) {
        continue;
      }
      // 이미 삭제되었거나 존재하지 않는 이전 파일 정리 실패는 커밋된 브랜딩 상태를 깨지 않으므로 무시한다.
      await fs.unlink(resolved).catch((_ignored) => undefined);
    }
  }

  private static resolveBrandingDir(): string {
    return path.resolve(getEnv().COWORK_UPLOAD_DIR, "branding");
  }

  private static isValidImagePayload(buf: Buffer, mimeType: string): boolean {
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
    if (mimeType === "image/webp") {
      return (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString("ascii") === "RIFF" &&
        buf.subarray(8, 12).toString("ascii") === "WEBP"
      );
    }
    if (mimeType === "image/svg+xml") {
      const text = buf.toString("utf8").trim();
      if (!/<svg\b/i.test(text) || !text.includes("</svg>")) {
        return false;
      }
      return !LocalBrandingAssetStorage.DANGEROUS_SVG_PATTERNS.some((pattern) =>
        pattern.test(text),
      );
    }
    return false;
  }
}
