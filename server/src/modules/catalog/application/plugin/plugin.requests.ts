import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

const catalogItemTypeSchema = z.enum(["guide", "skill", "mcp", "bundle", "app"]);

export class ListPluginsQuery extends createZodDto(
  z.object({
    tab: z.enum(["browse", "installed"]).default("browse"),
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

export class InstallPluginRequest extends createZodDto(
  z.object({
    itemType: catalogItemTypeSchema.optional(),
    pinned: z.boolean().optional(),
  }),
) {}
