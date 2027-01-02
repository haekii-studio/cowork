import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";
import type { CatalogItemType } from "../../catalog.facade";

// DB 하위 호환을 위해 guide 타입을 유지하면서 API 입력에서 rule 별칭을 수용한다.
export const catalogItemTypeSchema = z
  .enum(["guide", "rule", "skill", "mcp", "bundle", "app"])
  .transform((value): CatalogItemType => (value === "rule" ? "guide" : value));
export const catalogRuntimeSchema = z.enum(["workspace", "assistant", "universal"]);
const visibilitySchema = z.enum(["public", "org_private"]);
const audienceSchema = z.enum(["dev", "ops", "docs", "all"]);
const autonomySchema = z.enum(["advisory", "draft", "execute"]);
const tierSchema = z.enum(["core", "domain", "product"]);
const statusSchema = z.enum(["verified", "inferred", "needs-review"]);

export const incomingSkillFileSchema = z
  .object({
    relPath: z.string().trim().min(1).max(240),
    content: z.string().optional(),
    contentBase64: z.string().optional(),
    mimeType: z.string().trim().max(120).optional(),
    isBinary: z.boolean().optional(),
    executable: z.boolean().optional(),
  })
  .refine(
    (v) => typeof v.content === "string" || typeof v.contentBase64 === "string",
    "content 또는 contentBase64 중 하나는 반드시 제공해야 합니다.",
  );

const INTERNAL_CATALOG_MEDIA_RE =
  /^\/api\/v1\/catalog\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|gif)$/i;

const catalogImageUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (val) =>
      INTERNAL_CATALOG_MEDIA_RE.test(val) ||
      /^https?:\/\/\S+$/i.test(val),
    "올바른 이미지 URL 또는 업로드된 마켓스토어 미디어 경로여야 합니다.",
  );

const createCatalogItemSchema = z.object({
  itemType: catalogItemTypeSchema,
  slug: z.string().trim().min(2).max(64),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(500),
  visibility: visibilitySchema.default("org_private"),
  audience: audienceSchema.default("all"),
  runtime: catalogRuntimeSchema.optional(),
  autonomy: autonomySchema.nullable().optional(),
  tier: tierSchema.nullable().optional(),
  status: statusSchema.default("needs-review"),
  version: z.string().trim().max(40).default("0.1.0"),
  iconUrl: catalogImageUrlSchema.nullable().optional(),
  homepageUrl: z.string().trim().url().nullable().optional(),
  screenshots: z.array(catalogImageUrlSchema).max(10).optional(),
  activation: z.record(z.string(), z.unknown()).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  spec: z.record(z.string(), z.unknown()).optional(),
  contentBody: z.string().nullable().optional(),
  refs: z.array(z.string().trim().min(1)).max(50).optional(),
  files: z.array(incomingSkillFileSchema).max(200).optional(),
  bundleMemberKeys: z.array(z.string().trim().min(1)).max(50).optional(),
});

export class SearchCatalogQuery extends createZodDto(
  z.object({
    q: z.string().trim().max(200).optional(),
    itemType: catalogItemTypeSchema.optional(),
    visibility: visibilitySchema.optional(),
    audience: audienceSchema.optional(),
    runtime: catalogRuntimeSchema.optional(),
    compatibleWith: z.enum(["workspace", "assistant"]).optional(),
    status: statusSchema.optional(),
    tags: z.union([z.string(), z.array(z.string())]).optional(),
    project: z.string().trim().min(1).max(64).optional(),
    cursor: z.string().trim().optional(),
    size: z.coerce.number().int().min(1).max(100).default(24),
  }),
) {}

export class SkillFileQuery extends createZodDto(
  z.object({
    path: z.string().trim().min(1).max(240),
    itemType: catalogItemTypeSchema.optional(),
  }),
) {}

export class CreateCatalogItemRequest extends createZodDto(createCatalogItemSchema) {}

export class UpdateCatalogItemRequest extends createZodDto(
  createCatalogItemSchema.omit({ itemType: true, slug: true }).partial(),
) {}
