import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

export class CreateTeamRequest extends createZodDto(
  z.object({
    slug: z.string().trim().min(2).max(48),
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(300).optional(),
    colorHex: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    icon: z.string().trim().max(48).nullable().optional(),
    parentId: z.string().uuid().nullable().optional(),
    leadUserId: z.string().uuid().nullable().optional(),
    position: z.coerce.number().int().min(0).max(9999).optional(),
  }),
) {}

export class UpdateTeamRequest extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(300).optional(),
    colorHex: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    icon: z.string().trim().max(48).nullable().optional(),
    parentId: z.string().uuid().nullable().optional(),
    leadUserId: z.string().uuid().nullable().optional(),
    position: z.coerce.number().int().min(0).max(9999).optional(),
  }),
) {}

export class ReplaceTeamMembersRequest extends createZodDto(
  z.object({
    members: z
      .array(
        z.object({
          userId: z.string().uuid(),
          isPrimary: z.boolean().default(false),
        }),
      )
      .max(500),
  }),
) {}
