import { z } from "zod";
import { createZodDto } from "../../../shared/web/zod-validation";

const pngUploadSchema = z.object({
  mimeType: z.literal("image/png"),
  dataBase64: z.string().min(16).max(3_000_000),
});

const logoUploadSchema = z.object({
  mimeType: z.enum(["image/png", "image/jpeg", "image/webp", "image/svg+xml"]),
  dataBase64: z.string().min(16).max(3_000_000),
});

export class UpdateBrandingRequest extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(40).optional(),
    tagline: z.string().trim().max(120).optional(),
    themeColor: z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/, "테마 색상은 #RRGGBB 형식이어야 합니다.")
      .optional(),
  }),
) {}

export class UploadBrandingLogoRequest extends createZodDto(
  z.object({
    logo: logoUploadSchema,
    favicon: pngUploadSchema,
    appleTouchIcon: pngUploadSchema,
    icon192: pngUploadSchema,
    icon512: pngUploadSchema,
  }),
) {}
