import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

const projectVisibilitySchema = z.enum(["public", "private", "internal"]);

export class CreateProjectRequest extends createZodDto(
  z.object({
    slug: z.string().trim().min(2).max(64),
    name: z.string().trim().min(1).max(120),
    repoSlug: z.string().trim().nullable().optional(),
    ontologyProductKey: z.string().trim().nullable().optional(),
    visibility: projectVisibilitySchema.default("private"),
  }),
) {}

export class UpdateProjectRequest extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(120).optional(),
    repoSlug: z.string().trim().nullable().optional(),
    ontologyProductKey: z.string().trim().nullable().optional(),
    visibility: projectVisibilitySchema.optional(),
    isActive: z.boolean().optional(),
  }),
) {}
