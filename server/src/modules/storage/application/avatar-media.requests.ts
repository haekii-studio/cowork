import { z } from "zod";
import { createZodDto } from "../../../shared/web/zod-validation";

const allowedAvatarMimeSchema = z.enum([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
  "image/avif",
]);

export class UploadAvatarMediaRequest extends createZodDto(
  z.object({
    fileName: z.string().trim().min(1).max(160),
    mimeType: allowedAvatarMimeSchema,
    contentBase64: z.string().trim().min(1).max(4_800_000),
  }),
) {}

export class ReadAvatarMediaQuery extends createZodDto(
  z.object({
    variant: z.enum(["thumb_400.webp", "display_1280.webp"]).optional(),
  }),
) {}
