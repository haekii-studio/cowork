import { Injectable, Logger } from "@nestjs/common";
import sharp from "sharp";
import type {
  GeneratedImageVariant,
  ImageProcessorPort,
  ProcessedImageResult,
} from "../domain/image-processor.port";

@Injectable()
export class SharpImageProcessor implements ImageProcessorPort {
  private static readonly SUPPORTED_RASTER_MIMES = new Set([
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/webp",
    "image/gif",
    "image/avif",
  ]);

  private static readonly MAX_INPUT_PIXELS = 40_000_000;
  private static readonly THUMB_MAX_EDGE = 400;
  private static readonly DISPLAY_MAX_EDGE = 1280;
  private static readonly DISPLAY_TRANSCODE_MIN_BYTES = 350 * 1024;

  private readonly logger = new Logger(SharpImageProcessor.name);

  async process(buffer: Buffer, mimeType: string): Promise<ProcessedImageResult | null> {
    const normalizedMime = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
    if (!SharpImageProcessor.SUPPORTED_RASTER_MIMES.has(normalizedMime)) {
      return null;
    }

    try {
      const baseOpts = {
        failOn: "none" as const,
        limitInputPixels: SharpImageProcessor.MAX_INPUT_PIXELS,
      };
      const meta = await sharp(buffer, baseOpts).metadata();
      if (!meta.width || !meta.height) {
        return null;
      }

      // EXIF 방향 5~8은 90°/270° 회전이므로 시각적 가로·세로를 교환합니다.
      const swapAxes = typeof meta.orientation === "number" && meta.orientation >= 5 && meta.orientation <= 8;
      const width = swapAxes ? meta.height : meta.width;
      const height = swapAxes ? meta.width : meta.height;

      const dominantColor = await this.extractDominantColor(buffer, baseOpts);
      const variants: GeneratedImageVariant[] = [];

      const thumb = await sharp(buffer, baseOpts)
        .rotate()
        .resize(SharpImageProcessor.THUMB_MAX_EDGE, SharpImageProcessor.THUMB_MAX_EDGE, {
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 80, effort: 4 })
        .toBuffer({ resolveWithObject: true });

      if (thumb.data.length > 0 && thumb.info.width > 0 && thumb.info.height > 0) {
        variants.push({
          variationDigest: "thumb_400.webp",
          buffer: thumb.data,
          mimeType: "image/webp",
          width: thumb.info.width,
          height: thumb.info.height,
        });
      }

      const maxEdge = Math.max(width, height);
      const shouldCreateDisplay =
        maxEdge > SharpImageProcessor.DISPLAY_MAX_EDGE ||
        (normalizedMime !== "image/webp" &&
          buffer.length > SharpImageProcessor.DISPLAY_TRANSCODE_MIN_BYTES);

      if (shouldCreateDisplay) {
        const display = await sharp(buffer, baseOpts)
          .rotate()
          .resize(SharpImageProcessor.DISPLAY_MAX_EDGE, SharpImageProcessor.DISPLAY_MAX_EDGE, {
            fit: "inside",
            withoutEnlargement: true,
          })
          .webp({ quality: 82, effort: 4 })
          .toBuffer({ resolveWithObject: true });

        if (display.data.length > 0 && display.info.width > 0 && display.info.height > 0) {
          variants.push({
            variationDigest: "display_1280.webp",
            buffer: display.data,
            mimeType: "image/webp",
            width: display.info.width,
            height: display.info.height,
          });
        }
      }

      return {
        width,
        height,
        dominantColor,
        metadata: {
          format: meta.format ?? null,
          hasAlpha: Boolean(meta.hasAlpha),
          isAnimated: (meta.pages ?? 1) > 1,
        },
        variants,
      };
    } catch (err) {
      this.logger.warn(
        `이미지 메타데이터/파생 변형 추출 건너뜀 (${normalizedMime}): ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  private async extractDominantColor(
    buffer: Buffer,
    baseOpts: { failOn: "none"; limitInputPixels: number },
  ): Promise<string | null> {
    try {
      const stats = await sharp(buffer, baseOpts)
        .rotate()
        .resize(64, 64, { fit: "inside", withoutEnlargement: true })
        .flatten({ background: { r: 238, g: 240, b: 244 } })
        .stats();

      const dom = stats.dominant;
      if (!dom) return null;
      return `#${SharpImageProcessor.toHexByte(dom.r)}${SharpImageProcessor.toHexByte(dom.g)}${SharpImageProcessor.toHexByte(dom.b)}`;
    } catch {
      return null;
    }
  }

  private static toHexByte(channel: number): string {
    const clamped = Math.max(0, Math.min(255, Math.round(channel)));
    return clamped.toString(16).padStart(2, "0");
  }
}
