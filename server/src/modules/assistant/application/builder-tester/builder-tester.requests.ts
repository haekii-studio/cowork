import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

const catalogItemTypeSchema = z.enum(["guide", "skill", "mcp", "bundle", "app"]);

export class BuilderPluginToolsQuery extends createZodDto(
  z.object({
    itemType: catalogItemTypeSchema.optional(),
  }),
) {}

export class TestBuilderToolRequest extends createZodDto(
  z.object({
    itemType: catalogItemTypeSchema.optional(),
    toolName: z.string().trim().min(1).max(128),
    args: z.record(z.string(), z.unknown()).optional(),
  }),
) {}
