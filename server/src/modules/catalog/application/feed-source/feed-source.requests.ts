import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

export class CreateFeedSourceRequest extends createZodDto(
  z.object({
    slug: z.string().trim().min(2).max(64),
    name: z.string().trim().min(1).max(120),
    repoUrl: z.string().trim().min(8).max(500),
    gitRef: z.string().trim().min(1).max(120).default("main"),
    paths: z.array(z.string().trim().min(1).max(200)).min(1).max(20),
    productEntityKey: z.string().trim().nullable().optional(),
    visibility: z.enum(["public", "org_private"]).default("public"),
    enabled: z.boolean().default(true),
  }),
) {}

export class UpdateFeedSourceRequest extends createZodDto(
  z.object({
    enabled: z.boolean(),
  }),
) {}
