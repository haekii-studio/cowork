import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

export class UpdateStorageSettingsRequest extends createZodDto(
  z.object({
    driver: z.enum(["local_cas", "s3", "r2", "custom"]),
    bucket: z.string().trim().max(120).optional(),
    region: z.string().trim().max(80).optional(),
    endpoint: z.string().trim().max(512).optional(),
    accessKeyId: z.string().trim().max(200).optional(),
    secretAccessKey: z.string().max(512).nullable().optional(),
    publicCdnUrl: z.string().trim().max(512).optional(),
    pathStyle: z.boolean().optional(),
  }),
) {}

export class TestStorageConnectionRequest extends createZodDto(
  z.object({
    driver: z.enum(["local_cas", "s3", "r2", "custom"]).optional(),
    bucket: z.string().trim().max(120).optional(),
    region: z.string().trim().max(80).optional(),
    endpoint: z.string().trim().max(512).optional(),
    accessKeyId: z.string().trim().max(200).optional(),
    secretAccessKey: z.string().max(512).optional(),
    pathStyle: z.boolean().optional(),
  }),
) {}
