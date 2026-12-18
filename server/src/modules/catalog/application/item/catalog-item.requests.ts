import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

export const catalogItemTypeSchema = z.enum(["guide", "skill", "mcp", "bundle"]);
const visibilitySchema = z.enum(["public", "org_private"]);
const audienceSchema = z.enum(["dev", "ops", "docs", "all"]);
const autonomySchema = z.enum(["advisory", "draft", "execute"]);
const tierSchema = z.enum(["core", "domain", "product"]);
const statusSchema = z.enum(["verified", "inferred", "needs-review"]);

const createCatalogItemSchema = z.object({
  itemType: catalogItemTypeSchema,
  slug: z.string().trim().min(2).max(64),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(500),
  visibility: visibilitySchema.default("org_private"),
  audience: audienceSchema.default("all"),
  autonomy: autonomySchema.nullable().optional(),
  tier: tierSchema.nullable().optional(),
  status: statusSchema.default("needs-review"),
  version: z.string().trim().max(40).default("0.1.0"),
  iconUrl: z.string().trim().url().nullable().optional(),
  homepageUrl: z.string().trim().url().nullable().optional(),
  screenshots: z.array(z.string().url()).max(10).optional(),
  activation: z.record(z.string(), z.unknown()).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  spec: z.record(z.string(), z.unknown()).optional(),
  contentBody: z.string().nullable().optional(),
  refs: z.array(z.string().trim().min(1)).max(50).optional(),
  files: z
    .array(
      z.object({
        relPath: z.string().trim().min(1).max(200),
        content: z.string(),
      }),
    )
    .max(50)
    .optional(),
  bundleMemberKeys: z.array(z.string().trim().min(1)).max(50).optional(),
});

export class SearchCatalogQuery extends createZodDto(
  z.object({
    q: z.string().trim().max(200).optional(),
    itemType: catalogItemTypeSchema.optional(),
    visibility: visibilitySchema.optional(),
    audience: audienceSchema.optional(),
    status: statusSchema.optional(),
    tags: z.union([z.string(), z.array(z.string())]).optional(),
    cursor: z.string().trim().optional(),
    size: z.coerce.number().int().min(1).max(100).default(24),
  }),
) {}

export class SkillFileQuery extends createZodDto(
  z.object({
    path: z.string().trim().min(1).max(240),
  }),
) {}

export class CreateCatalogItemRequest extends createZodDto(createCatalogItemSchema) {}

export class UpdateCatalogItemRequest extends createZodDto(
  createCatalogItemSchema.omit({ itemType: true, slug: true }).partial(),
) {}
