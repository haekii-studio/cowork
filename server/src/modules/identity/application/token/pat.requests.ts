import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

const patScopeSchema = z.enum([
  "mcp:read",
  "ontology:read",
  "ontology:propose",
  "ontology:write",
  "catalog:read",
  "catalog:write",
  "projects:write",
]);

export class CreatePatRequest extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(100),
    scopes: z.array(patScopeSchema).min(1).optional(),
    allowedProjectIds: z.array(z.string().uuid()).nullable().optional(),
    expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
  }),
) {}
