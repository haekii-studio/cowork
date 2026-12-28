import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

const catalogItemTypeSchema = z.enum(["guide", "skill", "mcp", "bundle", "app"]);
const permissionModeSchema = z.enum(["read_only", "ask_write", "auto_allow"]);

export class PluginBindingQuery extends createZodDto(
  z.object({
    itemType: catalogItemTypeSchema.optional(),
  }),
) {}

export class UpdatePluginAgentBindingRequest extends createZodDto(
  z.object({
    itemType: catalogItemTypeSchema.optional(),
    enabled: z.boolean().optional(),
    permissionMode: permissionModeSchema.optional(),
  }),
) {}
