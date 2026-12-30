import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";
import { incomingSkillFileSchema } from "../item/catalog-item.requests";

const appAuthModeSchema = z.enum(["none", "oauth"]);
const appCapabilitySchema = z.enum(["ui", "mcp", "a2ui", "skill"]);
const appBrowserPermissionSchema = z.enum(["microphone"]);
const oauthScopeSchema = z.enum([
  "identity:read",
  "org:read",
  "notifications:write",
  "calendar:write",
  "files:read",
  "files:write",
  "ontology:read",
]);
const appInstallScopeSchema = z.enum(["org", "personal"]);
const visibilitySchema = z.enum(["public", "org_private"]);

const INTERNAL_CATALOG_MEDIA_RE =
  /^\/api\/v1\/catalog\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|gif)$/i;

const appImageUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (val) => INTERNAL_CATALOG_MEDIA_RE.test(val) || /^https?:\/\/\S+$/i.test(val),
    "올바른 이미지 URL 또는 업로드된 마켓스토어 미디어 경로여야 합니다.",
  );

const registerAppSchema = z.object({
  slug: z.string().trim().min(2).max(64),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(500),
  visibility: visibilitySchema.default("org_private"),
  version: z.string().trim().max(40).default("1.0.0"),
  iconUrl: appImageUrlSchema.nullable().optional(),
  homepageUrl: z.string().trim().url().nullable().optional(),
  screenshots: z.array(appImageUrlSchema).max(10).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  launchUrl: z.string().trim().url().max(2048),
  adminUrl: z.string().trim().url().max(2048).nullable().optional(),
  mcpUrl: z.string().trim().url().max(2048).nullable().optional(),
  allowedOrigins: z.array(z.string().trim().url().max(500)).max(20).optional(),
  redirectUris: z.array(z.string().trim().url().max(2048)).max(20).optional(),
  authMode: appAuthModeSchema.default("none"),
  capabilities: z.array(appCapabilitySchema).max(4).optional(),
  requestedScopes: z.array(oauthScopeSchema).max(20).optional(),
  browserPermissions: z.array(appBrowserPermissionSchema).max(1).optional(),
  allowedRoleIds: z.array(z.string().uuid()).max(50).optional(),
  /** @deprecated allowedRoleIds 별칭입니다. */
  allowedGroupIds: z.array(z.string().uuid()).max(50).optional(),
  contentBody: z.string().nullable().optional(),
  files: z.array(incomingSkillFileSchema).max(200).optional(),
  installForOrg: z.boolean().default(true),
  pinned: z.boolean().default(false),
});

export class RegisterAppRequest extends createZodDto(registerAppSchema) {}

export class UpdateAppRequest extends createZodDto(
  registerAppSchema.omit({ slug: true, installForOrg: true, pinned: true }).partial(),
) {}

export class InstallAppRequest extends createZodDto(
  z.object({
    scope: appInstallScopeSchema.default("personal"),
    pinned: z.boolean().default(false),
  }),
) {}

export class UninstallAppQuery extends createZodDto(
  z.object({
    scope: appInstallScopeSchema.default("personal"),
  }),
) {}

export class ApproveAppRequest extends createZodDto(
  z.object({
    allowedRoleIds: z.array(z.string().uuid()).max(50).optional(),
    /** @deprecated allowedRoleIds 별칭입니다. */
    allowedGroupIds: z.array(z.string().uuid()).max(50).optional(),
    installForOrg: z.boolean().default(true),
  }),
) {}

export class ReorderFavoritesRequest extends createZodDto(
  z.object({
    slugs: z.array(z.string().trim().min(1).max(64)).max(100),
  }),
) {}
