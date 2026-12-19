import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

export class UploadCatalogMediaRequest extends createZodDto(
  z.object({
    mimeType: z.enum(["image/png", "image/jpeg", "image/webp", "image/gif"]),
    dataBase64: z.string().min(16).max(6_000_000),
  }),
) {}
