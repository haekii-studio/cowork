export type ImageVariantDigest = "thumb_400.webp" | "display_1280.webp";

export interface GeneratedImageVariant {
  variationDigest: ImageVariantDigest;
  buffer: Buffer;
  mimeType: "image/webp";
  width: number;
  height: number;
}

export interface ProcessedImageResult {
  width: number;
  height: number;
  dominantColor: string | null;
  metadata: Record<string, unknown>;
  variants: GeneratedImageVariant[];
}

export interface ImageProcessorPort {
  process(buffer: Buffer, mimeType: string): Promise<ProcessedImageResult | null>;
}

export const IMAGE_PROCESSOR_TOKEN = Symbol("IMAGE_PROCESSOR");
