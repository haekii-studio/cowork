import { z } from "zod";
import { createZodDto } from "../../../shared/web/zod-validation";

export class UploadAppFileRequest extends createZodDto(
  z.object({
    fileName: z.string().trim().min(1).max(200),
    mimeType: z.string().trim().min(1).max(120).default("application/octet-stream"),
    contentBase64: z.string().min(1),
  }),
) {}

export class ListAppFilesQuery extends createZodDto(
  z.object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
  }),
) {}

export class DownloadAppFileQuery extends createZodDto(
  z.object({
    variant: z.enum(["thumb_400.webp", "display_1280.webp"]).optional(),
  }),
) {}
