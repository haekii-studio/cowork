import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";
import { incomingSkillFileSchema } from "../item/catalog-item.requests";

const catalogItemTypeSchema = z.enum(["guide", "skill", "mcp", "bundle", "app"]);
const appAuthModeSchema = z.enum(["none", "oauth"]);
const pluginCapabilitySchema = z.enum(["ui", "mcp", "a2ui", "skill"]);
const visibilitySchema = z.enum(["public", "org_private"]);
const appBrowserPermissionSchema = z.enum(["microphone"]);
const oauthScopeSchema = z.enum([
  "identity:read",
  "org:read",
  "notifications:write",
  "calendar:write",
  "files:read",
  "files:write",
  "ontology:read",
  "ontology:propose",
  "ontology:write",
  "projects:write",
  "catalog:read",
  "mcp:read",
]);

const INTERNAL_CATALOG_MEDIA_RE =
  /^\/api\/v1\/catalog\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|gif)$/i;

const pluginImageUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (val) => INTERNAL_CATALOG_MEDIA_RE.test(val) || /^https?:\/\/\S+$/i.test(val),
    "올바른 이미지 URL 또는 업로드된 플러그인 미디어 경로여야 합니다.",
  );

export class ListPluginsQuery extends createZodDto(
  z.object({
    tab: z.enum(["all", "browse", "installed"]).default("all"),
    q: z.string().trim().max(120).optional(),
    category: z.enum(["all", "dev", "collab", "general"]).default("all"),
    capability: z.enum(["all", "ui", "mcp", "a2ui", "skill"]).default("all"),
    source: z.enum(["all", "official", "org", "external"]).default("all"),
  }),
) {}

export class PluginItemTypeQuery extends createZodDto(
  z.object({
    itemType: catalogItemTypeSchema.optional(),
  }),
) {}

export class PluginSkillFileQuery extends createZodDto(
  z.object({
    path: z.string().trim().min(1).max(240),
    itemType: catalogItemTypeSchema.optional(),
  }),
) {}

export class RefreshPluginMcpToolsQuery extends createZodDto(
  z.object({
    itemType: catalogItemTypeSchema.optional(),
    serverKey: z.string().trim().min(1).max(64).optional(),
  }),
) {}

export class InstallPluginRequest extends createZodDto(
  z.object({
    itemType: catalogItemTypeSchema.optional(),
    pinned: z.boolean().optional(),
  }),
) {}

export class UpdatePluginSidebarDefaultRequest extends createZodDto(
  z.object({
    visible: z.boolean().optional(),
    order: z.coerce.number().int().min(0).max(10000).optional(),
  }),
) {}

export class ReorderPluginSidebarDefaultRequest extends createZodDto(
  z.object({
    items: z
      .array(
        z.object({
          slug: z.string().trim().min(1).max(64),
          visible: z.boolean(),
          order: z.coerce.number().int().min(0).max(10000),
        }),
      )
      .max(200),
  }),
) {}

export class UpdatePluginSidebarPrefsRequest extends createZodDto(
  z.object({
    items: z
      .array(
        z.object({
          slug: z.string().trim().min(1).max(64),
          hidden: z.boolean().nullable().optional(),
          position: z.coerce.number().int().min(0).max(10000).nullable().optional(),
        }),
      )
      .max(200),
  }),
) {}

export class UpdatePluginRequest extends createZodDto(
  z.object({
    itemType: catalogItemTypeSchema.optional(),
    title: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().min(1).max(500).optional(),
    visibility: visibilitySchema.optional(),
    version: z.string().trim().max(40).optional(),
    iconUrl: pluginImageUrlSchema.nullable().optional(),
    homepageUrl: z.string().trim().url().nullable().optional(),
    screenshots: z.array(pluginImageUrlSchema).max(10).optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    launchUrl: z.string().trim().url().max(2048).optional(),
    adminUrl: z.string().trim().url().max(2048).nullable().optional(),
    mcpUrl: z.string().trim().url().max(2048).nullable().optional(),
    allowedOrigins: z.array(z.string().trim().url().max(500)).max(20).optional(),
    redirectUris: z.array(z.string().trim().url().max(2048)).max(20).optional(),
    authMode: appAuthModeSchema.optional(),
    capabilities: z.array(pluginCapabilitySchema).max(4).optional(),
    requestedScopes: z.array(oauthScopeSchema).max(20).optional(),
    browserPermissions: z.array(appBrowserPermissionSchema).max(1).optional(),
    allowedRoleIds: z.array(z.string().uuid()).max(50).optional(),
    contentBody: z.string().nullable().optional(),
    files: z.array(incomingSkillFileSchema).max(200).optional(),
  }),
) {}

export class UpsertPluginSkillFileRequest extends createZodDto(
  z
    .object({
      itemType: catalogItemTypeSchema.optional(),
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
    ),
) {}
